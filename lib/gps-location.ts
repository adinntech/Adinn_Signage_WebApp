/**
 * GPS location DISPLAY rules of the tracking map (Phase A, presentation only). Nothing here changes a stored point, the server's route
 * filter, distances or any business figure. Every value comes from the server response; nothing is invented.
 *
 * Three different things, never mixed:
 *  - latest RAW observation: the session's newest stored reading (`lastLocation`, from the server's tracking.lastFix, not filtered);
 *  - latest VALIDATED location: the newest point the server's route rules accepted (`points`: accuracy <= 200 m, no impossible jump,
 *    no repeat) AND whose reported accuracy is within the accepted range (<= 50 m);
 *  - last known validated location: the same validated point when a newer raw reading is not trustworthy. It is labelled with its own
 *    capture time and age; it is never called the device's current position.
 */

/** Approved accuracy classes (business decision): 0-50 m inclusive, above 50 up to 200 m inclusive, above 200 m. */
export const GPS_VALID_MAX_M = 50;
export const GPS_ROUTE_MAX_M = 200;
export type AccuracyClass = "VALID" | "LOW_ACCURACY" | "UNTRUSTED_FOR_ROUTE" | "UNKNOWN";

/** UNKNOWN = accuracy missing, not a number or negative: no class and no accuracy circle is shown for it. */
export function classifyAccuracy(accuracy: number | null | undefined): AccuracyClass {
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0) return "UNKNOWN";
  if (accuracy <= GPS_VALID_MAX_M) return "VALID";
  if (accuracy <= GPS_ROUTE_MAX_M) return "LOW_ACCURACY";
  return "UNTRUSTED_FOR_ROUTE";
}
export const ACCURACY_TEXT: Record<AccuracyClass, string> = {
  VALID: "Accuracy within accepted range",
  LOW_ACCURACY: "Low GPS accuracy",
  UNTRUSTED_FOR_ROUTE: "Untrusted for route",
  UNKNOWN: "Accuracy unavailable",
};
/** "±12 m" or "Accuracy unavailable" (never a made-up number). */
export const accuracyLabel = (accuracy: number | null | undefined) => (classifyAccuracy(accuracy) === "UNKNOWN" ? "Accuracy unavailable" : `±${Math.round(accuracy!)} m`);

/**
 * Interval the phones capture at in production today. NOT sent by the tracking API: it is the phone default (TrackingService 10 min) and
 * the server's own `nextCaptureAt` rule. Callers pass another value when a response ever provides one; 30 s is NOT assumed.
 */
export const PRODUCTION_CAPTURE_INTERVAL_MS = 10 * 60_000;
/** A capture time more than this ahead of the server clock = the phone clock is wrong; the point is never called fresh. */
export const CLOCK_AHEAD_TOLERANCE_MS = 2 * 60_000;

export type Freshness = "FRESH" | "DELAYED" | "STALE" | "CLOCK_AHEAD" | "UNKNOWN_TIME";
export const FRESHNESS_TEXT: Record<Freshness, string> = {
  FRESH: "Fresh",
  DELAYED: "Delayed",
  STALE: "Stale",
  CLOCK_AHEAD: "Device clock ahead",
  UNKNOWN_TIME: "Capture time unavailable",
};

const ms = (iso: string | null | undefined) => {
  if (typeof iso !== "string" || !iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/**
 * Age of a reading by its CAPTURE time against the server's time (`refIso` = the response's generatedAt).
 * Fresh <= interval + 2 min; Delayed <= 2 x interval; Stale beyond. A capture time more than 2 min ahead of the server = clock warning.
 */
export function gpsFreshness(capturedAt: string | null | undefined, refIso: string | null | undefined, intervalMs: number = PRODUCTION_CAPTURE_INTERVAL_MS): { status: Freshness; ageMs: number | null } {
  const at = ms(capturedAt), now = ms(refIso);
  if (at === null || now === null || !(intervalMs > 0)) return { status: "UNKNOWN_TIME", ageMs: null };
  const age = now - at;
  if (age < -CLOCK_AHEAD_TOLERANCE_MS) return { status: "CLOCK_AHEAD", ageMs: age };
  const a = Math.max(0, age);
  if (a <= intervalMs + 2 * 60_000) return { status: "FRESH", ageMs: a };
  if (a <= 2 * intervalMs) return { status: "DELAYED", ageMs: a };
  return { status: "STALE", ageMs: a };
}
export function ageText(ageMs: number | null): string {
  if (ageMs === null) return "age unknown";
  if (ageMs < 0) return "in the future";
  if (ageMs < 60_000) return "less than 1 min ago";
  if (ageMs < 3_600_000) return `${Math.round(ageMs / 60_000)} min ago`;
  if (ageMs < 48 * 3_600_000) return `${Math.floor(ageMs / 3_600_000)} h ${Math.round((ageMs % 3_600_000) / 60_000)} min ago`;
  return `${Math.round(ageMs / 86_400_000)} days ago`;
}

export interface Reading { lat: number; lng: number; accuracy: number; at: string | null }
const plottable = (p: { lat: number; lng: number } | null | undefined) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);

/** What a newer raw reading is compared with the validated one. */
export type RawState = "SAME" | "NEWER_LOW" | "NEWER_UNTRUSTED" | "NEWER_UNVERIFIED" | "OLDER_OR_EQUAL" | "NONE";
export interface LocationPick {
  /** Latest raw observation (server lastLocation; falls back to the newest route point when the server sent none). */
  raw: Reading | null;
  /** Latest validated location: newest server-accepted route point with accuracy <= 50 m. Null = none can be established. */
  trusted: Reading | null;
  rawState: RawState;
}

/**
 * Picks the trusted marker of ONE session. `points` = the server's route points (already filtered by its own route rules), sorted here by
 * capture time (never by array order). The raw reading becomes the trusted one only when it IS such a point (same time and position).
 */
export function pickLocation(s: { lastLocation: { lat: number; lng: number; accuracy: number; at: string | null } | null; points: { at: string; lat: number; lng: number; accuracy: number }[] }): LocationPick {
  const pts = s.points.filter((p) => plottable(p) && ms(p.at) !== null).slice().sort((a, b) => ms(a.at)! - ms(b.at)!);
  let trusted: Reading | null = null;
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]!; if (classifyAccuracy(p.accuracy) === "VALID") { trusted = { lat: p.lat, lng: p.lng, accuracy: p.accuracy, at: p.at }; break; } }
  const last = pts[pts.length - 1];
  const raw: Reading | null = plottable(s.lastLocation) ? { ...s.lastLocation! } : last ? { lat: last.lat, lng: last.lng, accuracy: last.accuracy, at: last.at } : null;
  if (!raw) return { raw: null, trusted, rawState: "NONE" };
  const rawAt = ms(raw.at), trustedAt = trusted ? ms(trusted.at) : null;
  if (trusted && rawAt !== null && rawAt === trustedAt && raw.lat === trusted.lat && raw.lng === trusted.lng) return { raw, trusted, rawState: "SAME" };
  if (trusted && rawAt !== null && trustedAt !== null && rawAt <= trustedAt) return { raw, trusted, rawState: "OLDER_OR_EQUAL" };
  // Newer than the validated point (or no validated point / no capture time): never promoted to validated here.
  const cls = classifyAccuracy(raw.accuracy);
  return { raw, trusted, rawState: cls === "LOW_ACCURACY" ? "NEWER_LOW" : cls === "UNTRUSTED_FOR_ROUTE" ? "NEWER_UNTRUSTED" : "NEWER_UNVERIFIED" };
}
export const RAW_STATE_TEXT: Record<RawState, string | null> = {
  SAME: null,
  OLDER_OR_EQUAL: null,
  NONE: null,
  NEWER_LOW: "A newer reading has low GPS accuracy; the marker stays at the last validated location.",
  NEWER_UNTRUSTED: "A newer reading is untrusted for route (accuracy above 200 m); the marker stays at the last validated location.",
  NEWER_UNVERIFIED: "A newer reading was not accepted by the route rules (for example an impossible jump) or could not be verified; the marker stays at the last validated location.",
};

/**
 * One current-location marker per PERSON: among that person's active sessions in scope, the one whose shown reading (trusted, else raw) is
 * newest. Sessions of different people are never combined. Ties keep the first session.
 */
export function newestPerPerson<T extends { personKey: string; pick: LocationPick }>(rows: T[]): T[] {
  const best = new Map<string, T>();
  const atOf = (r: T) => ms((r.pick.trusted ?? r.pick.raw)?.at ?? null) ?? -Infinity;
  for (const r of rows) { const cur = best.get(r.personKey); if (!cur || atOf(r) > atOf(cur)) best.set(r.personKey, r); }
  return rows.filter((r) => best.get(r.personKey) === r);
}

/** A manual (Current Location) reading counts as recent for this long; older ones are history, never shown as a current location. */
export const MANUAL_RECENT_MS = 30 * 60_000;
export const manualIsRecent = (at: string | null | undefined, refIso: string | null | undefined) => {
  const t = ms(at), now = ms(refIso);
  return t !== null && now !== null && now - t <= MANUAL_RECENT_MS && t - now <= CLOCK_AHEAD_TOLERANCE_MS;
};

/**
 * The ACTUAL recorded fix behind a drawn marker point. The cleaned path draws stationary jitter at the episode centre (an average); a marker
 * must stand on the real reading of that time, found among the server's route points. Unknown time = the drawn point is returned unchanged.
 */
export function actualFix<P extends { lat: number; lng: number; at?: string }>(drawn: P | null, raw: { at: string; lat: number; lng: number }[]): P | null {
  if (!drawn || !drawn.at) return drawn;
  const t = ms(drawn.at);
  const hit = t === null ? null : raw.find((p) => ms(p.at) === t);
  return hit ? { ...drawn, lat: hit.lat, lng: hit.lng } : drawn;
}

/**
 * The two map circles look different on purpose. GPS accuracy = filled, solid-edged circle in the reading's own colour, radius = the
 * reported accuracy. Stationary place = almost unfilled, thin grey ring, radius = the place-DETECTION radius (not a GPS accuracy).
 */
export const ACCURACY_CIRCLE_STYLE = { strokeOpacity: 0.95, strokeWeight: 2, fillOpacity: 0.16 } as const;
export const STATIONARY_CIRCLE_STYLE = { color: "#64748B", strokeOpacity: 0.55, strokeWeight: 1, fillOpacity: 0.03 } as const;
/** Unverified / low-accuracy readings: amber, never the green / blue of a trusted location. */
export const UNVERIFIED_COLOR = "#D97706";

/** Map circle of a reading's REPORTED horizontal accuracy (metres). Null = nothing to draw (accuracy unknown): never a made-up radius. */
export const accuracyCircleRadius = (accuracy: number | null | undefined) => (classifyAccuracy(accuracy) === "UNKNOWN" || accuracy === 0 ? null : accuracy!);
