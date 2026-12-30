/**
 * One `/tracking` Socket.IO connection for the whole page (office side). Contract = backend `tracking.socket.ts`:
 *  - handshake `auth.token` = the normal access JWT (read again on every (re)connect; never logged, never stored here);
 *  - `tracking:join <projectId>` -> ack `{ ok: true }` | `{ ok: false, code: VALIDATION_ERROR | NOT_FOUND | TOKEN_EXPIRED }` (the server checks the
 *    role and the project scope; on TOKEN_EXPIRED it closes the socket); `tracking:leave <projectId>`;
 *  - server event `tracking:gps-persisted` (emitted only after the database write, only to joined project rooms);
 *  - server event `tracking:route-state` (road-route generation state; ids / times / counts only, same room rule).
 *
 * The namespace is opened through socket.io-client's shared Manager for the API origin, so when the Adinn Connect socket (namespace `/`) is
 * open both namespaces share one underlying connection. Projects are joined by reference count: two screens of one project = one join, and
 * the connection closes when the last screen leaves. After any reconnect every joined project is joined again and its screens are told to
 * reload from REST (nothing missed while offline is replayed by the socket).
 */
import { GPS_EVENT } from "@/lib/tracking-live";
import { ROUTE_EVENT, ROUTE_JOB_EVENT } from "@/lib/route-state";
/** Backend `EVENTS.sessionEnded` (project-lifecycle/tracking.bus.ts). */
export const SESSION_ENDED_EVENT = "tracking:session-ended";
/** Automatic Roads match state of one session (ids + state + time only); the screen re-reads `/verification`. */
export const ROUTE_MATCH_EVENT = "tracking:route-match";

export type TrackingConnection = "CONNECTING" | "CONNECTED" | "RECONNECTING" | "DISCONNECTED" | "ERROR";
export interface ProjectConnection { status: TrackingConnection; error: string | null }

/** The part of a socket.io-client Socket used here (tests pass a fake). */
export interface TrackingSocketLike {
  connected: boolean;
  active: boolean;
  on(ev: string, fn: (...a: never[]) => void): unknown;
  off(ev?: string, fn?: (...a: never[]) => void): unknown;
  emit(ev: string, ...a: unknown[]): unknown;
  connect(): unknown;
  disconnect(): unknown;
  io: { on(ev: string, fn: (...a: never[]) => void): unknown; off(ev?: string, fn?: (...a: never[]) => void): unknown };
}
export interface Deps { create: () => TrackingSocketLike; refresh: () => Promise<unknown> }

/** Namespace URL: the API origin + `/tracking` (same origin and `path` as the Connect socket, so the Manager is shared). */
export const trackingSocketUrl = (apiUrl: string) => `${new URL(apiUrl).origin}/tracking`;
export const TRACKING_SOCKET_PATH = "/socket.io";

/** Set once by the app (`use-tracking-socket.ts`: socket.io-client + the shared API client); tests pass fakes. */
let deps: Deps | null = null;
export function setTrackingDeps(d: Deps) { deps = d; }
/** Tests only: replace the socket factory / token refresh (null = none). Closes any open connection. */
export function __setTrackingDeps(d: Deps | null) {
  closeNow();
  deps = d;
}

interface Watcher { onEvent: (raw: unknown) => void; onRecovered: () => void; /** `tracking:route-state` (Phase 2); optional for older callers. */ onRoute?: (raw: unknown) => void; /** `tracking:route-job` (Phase 3d); optional. */ onJob?: (raw: unknown) => void; /** `tracking:session-ended` (server-closed session, e.g. automatic End); optional. */ onSession?: (raw: unknown) => void; /** `tracking:route-match`; optional. */ onMatch?: (raw: unknown) => void }
interface ProjectEntry { watchers: Set<Watcher>; joined: boolean; everJoined: boolean; error: string | null }

let sock: TrackingSocketLike | null = null;
let connState: TrackingConnection = "DISCONNECTED";
let refreshing = false;
let refreshTries = 0;
let onAttempt: (() => void) | null = null;
const projects = new Map<string, ProjectEntry>();
const listeners = new Set<() => void>();
const snapshots = new Map<string, ProjectConnection>();
const changed = () => { snapshots.clear(); listeners.forEach((l) => l()); };
const setConn = (s: TrackingConnection) => { if (connState !== s) { connState = s; changed(); } };

/** For useSyncExternalStore: stable object per project until something changes. */
export const subscribeTracking = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export function trackingConnection(projectId: string): ProjectConnection {
  const hit = snapshots.get(projectId);
  if (hit) return hit;
  const p = projects.get(projectId);
  let status: TrackingConnection = connState;
  if (p?.error) status = "ERROR";
  else if (connState === "CONNECTED" && p && !p.joined) status = "CONNECTING"; // connected, room not (yet) granted
  const v = { status, error: p?.error ?? null };
  snapshots.set(projectId, v);
  return v;
}

/** One refresh attempt per failure streak; a second failure in a row = ERROR (no endless loop). */
function refreshAndReconnect(s: TrackingSocketLike) {
  if (refreshing) return;
  if (refreshTries >= 1) { setConn("ERROR"); return; }
  refreshing = true;
  refreshTries += 1;
  setConn("RECONNECTING");
  (deps ? deps.refresh() : Promise.reject(new Error("NO_DEPS")))
    .then(() => { if (sock === s) s.connect(); })
    .catch(() => { if (sock === s) setConn("ERROR"); })
    .finally(() => { refreshing = false; });
}

function join(s: TrackingSocketLike, projectId: string) {
  s.emit("tracking:join", projectId, (r: { ok?: boolean; code?: string } | undefined) => {
    const p = projects.get(projectId);
    if (sock !== s || !p) return; // left meanwhile
    if (r?.ok) {
      const recovered = p.everJoined;
      p.joined = true; p.everJoined = true; p.error = null;
      changed();
      if (recovered) p.watchers.forEach((w) => w.onRecovered());
      return;
    }
    p.joined = false;
    if (r?.code === "TOKEN_EXPIRED") { refreshAndReconnect(s); return; } // the server closes the socket itself
    p.error = r?.code === "NOT_FOUND" ? "NO_ACCESS" : r?.code ?? "JOIN_FAILED";
    changed();
  });
}

function open(): TrackingSocketLike {
  if (sock) return sock;
  if (!deps) throw new Error("Tracking socket is not configured");
  const s = deps.create();
  sock = s;
  setConn("CONNECTING");
  s.on("connect", () => {
    refreshTries = 0;
    setConn("CONNECTED");
    for (const [id, p] of projects) { p.joined = false; p.error = null; join(s, id); }
    changed();
  });
  s.on("connect_error", ((e: Error) => {
    const msg = e?.message ?? "";
    if (msg === "UNAUTHORIZED") return refreshAndReconnect(s);
    if (msg === "FORBIDDEN") { setConn("ERROR"); return; } // role may not watch tracking: no retry
    setConn(s.active ? "RECONNECTING" : "ERROR"); // transport problem: the Manager retries by itself
  }) as (...a: never[]) => void);
  s.on("disconnect", ((reason: string) => {
    for (const p of projects.values()) p.joined = false;
    if (reason === "io client disconnect") setConn("DISCONNECTED");
    else if (reason === "io server disconnect") refreshAndReconnect(s); // only sent after an expired token (join answer) or a server close
    else setConn("RECONNECTING");
    changed();
  }) as (...a: never[]) => void);
  // The Manager may be shared with the Connect socket: this listener is removed again in closeNow (only ours).
  onAttempt = () => { if (sock === s) setConn("RECONNECTING"); };
  s.io.on("reconnect_attempt", onAttempt);
  s.on(GPS_EVENT, ((raw: unknown) => {
    const pid = raw && typeof raw === "object" ? (raw as { projectId?: unknown }).projectId : undefined;
    const p = typeof pid === "string" ? projects.get(pid) : undefined;
    if (!p || !p.joined) return; // only screens of the project this event names
    p.watchers.forEach((w) => w.onEvent(raw));
  }) as (...a: never[]) => void);
  // Route generation state: the same project-room rule (only joined projects, only the project the event names).
  s.on(ROUTE_EVENT, ((raw: unknown) => {
    const pid = raw && typeof raw === "object" ? (raw as { projectId?: unknown }).projectId : undefined;
    const p = typeof pid === "string" ? projects.get(pid) : undefined;
    if (!p || !p.joined) return;
    p.watchers.forEach((w) => w.onRoute?.(raw));
  }) as (...a: never[]) => void);
  // Route-job metadata (Phase 3d): same room rule; the payload is only ids + job status + seq.
  s.on(ROUTE_JOB_EVENT, ((raw: unknown) => {
    const pid = raw && typeof raw === "object" ? (raw as { projectId?: unknown }).projectId : undefined;
    const p = typeof pid === "string" ? projects.get(pid) : undefined;
    if (!p || !p.joined) return;
    p.watchers.forEach((w) => w.onJob?.(raw));
  }) as (...a: never[]) => void);
  // A session the server closed (automatic daily End): same room rule; payload = ids + end kind + times only (no location).
  s.on(SESSION_ENDED_EVENT, ((raw: unknown) => {
    const pid = raw && typeof raw === "object" ? (raw as { projectId?: unknown }).projectId : undefined;
    const p = typeof pid === "string" ? projects.get(pid) : undefined;
    if (!p || !p.joined) return;
    p.watchers.forEach((w) => w.onSession?.(raw));
  }) as (...a: never[]) => void);
  // Automatic Roads match state: same project-room rule.
  s.on(ROUTE_MATCH_EVENT, ((raw: unknown) => {
    const pid = raw && typeof raw === "object" ? (raw as { projectId?: unknown }).projectId : undefined;
    const p = typeof pid === "string" ? projects.get(pid) : undefined;
    if (!p || !p.joined) return;
    p.watchers.forEach((w) => w.onMatch?.(raw));
  }) as (...a: never[]) => void);
  return s;
}

function closeNow() {
  const s = sock;
  sock = null;
  projects.clear();
  refreshing = false;
  refreshTries = 0;
  if (s) { if (onAttempt) s.io.off("reconnect_attempt", onAttempt); s.off(); s.disconnect(); }
  onAttempt = null;
  connState = "DISCONNECTED";
  changed();
}

/** Start watching one project. Returns the function that stops it (the room is left when its last watcher stops). */
export function watchProject(projectId: string, w: Watcher): () => void {
  const s = open();
  let p = projects.get(projectId);
  if (!p) {
    p = { watchers: new Set(), joined: false, everJoined: false, error: null };
    projects.set(projectId, p);
    if (s.connected) join(s, projectId);
  }
  p.watchers.add(w);
  changed();
  return () => {
    const cur = projects.get(projectId);
    if (!cur) return;
    cur.watchers.delete(w);
    if (!cur.watchers.size) {
      projects.delete(projectId);
      if (sock === s && s.connected) s.emit("tracking:leave", projectId);
    }
    if (!projects.size && sock === s) closeNow();
    else changed();
  };
}

/** Tests: how many project rooms are watched and how many watchers each has. */
export const __trackingDebug = () => ({ open: !!sock, projects: [...projects].map(([id, p]) => ({ id, watchers: p.watchers.size, joined: p.joined })) });
