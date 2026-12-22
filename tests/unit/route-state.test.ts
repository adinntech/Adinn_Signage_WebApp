import assert from "node:assert/strict";
import { test } from "node:test";
import { applyRouteEvent, emptyRouteStates, mergeRestRoute, needsRefresh, parseRouteEvent, routeSummary, type RouteRequestView } from "@/lib/route-state";
import { markPending, segmentsOf, splitRuns, undrawnPoints, withRoadPath, GAP_MS } from "@/lib/tracking-playback";
import { __setTrackingDeps, watchProject, type TrackingSocketLike } from "@/lib/tracking-socket";

// Phase 2 web rules: route-state socket events (dedupe, order, isolation, REST recovery) and how pending / failed / confirmed pairs are drawn.

const P = "p1", S = "s1";
const ev = (o: Partial<RouteRequestView> & { requestId: string; status: RouteRequestView["status"] }) => ({ v: 1, projectId: P, sessionId: S, trigger: "VIEW", scope: "ALL", fromAt: null, toAt: null, inputPoints: 3, retryCount: 0, failureReason: null, resolvedBy: null, at: "2026-12-22T05:00:00.000Z", ...o });
const screen = new Set([S]);

test("parse: refuses unknown version, missing ids, bad status; never carries coordinates", () => {
  assert.equal(parseRouteEvent({ ...ev({ requestId: "r", status: "PENDING" }), v: 2 }), null);
  assert.equal(parseRouteEvent({ ...ev({ requestId: "", status: "PENDING" }) }), null);
  assert.equal(parseRouteEvent({ ...ev({ requestId: "r", status: "DONE" as never }) }), null);
  const p = parseRouteEvent({ ...ev({ requestId: "r", status: "PENDING" }), lat: 9.9, lng: 78.1, path: [[1, 2]] });
  assert.ok(p);
  assert.equal("lat" in p!, false);
  assert.equal("path" in p!, false);
});

test("pending -> completed; a duplicate is ignored; a late PENDING never moves a finished request back", () => {
  let st = emptyRouteStates(P);
  let r = applyRouteEvent(st, ev({ requestId: "r1", status: "PENDING" }), screen);
  assert.equal(r.outcome, "ACCEPTED"); st = r.state;
  assert.equal(routeSummary(st, S).status, "PENDING");
  r = applyRouteEvent(st, ev({ requestId: "r1", status: "COMPLETED", at: "2026-12-22T05:00:05.000Z" }), screen);
  assert.equal(r.outcome, "ACCEPTED"); st = r.state;
  assert.equal(routeSummary(st, S).status, "COMPLETED");
  assert.equal(routeSummary(st, S).lastCompletedAt, "2026-12-22T05:00:05.000Z");
  r = applyRouteEvent(st, ev({ requestId: "r1", status: "COMPLETED", at: "2026-12-22T05:00:05.000Z" }), screen);
  assert.equal(r.outcome, "DUPLICATE");
  assert.equal(r.state, st);
  r = applyRouteEvent(st, ev({ requestId: "r1", status: "PENDING", at: "2026-12-22T05:00:09.000Z" }), screen);
  assert.notEqual(r.outcome, "ACCEPTED");
  assert.equal(routeSummary(r.state, S).status, "COMPLETED");
});

test("failed: status FAILED with its reason; another project or a session not on screen is never kept", () => {
  let st = emptyRouteStates(P);
  st = applyRouteEvent(st, ev({ requestId: "r2", status: "FAILED", failureReason: "QUOTA_EXCEEDED" }), screen).state;
  const s = routeSummary(st, S);
  assert.equal(s.status, "FAILED");
  assert.equal(s.latest?.failureReason, "QUOTA_EXCEEDED");
  assert.equal(applyRouteEvent(st, { ...ev({ requestId: "x", status: "PENDING" }), projectId: "other" }, screen).outcome, "OTHER_PROJECT");
  assert.equal(applyRouteEvent(st, { ...ev({ requestId: "x", status: "PENDING" }), sessionId: "s9" }, screen).outcome, "NOT_ON_SCREEN");
  assert.equal(routeSummary(st, "s9").status, "NONE");
});

test("outstanding batch: summary PENDING, refresh only for a NEW segment beyond the shown answer; VIEW events never trigger a fetch", () => {
  let st = emptyRouteStates(P);
  st = applyRouteEvent(st, ev({ requestId: "v1", status: "COMPLETED" }), screen).state;
  const b = applyRouteEvent(st, ev({ requestId: "rb1", trigger: "BATCH", status: "PENDING", toAt: "2026-12-22T06:00:00.000Z", at: "2026-12-22T06:00:01.000Z" }), screen);
  assert.equal(routeSummary(b.state, S).status, "PENDING");
  assert.equal(routeSummary(b.state, S).outstanding.length, 1);
  assert.equal(needsRefresh(b.event, b.outcome, "2026-12-22T05:30:00.000Z"), true);
  assert.equal(needsRefresh(b.event, b.outcome, "2026-12-22T06:00:00.000Z"), false); // already covered
  assert.equal(needsRefresh(b.event, "DUPLICATE", null), false);
  const v = applyRouteEvent(st, ev({ requestId: "v2", status: "PENDING", at: "2026-12-22T06:00:02.000Z" }), screen);
  assert.equal(needsRefresh(v.event, v.outcome, null), false);
});

test("late (offline) batch: refresh only when it was opened after the shown answer was built; never for a duplicate", () => {
  const st = applyRouteEvent(emptyRouteStates(P), ev({ requestId: "v1", status: "COMPLETED", at: "2026-12-22T05:00:00.000Z" }), screen).state;
  const late = applyRouteEvent(st, { ...ev({ requestId: "rb_late", trigger: "BATCH", status: "PENDING", toAt: "2026-12-22T04:25:00.000Z", at: "2026-12-22T05:10:00.000Z" }), late: true }, screen);
  assert.equal(late.event?.late, true);
  assert.equal(needsRefresh(late.event, late.outcome, "2026-12-22T04:50:00.000Z", "2026-12-22T05:00:00.000Z"), true); // inside the range, but newer than the answer
  assert.equal(needsRefresh(late.event, late.outcome, "2026-12-22T04:50:00.000Z", "2026-12-22T05:20:00.000Z"), false); // answer already includes it
  assert.equal(needsRefresh(late.event, "DUPLICATE", null, null), false);
  assert.equal(parseRouteEvent(ev({ requestId: "x", status: "PENDING" }))!.late, false); // older servers: absent = false
});

test("REST recovery after reconnect: fills what the socket missed, never overwrites a newer socket state", () => {
  let st = emptyRouteStates(P);
  st = applyRouteEvent(st, ev({ requestId: "r3", status: "COMPLETED", at: "2026-12-22T05:10:00.000Z" }), screen).state;
  const stale = { recent: [{ ...ev({ requestId: "r3", status: "PENDING", at: "2026-12-22T05:09:00.000Z" }) } as RouteRequestView, { ...ev({ requestId: "r4", status: "FAILED", at: "2026-12-22T05:20:00.000Z", failureReason: "TIMEOUT" }) } as RouteRequestView] };
  const m = mergeRestRoute(st, S, stale);
  assert.equal(m.sessions[S]!.requests.r3!.status, "COMPLETED"); // stale REST did not win
  assert.equal(routeSummary(m, S).status, "FAILED"); // the missed newer request is recovered
  assert.equal(mergeRestRoute(st, S, { recent: [{ ...(ev({ requestId: "r5", status: "PENDING" }) as RouteRequestView), projectId: "other" }] }), st);
});

/* ------------------------------------------------ drawing ------------------------------------------------ */

const t = (m: number) => new Date(Date.UTC(2026, 11, 22, 4, m)).toISOString();
const pt = (m: number, lat: number) => ({ at: t(m), lat, lng: 78.1, accuracy: 10 });
const pts = [pt(0, 9.9), pt(10, 9.905), pt(20, 9.91), pt(30, 9.915), pt(80, 9.93), pt(90, 9.935)]; // 30 -> 80 = GPS gap
const seg = (a: number, b: number, kind: "ROAD" | "UNRESOLVED", state: string) => ({ fromAt: t(a), toAt: t(b), kind, roadM: kind === "ROAD" ? 700 : null, path: kind === "ROAD" ? [[9.9, 78.1005], [9.903, 78.1008], [9.905, 78.1005]] as [number, number][] : null, state });

test("confirmed = solid road geometry; pending = amber dashed provisional; failed / unavailable = hidden (gap), never a road", () => {
  const segments = [seg(0, 10, "ROAD", "CONFIRMED"), seg(10, 20, "UNRESOLVED", "PENDING"), seg(20, 30, "UNRESOLVED", "FAILED"), seg(80, 90, "UNRESOLVED", "UNAVAILABLE")];
  const drawn = withRoadPath(pts, segments);
  const runs = segmentsOf(drawn, GAP_MS).flatMap((s) => splitRuns(s, () => "#2563EB", true));
  const pending = runs.filter((r) => r.pending);
  const solid = runs.filter((r) => !r.pending && !r.sampled);
  assert.equal(pending.length, 1);
  assert.deepEqual(pending[0]!.pts.map((p) => p.at), [t(10), t(20)]);
  assert.ok(solid.length >= 1);
  assert.ok(solid.every((r) => r.pts.every((p) => (p as { estimated?: boolean }).estimated))); // only provider geometry is solid
  // Failed 20 -> 30 and unavailable 80 -> 90 are not drawn at all in road view (the map shows a gap); nothing joins 30 -> 80.
  const drawnAts = new Set(runs.flatMap((r) => r.pts.map((p) => p.at)));
  assert.equal(drawnAts.has(t(30)), false);
  assert.equal(drawnAts.has(t(80)), false);
  // Points without any line still get a dot (never invisible) and are not road geometry.
  assert.ok(undrawnPoints(drawn, GAP_MS, true).every((p) => !(p as { estimated?: boolean }).estimated));
});

test("after completion the same pair is drawn once (road only, no provisional copy); new readings after the answer are pending", () => {
  const segments = [seg(0, 10, "ROAD", "CONFIRMED")];
  const drawn = withRoadPath(pts.slice(0, 3), segments, { pendingAfter: t(10) });
  assert.equal(drawn.filter((p) => p.pending).length, 1); // only 10 -> 20 (after the answer)
  assert.equal(drawn.some((p) => p.pending && p.at === t(10)), false);
  // markPending: a track with no answer yet is provisional everywhere; a GPS gap still splits it (no line across 30 -> 80).
  const prov = markPending(pts);
  const runs = segmentsOf(prov, GAP_MS).flatMap((s) => splitRuns(s, () => "#2563EB", true));
  assert.ok(runs.every((r) => r.pending));
  assert.equal(runs.some((r) => r.pts.some((p) => p.at === t(30)) && r.pts.some((p) => p.at === t(80))), false);
});

/* ------------------------------------------------ socket dispatch ------------------------------------------------ */

test("socket: route-state events reach only watchers of the joined project they name", () => {
  const handlers = new Map<string, (...a: unknown[]) => void>();
  const fake: TrackingSocketLike = {
    connected: true, active: true,
    on: (e: string, f: (...a: never[]) => void) => { handlers.set(e, f as (...a: unknown[]) => void); return fake; },
    off: () => fake,
    emit: (e: string, ...a: unknown[]) => { if (e === "tracking:join") (a[1] as (r: { ok: boolean }) => void)({ ok: true }); return true; },
    connect: () => fake, disconnect: () => fake,
    io: { on: () => undefined, off: () => undefined },
  };
  __setTrackingDeps({ create: () => fake, refresh: async () => undefined });
  const got: unknown[] = [];
  const stop = watchProject(P, { onEvent: () => undefined, onRecovered: () => undefined, onRoute: (raw) => got.push(raw) });
  handlers.get("tracking:route-state")!(ev({ requestId: "a", status: "PENDING" }));
  handlers.get("tracking:route-state")!({ ...ev({ requestId: "b", status: "PENDING" }), projectId: "other" });
  assert.equal(got.length, 1);
  stop();
  __setTrackingDeps(null);
});
