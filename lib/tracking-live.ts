/**
 * Real-time GPS overlay of the tracking map (Phase 2, presentation only). The backend publishes `tracking:gps-persisted` on the `/tracking`
 * Socket.IO namespace AFTER it stored a reading; this module checks such an event against the sessions on screen and keeps it in a small
 * overlay that is laid over the REST answer (`overall-route`). REST stays the source of truth: every refresh replaces what it already holds,
 * an overlay entry survives only while it is NEWER than the REST data of its session.
 *
 * Rules (pure functions, nothing mutated):
 *  - PERIODIC / START / END: the session's latest raw observation (`lastLocation`); a reading within the route accuracy range (<= 200 m) is
 *    also appended to the session's route points, so the Phase A rules (`pickLocation`) decide the trusted marker exactly as for REST data:
 *    a newer low-accuracy / untrusted reading never moves the trusted marker.
 *  - ON_DEMAND: only the session's manual points; never the live location, never a route point.
 *  - Dedupe by `eventId`; per session an event that is not newer (capture time, then eventId for equal times) than the newest observation
 *    already known (REST or socket) is ignored. Times are compared as numbers (Date.parse), never as locale text.
 *  - The event must name this project, a session on screen, and that session's own person. Anything else is ignored.
 */
import type { OverallSession } from "@/lib/api/recceSessions";
import { GPS_ROUTE_MAX_M } from "@/lib/gps-location";

export const GPS_EVENT = "tracking:gps-persisted";
export type GpsSource = "START" | "PERIODIC" | "END" | "ON_DEMAND";
const SOURCES: readonly GpsSource[] = ["START", "PERIODIC", "END", "ON_DEMAND"];
const OID = /^[a-f\d]{24}$/i;

/** The backend payload (`tracking.bus.ts` emitPersisted, v 1). `receivedAt`, `motionState`, `accuracyClass` are additive (may be missing). */
export interface GpsEvent {
  v: 1; eventId: string; projectId: string; sessionIds: string[]; personId: string; source: GpsSource;
  capturedAt: string; capturedMs: number; lat: number; lng: number; accuracy: number;
  quality: string | null; sync: "ON_TIME" | "DELAYED"; receivedAt: string | null; motionState: string | null; accuracyClass: string | null;
}

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const str = (x: unknown, max = 200): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
const timeOf = (x: unknown): number | null => {
  if (typeof x !== "string" && !(x instanceof Date)) return null;
  const t = typeof x === "string" ? Date.parse(x) : x.getTime();
  return Number.isFinite(t) ? t : null;
};

/** Shape check of one received payload. Null = not a usable GPS event (ignored, never shown). */
export function parseGpsEvent(raw: unknown): GpsEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  if (e.v !== 1 || !str(e.eventId) || !str(e.projectId, 24) || !OID.test(e.projectId)) return null;
  if (!Array.isArray(e.sessionIds) || !e.sessionIds.length || e.sessionIds.length > 50 || !e.sessionIds.every((x) => typeof x === "string" && OID.test(x))) return null;
  const person = e.person as Record<string, unknown> | null | undefined;
  if (!person || typeof person !== "object" || !str(person.id, 64)) return null;
  if (typeof e.source !== "string" || !SOURCES.includes(e.source as GpsSource)) return null;
  const capturedMs = timeOf(e.capturedAt);
  if (capturedMs === null) return null;
  if (!num(e.lat) || !num(e.lng) || e.lat < -90 || e.lat > 90 || e.lng < -180 || e.lng > 180 || (e.lat === 0 && e.lng === 0)) return null;
  if (!num(e.accuracy) || e.accuracy < 0) return null;
  const receivedMs = e.receivedAt == null ? null : timeOf(e.receivedAt);
  if (e.receivedAt != null && receivedMs === null) return null;
  return {
    v: 1, eventId: e.eventId, projectId: e.projectId, sessionIds: e.sessionIds as string[], personId: person.id, source: e.source as GpsSource,
    capturedAt: new Date(capturedMs).toISOString(), capturedMs, lat: e.lat, lng: e.lng, accuracy: e.accuracy,
    quality: typeof e.quality === "string" ? e.quality : null, sync: e.sync === "DELAYED" ? "DELAYED" : "ON_TIME",
    receivedAt: receivedMs === null ? null : new Date(receivedMs).toISOString(),
    motionState: typeof e.motionState === "string" ? e.motionState : null, accuracyClass: typeof e.accuracyClass === "string" ? e.accuracyClass : null,
  };
}

/** Order of two observations: capture time, then eventId (stable for equal times). */
export const compareObs = (a: { capturedMs: number; eventId: string }, b: { capturedMs: number; eventId: string }) =>
  a.capturedMs !== b.capturedMs ? a.capturedMs - b.capturedMs : a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;

/** Overlay of ONE session: socket readings newer than the REST data. */
export interface SessionLive {
  /** PERIODIC / START / END readings in capture order (newest last). */
  live: GpsEvent[];
  /** ON_DEMAND readings in capture order. */
  manual: GpsEvent[];
}
export interface LiveState {
  projectId: string;
  /** eventIds already taken (bounded; the per-session ordering check also rejects repeats). */
  seen: string[];
  sessions: Record<string, SessionLive>;
}
export const emptyLive = (projectId: string): LiveState => ({ projectId, seen: [], sessions: {} });
const MAX_SEEN = 2000;
const MAX_PER_SESSION = 300;

/** What the screen currently shows: needed to decide whether an event belongs here. */
export interface ScreenSession {
  id: string; personId: string;
  /** Newest observation time already in the REST answer (lastLocation / last route point), ms. */
  restLiveMs: number | null;
  restManualMs: number | null;
  /** requestIds of the manual points REST already returned. */
  restManualRequests: string[];
}
export const screenOf = (sessions: OverallSession[]): ScreenSession[] => sessions.map((s) => ({
  id: s.id, personId: s.person.id, restLiveMs: restLiveMs(s), restManualMs: restManualMs(s),
  restManualRequests: (s.manualPoints ?? []).flatMap((p) => (p.requestId ? [p.requestId] : [])),
}));

export function restLiveMs(s: Pick<OverallSession, "lastLocation" | "points">): number | null {
  let best: number | null = null;
  const take = (t: number | null) => { if (t !== null && (best === null || t > best)) best = t; };
  take(timeOf(s.lastLocation?.at ?? null));
  for (const p of s.points) take(timeOf(p.at));
  return best;
}
const restManualMs = (s: Pick<OverallSession, "manualPoints">): number | null => {
  let best: number | null = null;
  for (const p of s.manualPoints ?? []) { const t = timeOf(p.at); if (t !== null && (best === null || t > best)) best = t; }
  return best;
};

export type ApplyOutcome = "ACCEPTED" | "INVALID" | "OTHER_PROJECT" | "NOT_ON_SCREEN" | "PERSON_MISMATCH" | "DUPLICATE" | "OLDER";
/** The request id behind an ON_DEMAND eventId (`ondemand:<requestId>`), else null. */
const requestOf = (eventId: string) => (eventId.startsWith("ondemand:") ? eventId.slice(9) : null);

/**
 * Applies one received payload. Returns the SAME state object when nothing changed (so React does not re-render), else a new one.
 * A multi-session event is applied to each named session that is on screen and belongs to the same person; others are skipped.
 */
export function applyGpsEvent(state: LiveState, raw: unknown, screen: ScreenSession[]): { state: LiveState; outcome: ApplyOutcome; event: GpsEvent | null } {
  const ev = parseGpsEvent(raw);
  if (!ev) return { state, outcome: "INVALID", event: null };
  if (ev.projectId !== state.projectId) return { state, outcome: "OTHER_PROJECT", event: ev };
  if (state.seen.includes(ev.eventId)) return { state, outcome: "DUPLICATE", event: ev };
  const onScreen = ev.sessionIds.map((id) => screen.find((s) => s.id === id)).filter((s): s is ScreenSession => !!s);
  if (!onScreen.length) return { state, outcome: "NOT_ON_SCREEN", event: ev };
  const own = onScreen.filter((s) => s.personId === ev.personId);
  if (!own.length) return { state, outcome: "PERSON_MISMATCH", event: ev };
  const manual = ev.source === "ON_DEMAND";
  const sessions = { ...state.sessions };
  let changed = false, duplicate = false;
  for (const s of own) {
    const cur = sessions[s.id] ?? { live: [], manual: [] };
    const list = manual ? cur.manual : cur.live;
    if (list.some((x) => x.eventId === ev.eventId)) { duplicate = true; continue; }
    if (manual) {
      const rid = requestOf(ev.eventId);
      if (rid && s.restManualRequests.includes(rid)) { duplicate = true; continue; }
    }
    // Newest known observation of this kind: the newest socket one, or REST's (equal capture time = REST already has it).
    const last = list[list.length - 1];
    const restMs = manual ? s.restManualMs : s.restLiveMs;
    if (restMs !== null && ev.capturedMs <= restMs) continue;
    if (last && compareObs(ev, last) <= 0) continue;
    const next = [...list, ev].slice(-MAX_PER_SESSION);
    sessions[s.id] = manual ? { ...cur, manual: next } : { ...cur, live: next };
    changed = true;
  }
  if (!changed) return { state, outcome: duplicate ? "DUPLICATE" : "OLDER", event: ev };
  const seen = [...state.seen, ev.eventId];
  return { state: { ...state, seen: seen.length > MAX_SEEN ? seen.slice(-MAX_SEEN) : seen, sessions }, outcome: "ACCEPTED", event: ev };
}

/** Drops overlay readings that the REST answer now holds (or a newer one), and sessions no longer on screen. Same object when unchanged. */
export function pruneLive(state: LiveState, screen: ScreenSession[]): LiveState {
  let changed = false;
  const sessions: Record<string, SessionLive> = {};
  for (const [id, cur] of Object.entries(state.sessions)) {
    const s = screen.find((x) => x.id === id);
    if (!s) { changed = true; continue; }
    const live = s.restLiveMs === null ? cur.live : cur.live.filter((e) => e.capturedMs > s.restLiveMs!);
    const manual = cur.manual.filter((e) => (s.restManualMs === null || e.capturedMs > s.restManualMs) && !s.restManualRequests.includes(requestOf(e.eventId) ?? "\u0000"));
    if (live.length !== cur.live.length || manual.length !== cur.manual.length) changed = true;
    if (live.length || manual.length) sessions[id] = { live, manual };
    else changed = true;
  }
  return changed ? { ...state, sessions } : state;
}

const R = 6371008.8;
const legMetres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
};

/**
 * REST sessions + overlay = what the map shows. Untouched sessions keep their object identity; the REST objects are never mutated.
 * Only readings still newer than the session's REST data are applied (a REST answer that arrived later and already holds them wins).
 */
export function mergeLive(sessions: OverallSession[], state: LiveState): OverallSession[] {
  if (!Object.keys(state.sessions).length) return sessions;
  let changed = false;
  const out = sessions.map((s) => {
    const o = state.sessions[s.id];
    if (!o || s.status !== "ACTIVE") return s;
    const restMs = restLiveMs(s), restMan = restManualMs(s);
    const live = o.live.filter((e) => restMs === null || e.capturedMs > restMs);
    const known = new Set((s.manualPoints ?? []).flatMap((p) => (p.requestId ? [p.requestId] : [])));
    const manual = o.manual.filter((e) => (restMan === null || e.capturedMs > restMan) && !known.has(requestOf(e.eventId) ?? "\u0000"));
    if (!live.length && !manual.length) return s;
    changed = true;
    let points = s.points;
    let lastLocation = s.lastLocation;
    if (live.length) {
      const add: OverallSession["points"] = [];
      let prev = s.points[s.points.length - 1] ?? null;
      for (const e of live) {
        if (e.accuracy > GPS_ROUTE_MAX_M) continue; // never a route point; it still becomes the raw (unverified) reading below
        add.push({ at: e.capturedAt, lat: e.lat, lng: e.lng, accuracy: e.accuracy, source: e.source, legM: prev ? legMetres(prev, e) : 0, quality: (e.quality as OverallSession["points"][number]["quality"]) ?? null, sync: e.sync });
        prev = add[add.length - 1]!;
      }
      if (add.length) points = [...s.points, ...add];
      const newest = live[live.length - 1]!;
      lastLocation = { lat: newest.lat, lng: newest.lng, accuracy: newest.accuracy, at: newest.capturedAt, stale: false, live: true };
    }
    const manualPoints = manual.length
      ? [...(s.manualPoints ?? []), ...manual.map((e) => ({ id: e.eventId, at: e.capturedAt, lat: e.lat, lng: e.lng, accuracy: Math.round(e.accuracy), quality: e.quality, syncStatus: e.sync, requestId: requestOf(e.eventId) }))]
      : s.manualPoints;
    return { ...s, points, lastLocation, manualPoints };
  });
  return changed ? out : sessions;
}

/** Socket-only facts of a session for the status panel (separate from GPS freshness): newest live / manual reading received by socket. */
export interface LiveMeta { liveAt: string | null; receivedAt: string | null; motionState: string | null; accuracyClass: string | null; manualAt: string | null }
export function liveMetaOf(state: LiveState, sessionId: string): LiveMeta | null {
  const o = state.sessions[sessionId];
  if (!o) return null;
  const l = o.live[o.live.length - 1] ?? null, m = o.manual[o.manual.length - 1] ?? null;
  return { liveAt: l?.capturedAt ?? null, receivedAt: l?.receivedAt ?? null, motionState: l?.motionState ?? null, accuracyClass: l?.accuracyClass ?? null, manualAt: m?.capturedAt ?? null };
}

/**
 * Reference ("server now") time for freshness: the REST answer's generatedAt, moved forward to the newest server receive time of a socket
 * reading. Both are SERVER clocks; the browser clock is never used.
 */
export function referenceTime(generatedAt: string | null, state: LiveState): string | null {
  let best = timeOf(generatedAt);
  for (const o of Object.values(state.sessions)) for (const e of [...o.live, ...o.manual]) {
    const t = timeOf(e.receivedAt);
    if (t !== null && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
}
