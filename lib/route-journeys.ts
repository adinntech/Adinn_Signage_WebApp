import { haversineM, type TrackPoint } from "./tracking-playback";

/**
 * Outbound / Return split of ONE person + session + day route (pure; presentation only, nothing is stored or sent anywhere).
 *
 * The split is made from the recorded (cleaned) points only: chronological order, spatial progression away from the start and back, and
 * the stop (dwell) at the far end when there is one. It never assumes the return uses the same road, and it never splits on a single
 * drifting / outlying sample. When the evidence is not clear the route stays ONE complete route and `reason` says why (segmentation
 * uncertain), so a wrong "return" is never drawn.
 */
export const OUTBOUND_COLOR = "#2563EB";
export const RETURN_COLOR = "#DB2777";

export type JourneyPoint = TrackPoint & { episodeId?: string | null };
export interface JourneyLeg<P extends JourneyPoint = JourneyPoint> { kind: "OUTBOUND" | "RETURN"; label: "Outbound" | "Return"; color: string; points: P[] }
export type JourneyReason = "TOO_FEW_POINTS" | "SHORT_ROUTE" | "NO_TURNAROUND" | "NOT_A_ROUND_TRIP" | "OUTLIER_ONLY" | "UNCLEAR_PROGRESSION";
export interface JourneySplit<P extends JourneyPoint = JourneyPoint> { split: boolean; legs: JourneyLeg<P>[]; reason: JourneyReason | null; turnaroundM: number }

export const JOURNEY_RULES = {
  /** The farthest point from the start must be at least this far, otherwise the route is a local movement, not a trip. */
  minFarthestM: 1000,
  /** The route must finish within this share of the farthest distance from its start (it came back). */
  returnWithin: 0.4,
  /** Each leg needs at least this many recorded points. */
  minLegPoints: 3,
  /** Share of steps that must go away from the start (outbound) / back towards it (return); the rest tolerates drift and curves. */
  progression: 0.65,
  /** At least this many points must lie near the turnaround, so one stray sample can never be the turnaround. */
  supportNearTurn: 2,
  supportShare: 0.7,
} as const;

const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => haversineM(a, b);

/** `points` = the cleaned path of one group in recorded order (stationary members share the stay centre and an `episodeId`). */
export function splitJourneys<P extends JourneyPoint>(points: P[]): JourneySplit<P> {
  const one = (reason: JourneyReason, turnaroundM = 0): JourneySplit<P> => ({ split: false, legs: [], reason, turnaroundM });
  const R = JOURNEY_RULES;
  if (points.length < R.minLegPoints * 2 - 1) return one("TOO_FEW_POINTS");
  const s = points[0]!, e = points[points.length - 1]!;
  const d = points.map((p) => dist(s, p));
  let far = 0;
  for (let i = 1; i < d.length; i++) if (d[i]! > d[far]!) far = i;
  const dmax = d[far]!;
  if (dmax < R.minFarthestM) return one("SHORT_ROUTE", dmax);
  if (far === 0 || far === points.length - 1) return one("NO_TURNAROUND", dmax);
  if (dist(s, e) > R.returnWithin * dmax) return one("NOT_A_ROUND_TRIP", dmax);
  // The turnaround must be supported by neighbours (a stay, or several points near the far end), never by one stray sample.
  const near = d.filter((x) => x >= R.supportShare * dmax).length;
  if (near < R.supportNearTurn) return one("OUTLIER_ONLY", dmax);
  // Stay at the far end: out leg ends at its first member, return leg starts at its last (the stop itself belongs to neither trip).
  let outEnd = far, retStart = far;
  const ep = points[far]!.episodeId;
  if (ep) {
    while (outEnd > 0 && points[outEnd - 1]!.episodeId === ep) outEnd--;
    while (retStart < points.length - 1 && points[retStart + 1]!.episodeId === ep) retStart++;
  }
  const out = points.slice(0, outEnd + 1), ret = points.slice(retStart);
  if (out.length < R.minLegPoints || ret.length < R.minLegPoints) return one("TOO_FEW_POINTS", dmax);
  const share = (leg: P[], away: boolean) => {
    let ok = 0, n = 0;
    for (let i = 1; i < leg.length; i++) {
      const a = dist(s, leg[i - 1]!), b = dist(s, leg[i]!);
      if (Math.abs(a - b) < 1) continue; // an unmoved step says nothing about direction
      n++; if (away ? b > a : b < a) ok++;
    }
    return n ? ok / n : 0;
  };
  if (share(out, true) < R.progression || share(ret, false) < R.progression) return one("UNCLEAR_PROGRESSION", dmax);
  const legs: JourneyLeg<P>[] = [
    { kind: "OUTBOUND", label: "Outbound", color: OUTBOUND_COLOR, points: out },
    { kind: "RETURN", label: "Return", color: RETURN_COLOR, points: ret },
  ];
  return { split: true, legs, reason: null, turnaroundM: dmax };
}

export const JOURNEY_REASON_TEXT: Record<JourneyReason, string> = {
  TOO_FEW_POINTS: "too few recorded points to tell outbound from return",
  SHORT_ROUTE: "the route stays close to its start",
  NO_TURNAROUND: "no turnaround point inside the route",
  NOT_A_ROUND_TRIP: "the route does not come back near its start",
  OUTLIER_ONLY: "the far point is a single sample, not a stop",
  UNCLEAR_PROGRESSION: "the movement away and back is not clear enough",
};
