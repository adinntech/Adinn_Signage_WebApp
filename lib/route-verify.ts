import type { GapReason, GapStatus, RouteVerification, VerifyApiConfig } from "@/lib/api/recceSessions";

/**
 * Route Verification screen helpers (pure). Each geometry stays its own layer and is never merged with another:
 *  - Raw GPS: accepted readings as recorded (straight lines between readings, never across a gap);
 *  - Actual GPS Road-Matched Route — Google Roads API (snapToRoads of the recorded readings, cached <= 30 days);
 *  - Estimated Road Route — Google Routes API (a suggested DRIVE route through start, shops and end; not where the person travelled).
 */
export type VerifyLayer = "raw" | "roads" | "estimate" | "gaps" | "stationary" | "startEnd";
export const LAYER_TEXT: Record<VerifyLayer, string> = {
  raw: "Raw GPS",
  roads: "Actual GPS Road-Matched Route — Google Roads API",
  estimate: "Estimated Road Route — Google Routes API",
  gaps: "Route gaps",
  stationary: "Stationary places",
  startEnd: "Start / End",
};
export const LAYER_COLOR: Record<"raw" | "roads" | "estimate" | "gap", string> = { raw: "#64748B", roads: "#2563EB", estimate: "#9333EA", gap: "#DC2626" };
export const DEFAULT_LAYERS: Record<VerifyLayer, boolean> = { raw: true, roads: true, estimate: false, gaps: true, stationary: true, startEnd: true };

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
    { key: "roads", label: "Road-matched distance (Google Roads)", value: d.roadMatchedM == null ? "Not requested" : km(d.roadMatchedM), hint: "From the cached snapped readings." },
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
