import { dayKeyIST, haversineM, type DayInfo } from "@/lib/tracking-playback";

/**
 * Details of ONE rendered route segment (presentation only; nothing is stored or sent). The clicked map position is resolved to the
 * recorded pair that contains it, then described with the backend's own fields. Internal codes are turned into plain words.
 */
export interface SegPoint { at: string; lat: number; lng: number; accuracy?: number | null; estimated?: boolean; sampled?: boolean }
export interface SegRoad {
  fromAt: string; toAt: string; kind: "ROAD" | "UNRESOLVED" | "STATIONARY"; attempted?: boolean; straightM: number; roadM: number | null; reason?: string | null;
  mode?: "TWO_WHEELER" | "DRIVE" | null; basis?: "JOURNEY" | "DECLARED_MODE" | "ASSUMED" | "PUBLIC_TRANSPORT_ESTIMATE" | null;
  confidence?: "HIGH" | "ACCEPTABLE" | "LOW" | "REJECTED" | null; snapStartM?: number | null; snapEndM?: number | null; snapToleranceM?: number | null;
  /** Progressive Load class (older answers: absent). */
  routeClass?: "ROAD_ALIGNED" | "SUGGESTED" | "UNCERTAIN" | "NOT_LOADED" | null;
}
export interface SegmentDetails {
  person: string; session: string; dayLabel: string; dayColor: string; date: string;
  from: string; to: string; durationMs: number;
  type: "Estimated Road Route" | "Sampled GPS" | "Idle Location";
  mode: string; basis: string; startAccuracyM: number | null; endAccuracyM: number | null;
  roadM: number | null; straightM: number; availability: string; confidence: string | null; snap: string | null;
}

const ms = (iso: string) => new Date(iso).getTime();
export const MODE_LABEL: Record<string, string> = { TWO_WHEELER: "Two-wheeler (TWO_WHEELER)", DRIVE: "Ordinary roads (DRIVE)" };
export const BASIS_LABEL: Record<string, string> = {
  JOURNEY: "Confirmed bike journey (JOURNEY)", DECLARED_MODE: "Bike mode chosen at Start (DECLARED_MODE)",
  ASSUMED: "Travel mode not recorded — two-wheeler assumed (ASSUMED)", PUBLIC_TRANSPORT_ESTIMATE: "Public transport / Without Bike — road estimate (PUBLIC_TRANSPORT_ESTIMATE)",
};
export const REASON_LABEL: Record<string, string> = {
  UNKNOWN: "Reason not recorded",
  NOT_REQUESTED: "Not attempted: request limit of one load reached", DAILY_BUDGET: "Not attempted: today's request budget is used up", SERVICE_FAILED: "Road service unavailable", NO_ROAD_FOUND: "No road found for this pair", IMPLAUSIBLE: "Road rejected: implausible detour or speed",
  INVALID_GEOMETRY: "Road rejected: invalid geometry", SNAP_TOO_FAR: "Road rejected: too far from the recorded GPS point", NOT_BIKE_JOURNEY: "No travel basis for this interval",
  POOR_ACCURACY: "Uncertain: a GPS point is less accurate than 50 m (not sent)", SNAP_LOW: "Uncertain: the road does not start/end close enough to the recorded points",
  DETOUR_TOO_LONG: "Uncertain: the road is much longer than the straight distance", GAP: "GPS gap over 30 minutes",
};
/** Plain words of a progressive road class; never "verified" or "actual". */
const CLASS_TEXT: Record<string, string> = { ROAD_ALIGNED: "Road-aligned (dense GPS) — still an estimate", SUGGESTED: "Suggested road (sparse GPS) — LOW confidence" };
const CONF: Record<string, string> = { HIGH: "High (still an estimate)", ACCEPTABLE: "Acceptable", LOW: "Low — road starts/ends far from the recorded point", REJECTED: "Rejected" };

/** The two recorded points that surround `at` (estimated road vertices and the sampled flag are ignored). */
export function pairAt(points: SegPoint[], at: string) {
  const rec = points.filter((p) => !p.estimated);
  const t = ms(at);
  for (let i = 1; i < rec.length; i++) if (ms(rec[i - 1]!.at) <= t && t <= ms(rec[i]!.at)) return [rec[i - 1]!, rec[i]!] as const;
  return null;
}

export function segmentDetails(o: { at: string; points: SegPoint[]; segments: SegRoad[] | null | undefined; person: string; session: string; days: DayInfo[] }): SegmentDetails | null {
  const pair = pairAt(o.points, o.at);
  if (!pair) return null;
  const [a, b] = pair;
  const seg = o.segments?.find((s) => ms(s.fromAt) === ms(a.at) && ms(s.toAt) === ms(b.at)) ?? null;
  const key = dayKeyIST(b.at); // a segment belongs to the day of its END point
  const day = o.days.find((d) => d.key === key);
  const straightM = Math.round(seg?.straightM ?? haversineM(a, b));
  const type: SegmentDetails["type"] = seg?.kind === "ROAD" ? "Estimated Road Route" : seg?.kind === "STATIONARY" ? "Idle Location" : "Sampled GPS";
  const snap = seg && seg.snapStartM != null && seg.snapEndM != null ? `start ${seg.snapStartM} m · end ${seg.snapEndM} m (tolerance ${seg.snapToleranceM ?? "?"} m)` : null;
  return {
    person: o.person, session: o.session, dayLabel: day?.label ?? key, dayColor: day?.color ?? "#6B7280", date: key,
    from: a.at, to: b.at, durationMs: ms(b.at) - ms(a.at), type,
    mode: seg?.kind === "ROAD" && seg.mode ? (MODE_LABEL[seg.mode] ?? seg.mode) : "Not applicable",
    basis: seg?.kind === "ROAD" && seg.basis ? (BASIS_LABEL[seg.basis] ?? seg.basis) : "Not applicable",
    startAccuracyM: a.accuracy != null ? Math.round(a.accuracy) : null, endAccuracyM: b.accuracy != null ? Math.round(b.accuracy) : null,
    roadM: seg?.kind === "ROAD" ? seg.roadM : null, straightM,
    availability: seg?.kind === "ROAD" ? (seg.routeClass && CLASS_TEXT[seg.routeClass] ? CLASS_TEXT[seg.routeClass]! : "Road route available") : seg?.routeClass === "NOT_LOADED" ? `Not loaded: ${REASON_LABEL[seg.reason ?? ""] ?? REASON_LABEL.UNKNOWN!}` : seg?.kind === "STATIONARY" ? "Not needed: GPS drift inside the idle radius" : seg ? (seg.reason === "SERVICE_FAILED" && seg.attempted === false ? "Not attempted: stopped after a road service failure" : REASON_LABEL[seg.reason ?? ""] ?? REASON_LABEL.UNKNOWN!) : "Shown as sampled GPS (no road route loaded for this segment)",
    confidence: seg?.kind === "ROAD" && seg.confidence ? (CONF[seg.confidence] ?? seg.confidence) : null, snap,
  };
}
