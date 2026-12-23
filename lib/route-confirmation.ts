import { GAP_MS, haversineM, ROAD_JOIN_M, type DrawnFlags } from "./tracking-playback";

/**
 * Progressive road route ("Load Road Route"). Pure display rules, no React and no API client (unit-tested in tests/unit).
 *
 * Classes of a recorded pair (a -> b), one look each on the map:
 *  - Provisional: the pair ends among the newest `buffer` accepted points of a RUNNING session -> blue dashed straight line. It becomes
 *    eligible only when newer accepted points arrive (time alone never confirms it).
 *  - Gap: more than 30 minutes between the two points -> nothing is drawn (the line is split; also after End).
 *  - Not loaded: eligible but no answer for it in this page -> thin recorded line between the two recorded points.
 *  - Road-aligned (dense GPS) / Suggested road (sparse GPS, LOW): the server's classification of the provider geometry -> solid / lighter
 *    solid. Geometry lives in this page only (query cache), never stored.
 *  - Uncertain: everything else the server could not support -> grey dashed straight line between the recorded points.
 * An answer is used for a pair only when its pair key (both times) AND both endpoints still match the recorded points; after a late offline
 * reading changes the pairs, the old geometry is dropped and the pair is "Not loaded" until the user loads again.
 */
export type RouteClass = "ROAD_ALIGNED" | "SUGGESTED" | "UNCERTAIN" | "NOT_LOADED";
export interface ConfirmSeg {
  segmentId?: string; fromAt: string; toAt: string; from?: { lat: number; lng: number }; to?: { lat: number; lng: number };
  kind: "ROAD" | "UNRESOLVED" | "STATIONARY"; path: [number, number][] | null; routeClass?: RouteClass | null; support?: "DENSE" | "SPARSE" | null; reason?: string | null;
}
type Pt = { at: string; lat: number; lng: number };
const ms = (iso: string) => new Date(iso).getTime();
const key = (a: string, b: string) => `${ms(a)}|${ms(b)}`;
const same = (p: { lat: number; lng: number }, q: { lat: number; lng: number } | undefined) => !!q && p.lat.toFixed(6) === q.lat.toFixed(6) && p.lng.toFixed(6) === q.lng.toFixed(6);
/** Default confirmation buffer (newest accepted points kept provisional) when the server does not say (older servers). */
export const DEFAULT_CONFIRM_BUFFER = 2;

/**
 * End time after which a pair is provisional, or null (ended session: nothing provisional). Same rule as the server (`confirmationOf`): the
 * pair ending at point n-1-buffer is the last eligible one; with too few points every pair is provisional.
 */
export function provisionalCut(points: { at: string }[], active: boolean, buffer = DEFAULT_CONFIRM_BUFFER): string | null {
  if (!active || !points.length) return null;
  const k = points.length - 1 - buffer;
  return k < 1 ? points[0]!.at : points[k]!.at;
}

/** The answer for this exact pair (same times and the same recorded endpoints), or null. */
function matchOf(segs: Map<string, ConfirmSeg>, a: Pt, b: Pt) {
  const s = segs.get(key(a.at, b.at));
  if (!s) return null;
  if (s.from && !same(a, s.from)) return null;
  if (s.to && !same(b, s.to)) return null;
  return s;
}
const classOf = (s: ConfirmSeg): RouteClass | "STATIONARY" => (s.kind === "STATIONARY" ? "STATIONARY" : s.routeClass ?? (s.kind === "ROAD" ? "ROAD_ALIGNED" : "UNCERTAIN"));

/**
 * Drawn vertices of one session's points (same point list the map draws). Only ROAD_ALIGNED / SUGGESTED answers add provider vertices
 * (`estimated`, SUGGESTED also `sparse`); every other pair is a straight chord between its two RECORDED points with a look flag on its end
 * point (`provisional`, `uncertain`, `recorded`). Idle (stationary) pairs and GPS gaps draw nothing (`break`).
 */
export function confirmedRoadPath<P extends Pt>(points: P[], segments: ConfirmSeg[] | null | undefined, opts: { provisionalAfter?: string | null } = {}): (P & DrawnFlags)[] {
  if (points.length < 2) return points;
  const segs = new Map((segments ?? []).map((s) => [key(s.fromAt, s.toAt), s]));
  const cut = opts.provisionalAfter ? ms(opts.provisionalAfter) : Infinity;
  const out: (P & DrawnFlags)[] = [];
  const last = () => out[out.length - 1];
  const rawStart = (a: P) => { const l = last(); if (!l || l.estimated || l.at !== a.at || l.lat !== a.lat || l.lng !== a.lng) out.push(l ? { ...a, break: true } : a); };
  const chord = (a: P, b: P, look: "provisional" | "uncertain" | "recorded") => { rawStart(a); out.push({ ...b, [look]: true } as P & DrawnFlags); };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    if (ms(b.at) - ms(a.at) > GAP_MS) { // gap: never joined
      // The first pair has no earlier step that added its start: without this the session's START point (office, before a long stay) vanished
      // from the drawn points and the Start marker moved to the first movement point.
      if (!out.length) out.push(a);
      out.push({ ...b, break: true });
      continue;
    }
    if (ms(b.at) > cut) { chord(a, b, "provisional"); continue; }
    const s = matchOf(segs, a, b);
    const c = s ? classOf(s) : "NOT_LOADED";
    if (c === "STATIONARY") { rawStart(a); out.push({ ...b, break: true }); continue; }
    if ((c === "ROAD_ALIGNED" || c === "SUGGESTED") && s?.path && s.path.length >= 2) {
      const path = s.path.map(([lat, lng]) => ({ lat, lng }));
      const lens = path.slice(1).map((p, k) => haversineM(path[k]!, p));
      const total = lens.reduce((n, x) => n + x, 0);
      const t0 = ms(a.at), dt = ms(b.at) - t0;
      let run = 0;
      const verts = path.map((p, k) => {
        if (k) run += lens[k - 1]!;
        const t = k === path.length - 1 ? ms(b.at) : total ? t0 + (dt * run) / total : t0 + (dt * k) / (path.length - 1);
        return { ...a, lat: p.lat, lng: p.lng, at: new Date(t).toISOString(), endAt: b.at, estimated: true, ...(c === "SUGGESTED" ? { sparse: true } : {}) } as P & DrawnFlags;
      });
      const l = last();
      if (l?.estimated && !!l.sparse === (c === "SUGGESTED") && haversineM(l, verts[0]!) <= ROAD_JOIN_M) verts.shift();
      else if (l) verts[0]!.break = true;
      out.push(...verts);
      continue;
    }
    chord(a, b, c === "UNCERTAIN" ? "uncertain" : "recorded");
  }
  return out;
}

/**
 * Eligible pairs of the drawn points that this page has no usable answer for (not loaded, not sent because of a limit, or whose endpoints
 * changed). `fromAt` = start of the earliest such pair (the server routes pairs whose END is after it). Gaps are never counted.
 */
export function missingPairs(points: Pt[], segments: ConfirmSeg[] | null | undefined, cut: string | null) {
  const segs = new Map((segments ?? []).map((s) => [key(s.fromAt, s.toAt), s]));
  const limit = cut ? ms(cut) : Infinity;
  let count = 0;
  let fromAt: string | null = null;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    if (ms(b.at) > limit || ms(b.at) - ms(a.at) > GAP_MS) continue;
    const s = matchOf(segs, a, b);
    if (s && classOf(s) !== "NOT_LOADED") continue;
    count++;
    fromAt ??= a.at;
  }
  return { count, fromAt };
}

/**
 * Merges a "Load again" answer (a later range) into the answer already in this page: the newer answer wins for the same pair, pairs of the
 * old answer stay. Geometry stays in the page only.
 */
export function mergeRoadAnswers<T extends { segments: S[]; gaps: G[] }, S extends { fromAt: string; toAt: string }, G extends { fromAt: string; toAt: string }>(old: T | null | undefined, fresh: T): T {
  if (!old) return fresh;
  const seg = new Map(old.segments.map((s) => [key(s.fromAt, s.toAt), s]));
  for (const s of fresh.segments) seg.set(key(s.fromAt, s.toAt), s);
  const gaps = new Map(old.gaps.map((g) => [key(g.fromAt, g.toAt), g]));
  for (const g of fresh.gaps) gaps.set(key(g.fromAt, g.toAt), g);
  const byStart = (x: { fromAt: string }, y: { fromAt: string }) => ms(x.fromAt) - ms(y.fromAt);
  return { ...fresh, segments: [...seg.values()].sort(byStart), gaps: [...gaps.values()].sort(byStart) };
}

/** Request range of a first load: the IST day (if chosen) or the whole session, up to a minute from now (the server applies eligibility). */
export function loadRange(day: string | null, now = Date.now()) {
  const fromAt = day ? new Date(Date.parse(`${day}T00:00:00+05:30`) - 1).toISOString() : "2000-01-01T00:00:00.000Z";
  return { fromAt, toAt: new Date(now + 60_000).toISOString() };
}

/** Plain-language label of a route class (never "verified" or "actual"). */
export const ROUTE_CLASS_LABEL: Record<RouteClass, string> = {
  ROAD_ALIGNED: "Road-aligned (dense GPS)",
  SUGGESTED: "Suggested road (sparse GPS) — LOW",
  UNCERTAIN: "Uncertain",
  NOT_LOADED: "Not loaded",
};

/** Default (not loaded) view of a running session: the cleaned line as before, only the pairs after `cut` are provisional (blue dashed). */
export function provisionalTail<P extends Pt>(points: P[], cut: string | null): (P & DrawnFlags)[] {
  if (!cut) return points;
  const c = ms(cut);
  return points.map((p, i) => (i && ms(p.at) > c ? { ...p, provisional: true as const } : p));
}
