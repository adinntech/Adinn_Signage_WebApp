import { afterEach, test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { __setTrackingDeps, __trackingDebug, trackingConnection, trackingSocketUrl, TRACKING_SOCKET_PATH, watchProject, type TrackingSocketLike } from "@/lib/tracking-socket";

type Fn = (...a: never[]) => void;
const call = (f: Fn, a: unknown[]) => (f as (...x: unknown[]) => void)(...a);
type JoinReply = { ok: boolean; code?: string };
/** A fake socket.io-client Socket: records what the page sends, lets the test play the server. */
class FakeSocket implements TrackingSocketLike {
  connected = false;
  active = true;
  handlers = new Map<string, Set<Fn>>();
  mgr = new Map<string, Set<Fn>>();
  sent: { ev: string; args: unknown[] }[] = [];
  connects = 0;
  disconnects = 0;
  joinReply: (pid: string) => JoinReply = () => ({ ok: true });
  io = {
    on: (ev: string, fn: Fn) => { if (!this.mgr.has(ev)) this.mgr.set(ev, new Set()); this.mgr.get(ev)!.add(fn); },
    off: (ev?: string, fn?: Fn) => { if (ev && fn) this.mgr.get(ev)?.delete(fn); },
  };
  on(ev: string, fn: Fn) { if (!this.handlers.has(ev)) this.handlers.set(ev, new Set()); this.handlers.get(ev)!.add(fn); }
  off(ev?: string, fn?: Fn) { if (!ev) this.handlers.clear(); else if (fn) this.handlers.get(ev)?.delete(fn); }
  emit(ev: string, ...args: unknown[]) {
    this.sent.push({ ev, args });
    if (ev === "tracking:join") (args[1] as (r: JoinReply) => void)(this.joinReply(args[0] as string));
  }
  connect() { this.connects += 1; }
  disconnect() { this.disconnects += 1; this.connected = false; }
  fire(ev: string, ...a: unknown[]) { this.handlers.get(ev)?.forEach((f) => call(f, a)); }
  serverConnect() { this.connected = true; this.fire("connect"); }
  listenerCount() { let n = 0; this.handlers.forEach((s) => (n += s.size)); return n; }
}

let made: FakeSocket[] = [];
let refreshes = 0;
let refreshResult: () => Promise<unknown> = () => Promise.resolve();
function setup() {
  made = [];
  refreshes = 0;
  refreshResult = () => Promise.resolve();
  __setTrackingDeps({ create: () => { const s = new FakeSocket(); made.push(s); return s; }, refresh: () => { refreshes += 1; return refreshResult(); } });
}
afterEach(() => __setTrackingDeps(null));
const P = "a".repeat(24), P2 = "b".repeat(24);
const noop = { onEvent: () => undefined, onRecovered: () => undefined };
const tick = () => new Promise((r) => setTimeout(r, 0));
const joins = (s: FakeSocket) => s.sent.filter((x) => x.ev === "tracking:join").map((x) => x.args[0]);

test("namespace: API origin + /tracking on the shared /socket.io path", () => {
  assert.equal(trackingSocketUrl("http://localhost:4000/api/v1"), "http://localhost:4000/tracking");
  assert.match(readFileSync(new URL("../../lib/use-tracking-socket.ts", import.meta.url), "utf8"), /path: TRACKING_SOCKET_PATH,[\s\S]*auth: \(cb\) => cb\(\{ token: getAccessToken\(\) \?\? "" \}\)/);
  assert.equal(trackingSocketUrl("https://api.example.test/api/v1"), "https://api.example.test/tracking");
  assert.equal(TRACKING_SOCKET_PATH, "/socket.io");
});

test("one socket and one join per project, whatever the number of screens; joined after connect", () => {
  setup();
  const a = watchProject(P, noop), b = watchProject(P, noop);
  assert.equal(made.length, 1);
  assert.equal(trackingConnection(P).status, "CONNECTING");
  made[0]!.serverConnect();
  assert.deepEqual(joins(made[0]!), [P]);
  assert.equal(trackingConnection(P).status, "CONNECTED");
  const c = watchProject(P2, noop);
  assert.equal(made.length, 1, "a second project reuses the socket");
  assert.deepEqual(joins(made[0]!), [P, P2]);
  a(); b();
  assert.deepEqual(made[0]!.sent.filter((x) => x.ev === "tracking:leave").map((x) => x.args[0]), [P]);
  assert.equal(made[0]!.disconnects, 0);
  c();
  assert.equal(made[0]!.disconnects, 1, "last screen gone: socket closed");
  assert.equal(made[0]!.listenerCount(), 0, "no listener left behind");
  assert.equal(made[0]!.mgr.get("reconnect_attempt")?.size ?? 0, 0, "shared Manager listener removed");
  assert.equal(__trackingDebug().open, false);
});

test("events reach only screens of the project they name, after the room was granted", () => {
  setup();
  const got: unknown[] = [], other: unknown[] = [];
  const stop = watchProject(P, { onEvent: (e) => got.push(e), onRecovered: () => undefined });
  const stop2 = watchProject(P2, { onEvent: (e) => other.push(e), onRecovered: () => undefined });
  made[0]!.fire("tracking:gps-persisted", { projectId: P }); // before the join answer: ignored
  made[0]!.serverConnect();
  made[0]!.fire("tracking:gps-persisted", { projectId: P, eventId: "x" });
  made[0]!.fire("tracking:gps-persisted", { projectId: "c".repeat(24) });
  made[0]!.fire("tracking:gps-persisted", null);
  assert.equal(got.length, 1);
  assert.equal(other.length, 0);
  stop(); stop2();
});

test("RBAC: a refused room (NOT_FOUND) shows Error / no access and delivers nothing; FORBIDDEN role never retries", () => {
  setup();
  const got: unknown[] = [];
  const stop = watchProject(P, { onEvent: (e) => got.push(e), onRecovered: () => undefined });
  made[0]!.joinReply = () => ({ ok: false, code: "NOT_FOUND" });
  made[0]!.serverConnect();
  assert.deepEqual(trackingConnection(P), { status: "ERROR", error: "NO_ACCESS" });
  made[0]!.fire("tracking:gps-persisted", { projectId: P });
  assert.equal(got.length, 0);
  stop();
  setup();
  const stop2 = watchProject(P, noop);
  made[0]!.active = false;
  made[0]!.fire("connect_error", new Error("FORBIDDEN"));
  assert.equal(trackingConnection(P).status, "ERROR");
  assert.equal(refreshes, 0);
  stop2();
});

test("token refresh: UNAUTHORIZED handshake -> one refresh then connect; a second failure in a row = Error (no loop)", async () => {
  setup();
  const stop = watchProject(P, noop);
  const s = made[0]!;
  s.fire("connect_error", new Error("UNAUTHORIZED"));
  assert.equal(trackingConnection(P).status, "RECONNECTING");
  await tick();
  assert.equal(refreshes, 1);
  assert.equal(s.connects, 1);
  s.fire("connect_error", new Error("UNAUTHORIZED"));
  await tick();
  assert.equal(refreshes, 1);
  assert.equal(trackingConnection(P).status, "ERROR");
  // A successful connect starts a new streak.
  s.serverConnect();
  assert.equal(trackingConnection(P).status, "CONNECTED");
  s.fire("connect_error", new Error("UNAUTHORIZED"));
  await tick();
  assert.equal(refreshes, 2);
  stop();
});

test("token expired at join: refresh, reconnect, join again; refresh failure = Error", async () => {
  setup();
  const stop = watchProject(P, noop);
  const s = made[0]!;
  let first = true;
  s.joinReply = () => (first ? ((first = false), { ok: false, code: "TOKEN_EXPIRED" }) : { ok: true });
  s.serverConnect();
  s.fire("disconnect", "io server disconnect"); // the server closes the socket after TOKEN_EXPIRED
  await tick();
  assert.equal(refreshes, 1, "one refresh for the join answer + server close");
  assert.equal(s.connects, 1);
  s.serverConnect();
  assert.equal(trackingConnection(P).status, "CONNECTED");
  assert.deepEqual(joins(s), [P, P]);
  stop();
  setup();
  refreshResult = () => Promise.reject(new Error("expired"));
  const stop2 = watchProject(P, noop);
  made[0]!.fire("connect_error", new Error("UNAUTHORIZED"));
  await tick(); await tick();
  assert.equal(trackingConnection(P).status, "ERROR");
  stop2();
});

test("reconnect: Reconnecting while down, then re-join and REST recovery once per reconnect (not on the first join)", () => {
  setup();
  let recovered = 0;
  const stop = watchProject(P, { onEvent: () => undefined, onRecovered: () => (recovered += 1) });
  const s = made[0]!;
  s.serverConnect();
  assert.equal(recovered, 0);
  s.fire("disconnect", "transport close");
  assert.equal(trackingConnection(P).status, "RECONNECTING");
  s.serverConnect();
  assert.equal(recovered, 1);
  assert.deepEqual(joins(s), [P, P]);
  s.fire("disconnect", "io client disconnect");
  assert.equal(trackingConnection(P).status, "DISCONNECTED");
  stop();
});

test("nothing is written to the console (no token or coordinate logging)", async () => {
  const calls: unknown[] = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
  for (const k of Object.keys(orig) as (keyof typeof orig)[]) console[k] = (...a: unknown[]) => calls.push(a);
  try {
    setup();
    const stop = watchProject(P, noop);
    made[0]!.fire("connect_error", new Error("UNAUTHORIZED"));
    await tick();
    made[0]!.serverConnect();
    made[0]!.fire("tracking:gps-persisted", { projectId: P, lat: 1, lng: 2 });
    stop();
  } finally { Object.assign(console, orig); }
  assert.equal(calls.length, 0);
});

test("route-job events reach only watchers of the joined project the event names (Phase 3d)", async () => {
  setup();
  const got: unknown[] = [], other: unknown[] = [];
  const stopA = watchProject(P, { ...noop, onJob: (r) => got.push(r) });
  const stopB = watchProject(P2, { ...noop, onJob: (r) => other.push(r) });
  const s = made[0]!;
  s.fire("tracking:route-job", { v: 1, projectId: P, sessionId: "s1", requestId: "r1", jobStatus: "PENDING", seq: 1, at: new Date().toISOString() });
  assert.equal(got.length, 0); // not joined yet
  s.serverConnect();
  await tick();
  s.fire("tracking:route-job", { v: 1, projectId: P, sessionId: "s1", requestId: "r1", jobStatus: "READY", seq: 3, at: new Date().toISOString() });
  s.fire("tracking:route-job", { v: 1, projectId: "c".repeat(24), sessionId: "s9", requestId: "r9", jobStatus: "READY", seq: 3, at: new Date().toISOString() });
  assert.equal(got.length, 1);
  assert.equal(other.length, 0);
  stopA(); stopB();
});

test("session-ended events (automatic End) reach only watchers of the joined project the event names", async () => {
  setup();
  const got: unknown[] = [], other: unknown[] = [];
  const stopA = watchProject(P, { ...noop, onSession: (r) => got.push(r) });
  const stopB = watchProject(P2, { ...noop, onSession: (r) => other.push(r) });
  const s = made[0]!;
  const ev = (projectId: string) => ({ v: 1, projectId, sessionId: "s1", person: { id: "u1" }, endKind: "AUTO_END", endedAt: new Date().toISOString(), processedAt: new Date().toISOString() });
  s.fire("tracking:session-ended", ev(P));
  assert.equal(got.length, 0); // not joined yet
  s.serverConnect();
  await tick();
  s.fire("tracking:session-ended", ev(P));
  s.fire("tracking:session-ended", ev("c".repeat(24)));
  s.fire("tracking:session-ended", null);
  assert.equal(got.length, 1);
  assert.equal(other.length, 0);
  stopA(); stopB();
});
