/**
 * Pure helpers for the Recce Sessions map: day grouping (Asia/Kolkata), day colours, sampled GPS distance per scope, and the
 * client-side playback timeline (interpolation + GPS gaps). No React, no Google Maps, no network: every function is deterministic.
 *
 * Rules (keep in sync with the UI tooltips):
 * - Points are the ACCEPTED points the backend already sends (routeOf: invalid / poor-accuracy / repeated / jump readings are never sent),
 *   in capturedAt order. One track = one session; tracks are never joined to each other.
 * - GPS gap: two consecutive points more than GAP_MS (30 min, the same rule the map uses to split a route, `segmentsOf` in
 *   tracking-map.tsx) apart. Nothing is drawn, interpolated or counted across a gap.
 * - Day: the Asia/Kolkata calendar day of a point (UTC+05:30, no DST). A SEGMENT between two consecutive accepted points belongs to
 *   the day of its END point. No synthetic midnight point is created and a segment is never counted in two days.
 * - Distance: haversine (R = 6 371 000 m, the backend's formula) over consecutive points of the same run. For a whole session the
 *   backend's own distanceM is preferred (it is computed from every accepted point, the drawn points may be thinned).
 * - Playback movement between two consecutive points is a straight interpolation between REAL samples, never a road route.
 *
 * Cases (documented, no unit-test runner in this app):
 *   dayKeyIST("2026-12-10T18:29:00Z") = "2026-12-10"; dayKeyIST("2026-12-10T18:30:00Z") = "2026-12-11".
 *   points 23:50 IST (day 1) -> 00:10 IST (day 2), 20 min apart: the segment is in day 2; day 1 shows only the 23:50 point; day 2's
 *   route starts at the 23:50 point; All Days counts the segment once.
 *   points 10:00 -> 10:40 (40 min > 30 min): two runs, the 10:00 -> 10:40 leg adds 0 m and the marker jumps at 10:40.
 *   a single point in scope: one run of one point, 0 m, the marker appears at that point.
 */

export const GAP_MS = 30 * 60_000;
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 24 * 3600_000;

/** Day 01 orange, Day 02 blue, Day 03 green, Day 04 purple, Day 05 teal, then an accessible extension (cycled when exhausted). */
export const DAY_COLORS = ["#F97316", "#2563EB", "#16A34A", "#9333EA", "#0D9488", "#DB2777", "#CA8A04", "#4F46E5", "#DC2626", "#0891B2", "#65A30D", "#7C2D12"];

/** `endAt`: estimated road vertices only = the END point time of their recorded pair, so the whole pair stays in that point's day. */
export interface TrackPoint { at: string; lat: number; lng: number; endAt?: string }
export interface Track {
  id: string;
  label: string;
  color: string;
  points: TrackPoint[];
  /** Backend distance of the whole session (from every accepted point). Used for "All Days". */
  distanceM?: number | null;
  /** True when the drawn points are fewer than the accepted points (the backend thinned the line). */
  thinned?: boolean;
  /** Playback: hide this track's marker once it has finished (a day part of a longer session; the next day part takes over). */
  hideWhenDone?: boolean;
}
export interface DayInfo { key: string; index: number; label: string; short: string; color: string }

const ms = (iso: string) => new Date(iso).getTime();
export const gapBetween = (a: TrackPoint, b: TrackPoint) => ms(b.at) - ms(a.at) > GAP_MS;

/** Asia/Kolkata calendar day "YYYY-MM-DD" of an ISO time. */
export function dayKeyIST(iso: string) {
  return new Date(ms(iso) + IST_OFFSET_MS).toISOString().slice(0, 10);
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-10" -> "10 Dec 2026". */
export function dayLabel(key: string) {
  const [y, m, d] = key.split("-");
  return `${d} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}
export const dayColor = (index: number) => DAY_COLORS[index % DAY_COLORS.length]!;

/**
 * Days present in the LOADED points (all tracks, hidden ones included), oldest first. The colour is keyed by this ordinal, so hiding a
 * session or choosing a day never recolours another day.
 */
export function buildDays(tracks: Pick<Track, "points">[]): DayInfo[] {
  const keys = new Set<string>();
  for (const t of tracks) for (const p of t.points) keys.add(dayKeyIST(p.at));
  return [...keys].sort().map((key, index) => {
    const n = String(index + 1).padStart(2, "0");
    return { key, index, short: `Day ${n}`, label: `Day ${n} – ${dayLabel(key)}`, color: dayColor(index) };
  });
}

/**
 * The track's points inside the scope, as runs of consecutive points (a run never crosses a GPS gap).
 * day = null: all points, split at gaps. day = "YYYY-MM-DD": every segment whose END point is on that day; the start point of the
 * first such segment may be on the previous day (it is the real sample the segment starts from). A lone point on the day whose
 * neighbours are gaps / other days is a run of one point.
 */
export function scopeRuns<P extends TrackPoint>(points: P[], day: string | null): P[][] {
  const runs: P[][] = [];
  let cur: P[] | null = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const prev = i > 0 ? points[i - 1]! : null;
    const inDay = day === null || dayKeyIST(p.endAt ?? p.at) === day;
    if (prev && inDay && !gapBetween(prev, p) && !(p as { break?: boolean }).break) {
      if (cur && cur[cur.length - 1] === prev) cur.push(p);
      else { cur = [prev, p]; runs.push(cur); }
    } else if (inDay) {
      cur = [p];
      runs.push(cur);
    } else {
      cur = null;
    }
  }
  return runs;
}

const R = 6371000;
export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function runsDistanceM(runs: TrackPoint[][]) {
  let m = 0;
  for (const r of runs) for (let i = 1; i < r.length; i++) m += haversineM(r[i - 1]!, r[i]!);
  return m;
}

/**
 * Sampled GPS distance of the tracks in the scope (metres). All Days: the backend's per-session distanceM when present. A day: haversine
 * over the day's runs (gaps add nothing). `approximate` = a day subset of a thinned session (drawn points are fewer than accepted ones).
 * Never used for money.
 */
export function scopeDistance(tracks: Track[], day: string | null) {
  let metres = 0;
  let approximate = false;
  for (const t of tracks) {
    if (day === null && t.distanceM != null) { metres += t.distanceM; continue; }
    metres += runsDistanceM(scopeRuns(t.points, day));
    if (t.thinned) approximate = true;
  }
  return { metres, approximate };
}

/* ------------------------------------------------ All Days colours ------------------------------------------------ */

/** Colour of a segment by the IST day of its END point (the same day rule as `scopeRuns`); unknown day = fallback. */
export function dayColorOf(days: DayInfo[], fallback: string) {
  const by = new Map(days.map((d) => [d.key, d.color]));
  return (at: string) => by.get(dayKeyIST(at)) ?? fallback;
}

/**
 * All Days playback in day colours: every track becomes one track per day (same points, `scopeRuns` day rule, never a joined gap).
 * Only the last day part keeps its marker when finished, so one marker per session is visible at a time.
 */
export function splitTracksByDay(tracks: Track[], days: DayInfo[]): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    const parts = days.map((d) => ({ d, pts: scopeRuns(t.points, d.key).flat() })).filter((x) => x.pts.length);
    parts.forEach(({ d, pts }, i) => out.push({ id: `${t.id}|${d.key}`, label: t.label, color: d.color, points: pts, distanceM: null, thinned: t.thinned, hideWhenDone: i < parts.length - 1 }));
  }
  return out;
}

/* ------------------------------------------------ timeline scope (day) ------------------------------------------------ */

export interface ScopeInterval { kind: "STATIONARY" | "TRAVEL" | "UNKNOWN"; from: string; to: string; durationMs: number; distanceM?: number; legs?: { toAt: string; m: number }[] }
const dayBounds = (key: string) => { const a = new Date(`${key}T00:00:00+05:30`).getTime(); return [a, a + DAY_MS] as const; };

/**
 * Totals of derived intervals inside the scope. All Days: as sent. A day: durations clipped to the IST day (observed time only),
 * travel distance from the legs whose END point is on that day (never split twice). Sums never overlap.
 */
export function timelineTotals(intervals: ScopeInterval[], day: string | null) {
  let travelMs = 0, stationaryMs = 0, unknownMs = 0, travelM = 0;
  for (const iv of intervals) {
    let ms0 = iv.durationMs;
    if (day) {
      const [a, b] = dayBounds(day);
      ms0 = Math.max(0, Math.min(b, ms(iv.to)) - Math.max(a, ms(iv.from)));
    }
    if (iv.kind === "TRAVEL") {
      travelMs += ms0;
      travelM += day ? (iv.legs ?? []).filter((l) => dayKeyIST(l.toAt) === day).reduce((n, l) => n + l.m, 0) : (iv.distanceM ?? 0);
    } else if (iv.kind === "STATIONARY") stationaryMs += ms0;
    else unknownMs += ms0;
  }
  return { travelMs, stationaryMs, unknownMs, travelM };
}
/** Intervals that touch the scope (a day), in time order. */
export const intervalsInScope = <I extends { from: string; to: string }>(intervals: I[], day: string | null) => (day ? intervals.filter((iv) => { const [a, b] = dayBounds(day); return ms(iv.to) > a && ms(iv.from) < b; }) : intervals);

/* ------------------------------------------------ estimated road route (presentation only) ------------------------------------------------ */

export interface RoadSeg { fromAt: string; toAt: string; kind: "ROAD" | "UNRESOLVED" | "STATIONARY"; roadM: number | null; path: [number, number][] | null; /** Phase 2 display state (older servers: absent). */ state?: string }

/** Two snapped road legs are drawn as ONE line only when they really meet (provider polylines are precise to about 1 m). */
export const ROAD_JOIN_M = 2;
/** A drawn vertex: `estimated` = provider road geometry, `sampled` = the straight chord ENDING here is sampled GPS, `break` = no line from the previous vertex. */
/** `pending` (Phase 2) = a recorded pair whose road route is still being generated: drawn amber dashed, never as a road and never hidden. */
/**
 * Progressive road route looks (lib/route-confirmation.ts), each on the END point of its pair: `provisional` (newest points of a running
 * session, blue dashed), `uncertain` (grey dashed), `recorded` (not loaded: thin recorded line); `sparse` on SUGGESTED road vertices.
 */
export type DrawnFlags = { endAt?: string; estimated?: true; sampled?: true; break?: true; pending?: true; provisional?: true; uncertain?: true; recorded?: true; sparse?: true };
export type RunLook = "" | "provisional" | "uncertain" | "recorded" | "sparse";
const lookOf = (p: { provisional?: boolean; uncertain?: boolean; recorded?: boolean; sparse?: boolean }): RunLook => (p.provisional ? "provisional" : p.uncertain ? "uncertain" : p.recorded ? "recorded" : p.sparse ? "sparse" : "");

/**
 * The line drawn in the Estimated Road Route view. Only ACCEPTED provider geometry is drawn solid, exactly as returned (first to last
 * vertex): the raw GPS endpoints of a matched pair are never added to it (a raw point can sit up to the snap limit away from the road,
 * which drew a spike out to the sample and back). Road vertices carry `estimated: true`, `endAt` (the pair's END time, for the day rule) and
 * a time interpolated along the path. Two legs are joined only when they share an endpoint (within ROAD_JOIN_M); otherwise the next leg
 * starts a new line (`break`). A pair without accepted geometry is a straight chord between its two RECORDED points (`sampled` on its
 * end point; the map hides it unless asked) that never touches a road line. Idle (stationary) pairs are not drawn (idle markers show them);
 * a GPS gap has no segment and is split by time. The recorded points stay the input: markers, popup and Cleaned / Raw GPS use them.
 */
/**
 * `opts.pendingAfter` (Phase 2, ISO): a pair the answer does not contain whose END is later than this (new readings after the answer was
 * built) is `pending`, not an unmatched chord. Segments with state PENDING are `pending` too. FAILED / UNAVAILABLE stay `sampled` (hidden
 * in road view = a visible gap; never a confirmed road).
 */
export function withRoadPath<P extends TrackPoint>(points: P[], segments: RoadSeg[] | null | undefined, opts: { pendingAfter?: string | null } = {}): (P & DrawnFlags)[] {
  if (!segments || points.length < 2) return points; // an empty answer is still an answer: its pairs are sampled chords
  const pairKey = (x: string, y: string) => `${ms(x)}|${ms(y)}`;
  const byPair = new Map(segments.filter((s) => s.kind === "ROAD" && s.path && s.path.length >= 2).map((s) => [pairKey(s.fromAt, s.toAt), s]));
  const stationary = new Set(segments.filter((s) => s.kind === "STATIONARY").map((s) => pairKey(s.fromAt, s.toAt)));
  const pending = new Set(segments.filter((s) => s.state === "PENDING").map((s) => pairKey(s.fromAt, s.toAt)));
  const known = new Set(segments.map((s) => pairKey(s.fromAt, s.toAt)));
  const after = opts.pendingAfter ? ms(opts.pendingAfter) : Infinity;
  const out: (P & DrawnFlags)[] = [];
  const last = () => out[out.length - 1];
  /** The recorded point `a` as the start of a chord (added once; never joined to a road line). */
  const rawStart = (a: P) => { const l = last(); if (!l || l.estimated || l.at !== a.at || l.lat !== a.lat || l.lng !== a.lng) out.push(l ? { ...a, break: true } : a); };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const key = pairKey(a.at, b.at);
    const seg = byPair.get(key);
    if (seg?.path) {
      const path = seg.path.map(([lat, lng]) => ({ lat, lng }));
      const lens = path.slice(1).map((p, k) => haversineM(path[k]!, p));
      const total = lens.reduce((n, x) => n + x, 0);
      const t0 = ms(a.at), dt = ms(b.at) - t0;
      let run = 0;
      const verts = path.map((p, k) => {
        if (k) run += lens[k - 1]!;
        const t = k === path.length - 1 ? ms(b.at) : total ? t0 + (dt * run) / total : t0 + (dt * k) / (path.length - 1);
        return { ...a, lat: p.lat, lng: p.lng, at: new Date(t).toISOString(), endAt: b.at, estimated: true } as P & DrawnFlags;
      });
      const l = last();
      if (l?.estimated && haversineM(l, verts[0]!) <= ROAD_JOIN_M) verts.shift(); // continuous with the previous leg: one line
      else if (l) verts[0]!.break = true; // independently snapped (or after a chord): a new line, never a connector
      out.push(...verts);
    } else if (stationary.has(key)) {
      rawStart(a);
      out.push({ ...b, break: true });
    } else if (pending.has(key) || (!known.has(key) && ms(b.at) > after)) {
      rawStart(a);
      out.push({ ...b, pending: true });
    } else {
      rawStart(a);
      out.push({ ...b, sampled: true });
    }
  }
  return out;
}

/** While a road route is being generated for a track that has no answer yet: every pair is provisional (amber dashed). */
export const markPending = <P extends TrackPoint>(points: P[]): (P & DrawnFlags)[] => points.map((p, i) => (i ? { ...p, pending: true as const } : p));

/** Playback with unmatched lines hidden: a sampled chord is not replayed as movement (the marker jumps, like across a gap). */
export const hideSampledChords = <P extends TrackPoint & { sampled?: true; break?: true }>(points: P[]): P[] => points.map((p) => (p.sampled ? { ...p, sampled: undefined, break: true as const } : p));

/** Recorded samples that get a small marker on the selected route: never road geometry and never an idle member; none in road view. */
export const routeMarkerPoints = <P extends { estimated?: boolean; episodeId?: string | null }>(points: P[], pointMarkers: boolean) => (pointMarkers ? points.filter((p) => !p.estimated && !p.episodeId) : []);

/** Road view without any road answer for a track (not loaded / not asked): every pair is a sampled chord, never a matched road. */
export const allSampled = <P extends TrackPoint>(points: P[]): (P & { sampled?: true })[] => points.map((p, i) => (i ? { ...p, sampled: true as const } : p));

/** Reasons that mean "never sent to the road service", and the group each one is reported in. */
const NOT_ATTEMPTED: Record<string, "cap" | "budget" | "stopped" | "noBasis"> = { NOT_REQUESTED: "cap", DAILY_BUDGET: "budget", NOT_BIKE_JOURNEY: "noBasis" };
/** Failure reasons the server verified for a pair it really sent. Anything else is "unknown": never guessed. */
const VERIFIED = new Set(["SERVICE_FAILED", "NO_ROAD_FOUND", "IMPLAUSIBLE", "INVALID_GEOMETRY", "SNAP_TOO_FAR"]);

/**
 * Coverage of the VISIBLE, LOADED scope (selected sessions, selected IST day by END point). moving = road + notAttempted + failed + unknown;
 * GPS gaps and idle pairs are counted apart. Pairs outside the scope, and scopes not loaded yet, are never counted here.
 */
export function scopeCoverage(list: { segments: (RoadSeg & { reason?: string | null; attempted?: boolean })[]; gaps: { fromAt: string; toAt: string }[] }[], day: string | null) {
  const inDay = (iso: string) => day === null || dayKeyIST(iso) === day;
  let road = 0, unresolved = 0, stationary = 0, gaps = 0, unknown = 0;
  const notAttempted = { cap: 0, budget: 0, stopped: 0, noBasis: 0 };
  const failed: Record<string, number> = {};
  for (const r of list) {
    for (const s of r.segments) {
      if (!inDay(s.toAt)) continue;
      if (s.kind === "ROAD") { road++; continue; }
      if (s.kind === "STATIONARY") { stationary++; continue; }
      unresolved++;
      const why = s.reason ?? "";
      if (NOT_ATTEMPTED[why]) notAttempted[NOT_ATTEMPTED[why]!]++;
      else if (s.attempted === false) notAttempted.stopped++; // the build stopped after a service failure before this pair was sent
      else if (VERIFIED.has(why)) failed[why] = (failed[why] ?? 0) + 1;
      else unknown++;
    }
    gaps += r.gaps.filter((g) => inDay(g.toAt)).length;
  }
  const moving = road + unresolved;
  return { road, unresolved, stationary, gaps, notAttempted, failed, unknown, moving, percent: moving ? Math.round((road / moving) * 100) : null };
}

/** Splits a route where no GPS came for longer than `gapMs`: the parts are drawn separately, the gap is never a straight "travel" line. */
export function segmentsOf<P extends { at: string }>(points: P[], gapMs: number) {
  const out: P[][] = [];
  let cur: P[] = [];
  for (const p of points) {
    const prev = cur[cur.length - 1];
    if (prev && ms(p.at) - ms(prev.at) > gapMs) { out.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Splits ONE gap-free run of drawn points into polylines: a new polyline wherever the day colour or the matched / sampled kind changes.
 * With `hideSampled`, a sampled chord is left out and ENDS the polyline (the next starts at its far end): roads on either side are never joined.
 * A vertex with `break` (independently snapped leg, idle pair, start of a chord) also starts a new polyline: nothing is drawn up to it.
 */
export function splitRuns<P extends { at: string; endAt?: string; sampled?: boolean; break?: boolean; pending?: boolean; provisional?: boolean; uncertain?: boolean; recorded?: boolean; sparse?: boolean }>(seg: P[], colorAt: (at: string) => string, hideSampled: boolean) {
  const out: { pts: P[]; color: string; sampled: boolean; pending: boolean; look: RunLook }[] = [];
  if (seg.length < 2) return out;
  const styleOf = (p: P) => ({ col: colorAt(p.endAt ?? p.at), sampled: !!p.sampled, pending: !!p.pending, look: lookOf(p) });
  const push = (pts: P[], st: ReturnType<typeof styleOf>) => out.push({ pts, color: st.col, sampled: st.sampled, pending: st.pending, look: st.look });
  let cur = [seg[0]!];
  let st = styleOf(seg[1]!);
  for (let i = 1; i < seg.length; i++) {
    const c = styleOf(seg[i]!);
    if (seg[i]!.break || (hideSampled && c.sampled)) { if (cur.length > 1) push(cur, st); cur = [seg[i]!]; st = i + 1 < seg.length ? styleOf(seg[i + 1]!) : c; continue; }
    if (c.col !== st.col || c.sampled !== st.sampled || c.pending !== st.pending || c.look !== st.look) { push(cur, st); cur = [seg[i - 1]!]; st = c; }
    cur.push(seg[i]!);
  }
  if (cur.length > 1) push(cur, st);
  return out;
}

/**
 * Recorded points the map would otherwise not show at all: no drawn line passes through them (alone between two GPS gaps, or every chord
 * around them is a hidden unmatched pair) and they are not part of a stationary place (that has its own marker). Estimated road vertices
 * are never returned. Display only: nothing is joined, filled or moved.
 */
export function undrawnPoints<P extends { at: string; endAt?: string; sampled?: boolean; break?: boolean; estimated?: boolean; episodeId?: string | null }>(points: P[], gapMs: number, hideSampled: boolean): P[] {
  // A recorded sample whose moment is a vertex of a drawn line is covered (a matched road leg ends at the sample's own time).
  const drawn = new Set<string>();
  for (const seg of segmentsOf(points, gapMs)) for (const run of splitRuns(seg, () => "", hideSampled)) for (const p of run.pts) drawn.add(p.at);
  return points.filter((p) => !p.estimated && !p.episodeId && !drawn.has(p.at));
}

/** Estimated road distance of ROAD segments in the scope (a segment belongs to the day of its END point), with its coverage. */
export function roadScope(segments: RoadSeg[] | null | undefined, day: string | null) {
  const inScope = (segments ?? []).filter((s) => day === null || dayKeyIST(s.toAt) === day);
  const moving = inScope.filter((s) => s.kind !== "STATIONARY");
  const road = moving.filter((s) => s.kind === "ROAD");
  return { metres: road.reduce((n, s) => n + (s.roadM ?? 0), 0), roadPairs: road.length, movingPairs: moving.length, complete: moving.length > 0 && road.length === moving.length };
}

/* ------------------------------------------------ playback timeline ------------------------------------------------ */

export interface PlaybackTrack { id: string; label: string; color: string; runs: { t: number; lat: number; lng: number }[][]; runTimes: number[][]; hideWhenDone?: boolean }
export interface Timeline {
  tracks: PlaybackTrack[];
  /** Sorted unique real times (ms) and their virtual times: an interval longer than GAP_MS is compressed to GAP_MS. */
  knotsReal: number[];
  knotsVirtual: number[];
  virtualMs: number;
  firstReal: number | null;
  lastReal: number | null;
}

export function buildTimeline(tracks: Track[], day: string | null): Timeline {
  const out: PlaybackTrack[] = [];
  const times = new Set<number>();
  for (const t of tracks) {
    const runs = scopeRuns(t.points, day).map((r) => r.map((p) => ({ t: ms(p.at), lat: p.lat, lng: p.lng })));
    if (!runs.length) continue;
    runs.forEach((r) => r.forEach((p) => times.add(p.t)));
    out.push({ id: t.id, label: t.label, color: t.color, runs, runTimes: runs.map((r) => r.map((p) => p.t)), ...(t.hideWhenDone ? { hideWhenDone: true } : {}) });
  }
  const knotsReal = [...times].sort((a, b) => a - b);
  const knotsVirtual: number[] = [];
  for (let i = 0; i < knotsReal.length; i++) knotsVirtual.push(i === 0 ? 0 : knotsVirtual[i - 1]! + Math.min(knotsReal[i]! - knotsReal[i - 1]!, GAP_MS));
  return { tracks: out, knotsReal, knotsVirtual, virtualMs: knotsVirtual[knotsVirtual.length - 1] ?? 0, firstReal: knotsReal[0] ?? null, lastReal: knotsReal[knotsReal.length - 1] ?? null };
}

/** Upper-bound binary search: index of the last element <= x (or -1). */
function lastLE(arr: number[], x: number) {
  let lo = 0, hi = arr.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid]! <= x) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

/** Virtual playback time -> real time (ms). Inside a compressed gap the real time moves proportionally (only the clock label uses it). */
export function realAt(tl: Timeline, v: number) {
  if (!tl.knotsReal.length) return null;
  const i = lastLE(tl.knotsVirtual, v);
  if (i < 0) return tl.knotsReal[0]!;
  if (i >= tl.knotsReal.length - 1) return tl.knotsReal[tl.knotsReal.length - 1]!;
  const v0 = tl.knotsVirtual[i]!, v1 = tl.knotsVirtual[i + 1]!, r0 = tl.knotsReal[i]!, r1 = tl.knotsReal[i + 1]!;
  return v1 === v0 ? r0 : r0 + ((v - v0) / (v1 - v0)) * (r1 - r0);
}

/** Playback length at 1x: a whole day of virtual time in about 60 s, never shorter than 20 s or longer than 5 min. */
export function playbackLengthMs(virtualMs: number) {
  return Math.min(300_000, Math.max(20_000, (virtualMs / DAY_MS) * 60_000));
}

export interface TrackFrame {
  id: string;
  /** null = the track has not started yet at this time. */
  pos: { lat: number; lng: number } | null;
  /** Per run: number of real points already passed, plus the interpolated head when moving inside that run. */
  revealed: { count: number; head: { lat: number; lng: number } | null }[];
  inGap: boolean;
  done: boolean;
}

/** Where each track is at real time `t`: straight interpolation inside a run, held at the last point across a gap (no movement). */
export function frameAt(tl: Timeline, t: number): TrackFrame[] {
  return tl.tracks.map((tr) => {
    const revealed = tr.runs.map(() => ({ count: 0, head: null as { lat: number; lng: number } | null }));
    let pos: { lat: number; lng: number } | null = null;
    let inGap = false;
    let done = false;
    for (let ri = 0; ri < tr.runs.length; ri++) {
      const run = tr.runs[ri]!;
      const first = run[0]!, last = run[run.length - 1]!;
      if (t < first.t) { if (pos) inGap = true; break; }
      if (t >= last.t) {
        revealed[ri] = { count: run.length, head: null };
        pos = { lat: last.lat, lng: last.lng };
        if (ri === tr.runs.length - 1) done = true;
        continue;
      }
      const k = lastLE(tr.runTimes[ri]!, t); // run[k].t <= t < run[k+1].t
      const a = run[k]!, b = run[k + 1]!;
      const f = (t - a.t) / (b.t - a.t);
      const head = { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
      revealed[ri] = { count: k + 1, head };
      pos = head;
      break;
    }
    return { id: tr.id, pos: done && tr.hideWhenDone ? null : pos, revealed, inGap, done };
  });
}
