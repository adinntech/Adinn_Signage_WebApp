import type { GapReason, GapStatus, RoadRunView, RouteVerification, VerifyApiConfig } from "@/lib/api/recceSessions";
import { dayKeyIST } from "@/lib/tracking-playback";

/**
 * Route Verification screen helpers (pure). Each geometry stays its own layer and is never merged with another:
 *  - Raw GPS: accepted readings as recorded (straight lines between readings, never across a gap);
 *  - Actual GPS Road-Matched Route — Google Roads API (snapToRoads of the recorded readings, cached <= 30 days);
 *  - Estimated Road Route — Google Routes API (a suggested DRIVE route through start, shops and end; not where the person travelled).
 */
export type VerifyLayer = "raw" | "roads" | "estimate" | "traffic" | "stationary" | "checkpoints" | "radius" | "gaps" | "start" | "end";
export const LAYER_TEXT: Record<VerifyLayer, string> = {
  raw: "Raw GPS",
  roads: "Actual GPS Road-Matched Route — Google Roads API",
  estimate: "Estimated Road Route — Google Routes API",
  traffic: "Traffic now (not the traffic during the recce)",
  stationary: "Stationary places",
  checkpoints: "Stationary checkpoints",
  radius: "Stationary radius",
  gaps: "Route gaps",
  start: "Start marker",
  end: "End marker",
};
/** Short names for the layer buttons; the full name above is the hover text and the legend wording. */
export const LAYER_SHORT: Record<VerifyLayer, string> = {
  raw: "Raw GPS", roads: "Actual Road Route", estimate: "Estimated Route", traffic: "Traffic", stationary: "Stationary", checkpoints: "Checkpoints", radius: "Radius", gaps: "Gaps", start: "Start", end: "End",
};
export const LAYER_COLOR: Record<"raw" | "roads" | "estimate" | "gap", string> = { raw: "#2563EB", roads: "#F97316", estimate: "#9333EA", gap: "#DC2626" };
/** A piece whose road is uncertain: grey dashed, the same look as an uncertain pair elsewhere on the tracking map. */
export const UNCERTAIN_COLOR = "#6B7280";
/** With a road match the matched route leads and raw GPS is one click away; without one raw GPS is what there is to show. */
export const defaultLayers = (hasMatch: boolean): Record<VerifyLayer, boolean> => ({ raw: !hasMatch, roads: true, estimate: false, traffic: false, stationary: true, checkpoints: true, radius: true, gaps: true, start: true, end: true });

export const LEG_REASON_TEXT: Record<string, string> = {
  POOR_ACCURACY: "GPS accuracy worse than 50 m",
  OFFSET_ABOVE_ACCURACY: "Road is further from the reading than its accuracy allows",
  OFFSET_BORDERLINE: "Road is at the edge of the GPS accuracy, or readings run beside it (possible parallel / service road)",
  DIRECTION_MISMATCH: "Phone was heading another way than this road",
  DETOUR_TOO_LONG: "Road is much longer than the distance between the readings",
  IMPLAUSIBLE_SPEED: "Would need an impossible speed",
  ROAD_FLIP: "Readings briefly jumped to a neighbouring road (parallel road, service road or flyover)",
  UNMATCHED_READING: "Google found no road for a reading here",
  BATCH_CONFLICT: "Two requests placed the same reading on different roads",
  SPARSE_READINGS: "Readings more than 300 m apart",
};
export const reasonText = (reasons: string[]) => reasons.map((r) => LEG_REASON_TEXT[r] ?? r).join(" · ");

/** True when there is matched geometry that may be drawn as the actual road route. */
export const hasRoadMatch = (v: Pick<RouteVerification, "roadMatch"> | null | undefined) =>
  !!v?.roadMatch?.segments.some((s) => (s.runs?.length ? s.runs.some((r) => r.confidence !== "LOW" && r.path.length > 1) : false));

/** Uncertain pieces for the Operations list, in travel order. */
export const uncertainRuns = (v: Pick<RouteVerification, "roadMatch">): RoadRunView[] => (v.roadMatch?.segments ?? []).flatMap((s) => (s.runs ?? []).filter((r) => r.confidence === "LOW"));

export interface VerifyLine { id: string; kind: "roads" | "uncertain" | "estimate" | "gap"; color: string; label: string; dashed: boolean; arrows: boolean; path: { lat: number; lng: number }[] }
/**
 * Lines of the verification layers (pure). Matched road = solid orange; uncertain pieces = grey dashed between the raw readings; estimate and
 * gaps = dashed. Separate request segments are never joined. `day` (IST) keeps only what started on that day.
 */
export function verificationLines(v: Pick<RouteVerification, "roadMatch" | "estimate" | "gaps">, layers: Pick<Record<VerifyLayer, boolean>, "roads" | "estimate" | "gaps">, day: string | null = null): VerifyLine[] {
  const out: VerifyLine[] = [];
  const onDay = (at: string | null | undefined) => !day || (!!at && dayKeyIST(at) === day);
  const pts = (path: [number, number][]) => path.map(([lat, lng]) => ({ lat, lng }));
  if (layers.roads && v.roadMatch) {
    const segs = v.roadMatch.segments;
    segs.forEach((s, i) => {
      if (s.runs?.length) s.runs.forEach((r, k) => {
        if (r.path.length < 2 || !onDay(r.from)) return;
        const low = r.confidence === "LOW";
        out.push({ id: `verify-roads-${i}-${k}`, kind: low ? "uncertain" : "roads", color: low ? UNCERTAIN_COLOR : LAYER_COLOR.roads, label: low ? `Uncertain road (raw GPS shown): ${reasonText(r.reasons)}` : LAYER_TEXT.roads, dashed: low, arrows: !low, path: pts(r.path) });
      });
      // An older result has no grades: never drawn as a confirmed road.
      else if (s.path.length > 1 && !day) out.push({ id: `verify-roads-${i}`, kind: "uncertain", color: UNCERTAIN_COLOR, label: "Older road match without quality check", dashed: true, arrows: false, path: pts(s.path) });
      // Readings over 1 km apart are not matched. A time gap is drawn by the gaps layer instead.
      const n = segs[i + 1];
      if (n && s.toPoint && n.fromPoint && onDay(s.toPoint.at) && !v.gaps.some((g) => Date.parse(g.from) <= Date.parse(s.toPoint!.at) && Date.parse(g.to) >= Date.parse(n.fromPoint!.at)))
        out.push({ id: `verify-hole-${i}`, kind: "uncertain", color: UNCERTAIN_COLOR, label: "Not matched: readings too far apart", dashed: true, arrows: false, path: [s.toPoint, n.fromPoint].map((p) => ({ lat: p.lat, lng: p.lng })) });
    });
  }
  if (layers.estimate && v.estimate && v.estimate.path.length > 1) out.push({ id: "verify-estimate", kind: "estimate", color: LAYER_COLOR.estimate, label: LAYER_TEXT.estimate, dashed: true, arrows: false, path: pts(v.estimate.path) });
  if (layers.gaps) for (const g of v.gaps) {
    if (g.reason === "STATIONARY" || !g.fromPoint || !g.toPoint || !onDay(g.from)) continue;
    out.push({ id: `verify-gap-${g.id}`, kind: "gap", color: LAYER_COLOR.gap, label: `Route gap (${GAP_STATUS_TEXT[g.status]}) — not travelled distance`, dashed: true, arrows: false, path: [g.fromPoint, g.toPoint].map((p) => ({ lat: p.lat, lng: p.lng })) });
  }
  return out;
}

/** Quality figures of the comparison panel. */
export function matchQualityRows(v: RouteVerification): { label: string; value: string }[] {
  const m = v.roadMatch;
  const na = "Not requested";
  return [
    { label: "Matching coverage", value: m?.coverage != null ? `${Math.round(m.coverage * 100)}% of readings` : na },
    { label: "Unmatched points", value: m ? String(m.unmatchedPoints ?? Math.max(0, m.inputPoints - m.matchedPoints)) : na },
    { label: "Low-confidence segments", value: m ? (m.graded ? `${m.lowConfidenceSegments ?? 0} (${km(m.lowConfidenceM ?? 0)})` : "Not graded") : na },
    { label: "GPS gaps", value: String(v.counts.gaps) },
  ];
}

export const GAP_REASON_TEXT: Record<GapReason, string> = {
  STATIONARY: "Stationary (phone reported a stop)",
  GPS_UNAVAILABLE: "GPS unavailable (heartbeats received, no usable reading)",
  NO_EVIDENCE: "No evidence (no reading and no heartbeat)",
  BEFORE_FIRST_READING: "Before the first reading",
  AFTER_LAST_READING: "After the last reading",
};
export const GAP_STATUS_TEXT: Record<GapStatus, string> = { UNREVIEWED: "Not reviewed", VERIFIED_TRAVEL: "Verified travel", NOT_TRAVEL: "Not travel", UNRESOLVED: "Unresolved" };

export function km(m: number | null | undefined): string {
  return m == null || !Number.isFinite(m) ? "Not available" : `${(m / 1000).toFixed(2)} km`;
}

/** Distances shown side by side, never added together (except Ops-approved, which the server already defines as raw GPS + approved gaps). */
export function distanceRows(v: Pick<RouteVerification, "distances">) {
  const d = v.distances;
  return [
    { key: "raw", label: "Raw GPS distance", value: km(d.rawGpsM), hint: "Legs inside covered stretches only; gaps not counted." },
    { key: "roads", label: "Road-matched distance (Google Roads)", value: d.roadMatchedM == null ? "Not requested" : km(d.roadMatchedM), hint: "Accepted pieces only; uncertain pieces and gaps not counted." },
    { key: "estimate", label: "Estimated route distance (Google Routes)", value: d.estimatedM == null ? "Not requested" : km(d.estimatedM), hint: "A suggested route; not travelled distance." },
    { key: "gap", label: "Unverified gap distance", value: km(d.unverifiedGapM), hint: "Straight line across unreviewed / unresolved gaps; informational only." },
    { key: "approved", label: "Ops-approved distance", value: km(d.opsApprovedM), hint: `Raw GPS + approved gap distances (${km(d.approvedGapM)}).` },
    { key: "stationary", label: "Stationary time", value: durationText(d.stationaryMs), hint: "Heartbeats and stay updates are never counted as distance." },
  ];
}

export function durationText(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "Not available";
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** Wording of one Google API's server configuration (names only; a key value is never sent to the browser). */
export function apiStatusText(c: VerifyApiConfig): { label: string; tone: "ok" | "warn" | "off"; setup: string | null } {
  if (c.status === "READY") return { label: "Ready (server key configured)", tone: "ok", setup: null };
  if (c.status === "MOCK") return { label: "Mock provider (test data, not Google)", tone: "warn", setup: null };
  if (c.status === "CONFIGURATION_REQUIRED") return { label: "Configuration required", tone: "warn", setup: c.setup };
  return { label: "Disabled on this server", tone: "off", setup: null };
}

export type GapReviewInput = { status: Exclude<GapStatus, "UNREVIEWED"> | ""; distanceKm: string; note: string };
/** Same rules as the server body (status, distance only for verified travel, note >= 5): returns the problem or null. */
export function gapReviewProblem(i: GapReviewInput): string | null {
  if (!i.status) return "Choose a decision.";
  if (i.note.trim().length < 5) return "Enter a note of at least 5 characters.";
  if (i.status === "VERIFIED_TRAVEL") {
    if (!i.distanceKm.trim()) return "Enter the distance you accept for this gap.";
    const n = Number(i.distanceKm);
    if (!Number.isFinite(n) || n < 0 || n > 500) return "Enter a distance between 0 and 500 km.";
  }
  return null;
}
export function gapReviewBody(i: GapReviewInput) {
  return i.status === "VERIFIED_TRAVEL"
    ? { status: i.status, distanceM: Math.round(Number(i.distanceKm) * 1000), note: i.note.trim() }
    : { status: i.status as Exclude<GapStatus, "UNREVIEWED">, note: i.note.trim() };
}

/** A review is needed only for travel gaps (not stops) that nobody decided yet or left unresolved. */
export const gapNeedsReview = (g: { reason: GapReason; status: GapStatus }) => g.reason !== "STATIONARY" && (g.status === "UNREVIEWED" || g.status === "UNRESOLVED");

/** Raw readings split at every route gap (a gap is never drawn as a line of the raw route; works on thinned points too). */
export function rawRuns<P extends { at: string }>(points: P[], gaps: { from: string; to: string }[]): P[][] {
  const spans = gaps.map((g) => [Date.parse(g.from), Date.parse(g.to)] as const);
  const runs: P[][] = [];
  let cur: P[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (cur.length) {
      const a = Date.parse(cur[cur.length - 1]!.at), b = Date.parse(p.at);
      if (spans.some(([f, t]) => a <= f && b >= t)) { runs.push(cur); cur = []; }
    }
    cur.push(p);
  }
  if (cur.length) runs.push(cur);
  return runs;
}

const AUTO_TEXT: Record<string, string> = {
  QUEUED: "Waiting for road matching", PROCESSING: "Processing", COMPLETED: "Completed", PARTIAL: "Partially completed",
  NO_MOVEMENT: "No moving stretch to match", FAILED: "Failed", RETRY_PENDING: "Failed, will retry", BUDGET_DEFERRED: "Daily request limit reached, will retry tomorrow", DISABLED: "Switched off on the server",
};
/** Automatic Roads match after End, in words (null = never queued: older session or the feature is off). */
export function autoMatchText(a: { state: string; lastRunAt?: string | null; attempts?: number; expired?: boolean } | null | undefined): string {
  if (!a) return "Not requested";
  if ((a as { expired?: boolean }).expired) return "Matched road geometry expired after 30 days (Google storage limit). Recorded GPS is still available; Recce Operations can request a fresh match (uses today's request budget)";
  const base = AUTO_TEXT[a.state] ?? a.state;
  const at = a.lastRunAt ? ` · ${new Date(a.lastRunAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST` : "";
  return `${base}${a.attempts ? ` · attempt ${a.attempts}` : ""}${at}`;
}

/** Automatic match states that are still moving: the verification view is re-read every 30 s only while in one of these. */
export const ACTIVE_MATCH_STATES = new Set(["QUEUED", "PROCESSING", "RETRY_PENDING"]);
export const MATCH_POLL_MS = 30_000;
export const matchPollInterval = (v: { autoMatch?: { state: string } | null } | undefined): number | false => (v?.autoMatch && ACTIVE_MATCH_STATES.has(v.autoMatch.state) ? MATCH_POLL_MS : false);
/** True when a `tracking:route-match` event is about this project + session (the payload is ids + state + time only). */
export function isMatchEventFor(raw: unknown, projectId: string, sessionId: string): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as { v?: unknown; projectId?: unknown; sessionId?: unknown };
  return r.v === 1 && r.projectId === projectId && r.sessionId === sessionId;
}
