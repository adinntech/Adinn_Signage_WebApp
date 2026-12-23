import { dayLabel, GAP_MS, haversineM, segmentsOf, splitRuns, type TrackPoint } from "./tracking-playback";

/**
 * Route-only replay + Loaded Routes rows of the tracking map. Pure: no React, no Google Maps, no network, so every rule is unit-tested
 * (tests/unit/route-replay.test.ts).
 *
 * - The replay model is built from the SAME solid lines the map draws (gap split + `splitRuns` with unmatched chords hidden), so the marker
 *   can only travel where a line is visible. A GPS gap, an unmatched chord, an independently snapped leg or another session is never a
 *   connector: the marker simply continues at the next solid line (zero distance), nothing is drawn or simulated between them.
 * - Progress is GEOMETRIC (metres along the loaded road lines in recorded order). Recorded timestamps, the 10-minute sampling interval
 *   and stationary waiting never enter the animation. The animation length is a UI duration (`replayDurationMs`), not a travel speed.
 * - Nothing here changes a recorded point, a timestamp or a session duration.
 */
export type DrawnPoint = TrackPoint & { sampled?: boolean; break?: boolean; provisional?: boolean; uncertain?: boolean; recorded?: boolean; sparse?: boolean };

export interface ReplayRun { color: string; pts: { lat: number; lng: number }[]; cum: number[]; lengthM: number; startM: number }
export interface ReplayModel { runs: ReplayRun[]; totalM: number }

/** `parts` in chronological order (one per route group / day); each part keeps its own colour. */
export function buildReplayModel(parts: { color: string; points: DrawnPoint[] }[], gapMs = GAP_MS): ReplayModel {
  const runs: ReplayRun[] = [];
  let offset = 0;
  for (const part of parts) {
    for (const seg of segmentsOf(part.points, gapMs)) {
      for (const line of splitRuns(seg, () => part.color, true)) {
        if (line.sampled || line.look === "provisional" || line.look === "uncertain") continue; // an unmatched / provisional / uncertain chord is never replayed
        const pts = line.pts.map((p) => ({ lat: p.lat, lng: p.lng }));
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + haversineM(pts[i - 1]!, pts[i]!));
        const lengthM = cum[cum.length - 1]!;
        if (pts.length < 2 || !(lengthM > 0)) continue;
        runs.push({ color: line.color, pts, cum, lengthM, startM: offset });
        offset += lengthM;
      }
    }
  }
  return { runs, totalM: offset };
}

/** Position `distM` metres along the loaded lines (clamped). A run boundary is a jump: the next run starts where the distance continues. */
export function positionAt(m: ReplayModel, distM: number) {
  if (!m.runs.length) return null;
  const d = Math.max(0, Math.min(m.totalM, distM));
  let ri = m.runs.length - 1;
  for (let i = 0; i < m.runs.length; i++) if (d <= m.runs[i]!.startM + m.runs[i]!.lengthM) { ri = i; break; }
  const run = m.runs[ri]!;
  const local = Math.max(0, Math.min(run.lengthM, d - run.startM));
  let lo = 0, hi = run.cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (run.cum[mid]! <= local) lo = mid; else hi = mid; }
  const span = run.cum[hi]! - run.cum[lo]!;
  const t = span > 0 ? (local - run.cum[lo]!) / span : 0;
  const a = run.pts[lo]!, b = run.pts[hi]!;
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, color: run.color, runIndex: ri };
}

export const REPLAY_MIN_MS = 4_000;
export const REPLAY_MAX_MS = 25_000;
/** Visual length of the animation: about one second per kilometre, never shorter than 4 s or longer than 25 s. Not a travel speed. */
export const replayDurationMs = (totalM: number) => Math.round(Math.max(REPLAY_MIN_MS, Math.min(REPLAY_MAX_MS, (Math.max(0, totalM) / 1000) * 1000)));

/** First and last point of the loaded solid lines: the displayed route's start / end (not necessarily the session's own). */
export function endpointsOf(m: ReplayModel) {
  const a = m.runs[0], z = m.runs[m.runs.length - 1];
  return a && z ? { start: a.pts[0]!, end: z.pts[z.pts.length - 1]! } : null;
}

/* ------------------------------------------------ line icons (direction arrows) ------------------------------------------------ */

export interface LineIcon { icon: Record<string, unknown>; offset: string; repeat: string }
export const ARROW_FIRST_PX = 45;
export const ARROW_REPEAT_PX = 120;
/**
 * Icons of one drawn polyline: the dash pattern (colour-exhausted variant or unmatched line) and, for a solid matched road, a white forward
 * arrow every ARROW_REPEAT_PX SCREEN pixels, so the density is the same at every zoom level and no per-vertex marker exists. The arrow points
 * along the path order = recorded travel order; Google rotates it with each local segment (curves, junctions, U-turns).
 */
export function lineIcons(o: { dashed: boolean; arrows: boolean; faded: boolean; arrowPath: number | string }): LineIcon[] {
  const icons: LineIcon[] = [];
  if (o.dashed) icons.push({ icon: { path: "M 0,-1 0,1", strokeOpacity: o.faded ? 0.25 : 1, scale: 3 }, offset: "0", repeat: "12px" });
  if (o.arrows) icons.push({ icon: { path: o.arrowPath, scale: 2.2, fillColor: "#FFFFFF", fillOpacity: o.faded ? 0.4 : 1, strokeColor: "#FFFFFF", strokeOpacity: o.faded ? 0.4 : 1, strokeWeight: 1 }, offset: `${ARROW_FIRST_PX}px`, repeat: `${ARROW_REPEAT_PX}px` });
  return icons;
}

/* ------------------------------------------------ labels ------------------------------------------------ */

/** HH:MM:SS; hours are never wrapped (a 30-hour session is 30:00:00). */
export const durationHms = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
/** "23 Dec". */
export const dayShort = (key: string) => dayLabel(key).slice(0, -5);
/** "23 Dec 2026", "23–24 Dec 2026", "30 Nov – 01 Dec 2026" (IST day keys; days are zero-padded like `dayLabel`). */
export function dateRangeLabel(keys: string[]) {
  const k = [...new Set(keys)].sort();
  if (!k.length) return "-";
  if (k.length === 1) return dayLabel(k[0]!);
  const a = k[0]!, z = k[k.length - 1]!;
  if (a.slice(0, 7) === z.slice(0, 7)) return `${a.slice(8)}–${dayLabel(z)}`;
  return `${a.slice(0, 4) === z.slice(0, 4) ? dayShort(a) : dayLabel(a)} – ${dayLabel(z)}`;
}

/* ------------------------------------------------ Loaded Routes rows ------------------------------------------------ */

export interface LoadedRowInput {
  sessionId: string; personName: string; sessionLabel: string; status: "ACTIVE" | "ENDED";
  /** Full recorded session time (server value, never changed by a day filter or a replay). */
  durationMs: number;
  /** Estimated travel of the selected scope from the recorded / cleaned GPS (existing metric; never money). */
  travelM: number; travelApproximate: boolean;
  groups: { key: string; day: string; color: string; dashed: boolean; points: DrawnPoint[] }[];
  /** Matched road distance of the same scope; null = no road answer (road estimate off). */
  road: { metres: number; roadPairs: number; movingPairs: number; complete: boolean } | null;
  /** A day is selected: the session time is still the whole session. */
  dayFiltered: boolean;
}
export interface LoadedRow {
  id: string; person: string; session: string;
  dates: { key: string; label: string; short: string; color: string; dashed: boolean }[]; dateText: string;
  travelM: number; travelApproximate: boolean;
  /** "Road matched 12.1 km · Partial" (partial) or "Road estimate 72.3 km"; null when there is nothing to say. */
  roadNote: string | null; partial: boolean;
  durationMs: number; fullSessionNote: boolean; status: "ACTIVE" | "ENDED";
  model: ReplayModel; playable: boolean;
  endpoints: { start: { lat: number; lng: number }; end: { lat: number; lng: number } } | null;
}
const km2 = (m: number) => `${(m / 1000).toFixed(1)} km`;

export function loadedRow(i: LoadedRowInput): LoadedRow {
  const groups = [...i.groups].sort((a, b) => a.day.localeCompare(b.day));
  const model = buildReplayModel(groups.map((g) => ({ color: g.color, points: g.points })));
  const partial = !!i.road && i.road.movingPairs > 0 && !i.road.complete;
  const roadNote = !i.road || !i.road.movingPairs ? null : i.road.complete ? `Road estimate ${km2(i.road.metres)}` : `Road matched ${km2(i.road.metres)} · Partial`;
  return {
    id: i.sessionId, person: i.personName, session: i.sessionLabel,
    dates: groups.map((g) => ({ key: g.day, label: dayLabel(g.day), short: dayShort(g.day), color: g.color, dashed: g.dashed })),
    dateText: dateRangeLabel(groups.map((g) => g.day)),
    travelM: i.travelM, travelApproximate: i.travelApproximate, roadNote, partial,
    durationMs: i.durationMs, fullSessionNote: i.dayFiltered, status: i.status,
    model, playable: model.totalM > 0, endpoints: endpointsOf(model),
  };
}

/** Totals of the listed rows: every session once (a session on several dates is ONE row, so its time is never added twice). */
export const loadedTotals = (rows: Pick<LoadedRow, "travelM" | "durationMs">[]) => ({ travelM: rows.reduce((n, r) => n + r.travelM, 0), durationMs: rows.reduce((n, r) => n + r.durationMs, 0) });

/* ------------------------------------------------ Loaded Routes entries (one per person + session + day [+ leg]) ------------------------------------------------ */

export type RouteMode = "ROAD" | "CLEANED";
export interface RouteEntryInput {
  /** Unique id of the entry: the route group key, plus `#out` / `#ret` for a leg. */
  id: string; groupKey: string; sessionId: string; dayKey: string;
  personName: string; sessionLabel: string; status: "ACTIVE" | "ENDED";
  /** Full recorded session time (server value). Counted ONCE per session in the totals. */
  durationMs: number;
  routeType: "Estimated Road Route" | "Cleaned GPS" | "Outbound" | "Return" | "Complete Route";
  color: string; dashed: boolean; mode: RouteMode;
  travelM: number; travelApproximate: boolean;
  road: { metres: number; roadPairs: number; movingPairs: number; complete: boolean } | null;
  /** Displayed points of this entry in recorded order (road vertices flagged `estimated` when the road estimate is used). */
  points: DrawnPoint[];
  /** Recorded (not estimated) first / last point times of the entry. */
  startAt: string | null; endAt: string | null;
  /** Accepted GPS points of this entry (recorded samples of its day, each counted once). Optional: older callers show "—". */
  pointCount?: number;
}
export interface RouteEntry extends LoadedRow {
  groupKey: string; sessionId: string; dayKey: string; dateLabel: string;
  routeType: RouteEntryInput["routeType"]; color: string; dashed: boolean; mode: RouteMode;
  startAt: string | null; endAt: string | null;
  pointCount?: number;
}
export function routeEntry(i: RouteEntryInput): RouteEntry {
  const model = buildReplayModel([{ color: i.color, points: i.points }]);
  const partial = i.mode === "ROAD" && !!i.road && i.road.movingPairs > 0 && !i.road.complete;
  const roadNote = i.mode !== "ROAD" || !i.road || !i.road.movingPairs ? null : i.road.complete ? `Road estimate ${km2(i.road.metres)}` : `Road matched ${km2(i.road.metres)} · Partial`;
  return {
    id: i.id, groupKey: i.groupKey, sessionId: i.sessionId, dayKey: i.dayKey, dateLabel: dayLabel(i.dayKey),
    person: i.personName, session: i.sessionLabel, dates: [{ key: i.dayKey, label: dayLabel(i.dayKey), short: dayShort(i.dayKey), color: i.color, dashed: i.dashed }], dateText: dayLabel(i.dayKey),
    travelM: i.travelM, travelApproximate: i.travelApproximate, roadNote, partial,
    durationMs: i.durationMs, fullSessionNote: true, status: i.status,
    model, playable: model.totalM > 0, endpoints: endpointsOf(model),
    routeType: i.routeType, color: i.color, dashed: i.dashed, mode: i.mode, startAt: i.startAt, endAt: i.endAt, ...(i.pointCount != null ? { pointCount: i.pointCount } : {}),
  };
}
/** Totals: distance of every listed entry (legs partition their route, so nothing is counted twice); each SESSION's time once. */
export function entryTotals(rows: Pick<RouteEntry, "travelM" | "durationMs" | "sessionId">[]) {
  const seen = new Set<string>();
  let durationMs = 0, travelM = 0;
  for (const r of rows) { travelM += r.travelM; if (!seen.has(r.sessionId)) { seen.add(r.sessionId); durationMs += r.durationMs; } }
  return { travelM, durationMs, sessions: seen.size };
}
