/**
 * Phase 3d tracking dashboard rules (pure; unit-tested in tests/unit). Every figure comes from the server answer of the sessions on screen;
 * nothing is invented: a value the server does not send is null ("Not available"), never 0.
 */
import type { OverallSession, TrackingHealth } from "@/lib/api/recceSessions";
import type { TrackingState } from "@/lib/tracking-state";
import type { LocationPick } from "@/lib/gps-location";
import { haversineM } from "@/lib/tracking-playback";
import { jobsWaiting, type RouteJobs } from "@/lib/route-state";

export type CaptureFilter = "ALL" | "INTERVAL" | "MOTION" | "UNKNOWN";
export type GpsFilter = "ALL" | TrackingHealth;
export type JobFilter = "ALL" | "WAITING" | "FAILED" | "PREPARED" | "NONE";
export interface TrackingFilters { capture: CaptureFilter; gps: GpsFilter; job: JobFilter }
export const NO_TRACKING_FILTERS: TrackingFilters = { capture: "ALL", gps: "ALL", job: "ALL" };
export type JobCounts = Pick<RouteJobs, "pending" | "processing" | "ready" | "retryPending" | "failed" | "finalized">;

/** Job counts of one session: the fresher per-session REST state wins over the counts inside the overall answer. Null = not available. */
export function jobsOf(s: OverallSession, fresher?: JobCounts | null): JobCounts | null {
  return fresher ?? s.routeJobs ?? null;
}
/**
 * Capture mode of a session (Phase 3e): what the phone itself reported wins (MOTION points carry it); otherwise the mode stored with the
 * tracking grant that fed the session (an INTERVAL phone reports nothing). Null = older client or a grant without stored mode.
 */
export function captureModeOf(s: Pick<OverallSession, "tracking">): { mode: "INTERVAL" | "MOTION" | null; source: "DEVICE" | "GRANT" | null } {
  const dev = s.tracking.captureMode;
  if (dev === "INTERVAL" || dev === "MOTION") return { mode: dev, source: "DEVICE" };
  const g = s.tracking.grantCaptureMode;
  if (g === "INTERVAL" || g === "MOTION") return { mode: g, source: "GRANT" };
  return { mode: null, source: null };
}
/** Screen wording per mode (Phase 3e). */
export const CAPTURE_LABEL = {
  MOTION: "Movement-based capture · Monitoring target 30 sec · Movement threshold 50m (config v1)",
  INTERVAL: "Interval capture · Existing 10-minute capture workflow",
  ON_DEMAND: "Manual GPS capture",
  LEGACY: "Capture mode not reported by older client or unavailable grant metadata",
} as const;
/**
 * Phase 6: the capture wording follows the config version stamped on the session at Start (v1 50 m, v2 25 m / 20 s stationary,
 * v3 10 s GPS / 30 s movement window / 25 m). Older servers send no version: the v1 wording is kept.
 */
export function captureLabelFor(mode: "INTERVAL" | "MOTION" | null, configVersion: number | undefined): string {
  if (mode === "INTERVAL") return CAPTURE_LABEL.INTERVAL;
  if (mode !== "MOTION") return CAPTURE_LABEL.LEGACY;
  if (configVersion === 4) return "Movement-based capture (config v4) · GPS every 10 sec, moving and stationary · Movement threshold 25m · Stationary 25m / 2 min";
  if (configVersion === 3) return "Movement-based capture (config v3) · GPS every 10 sec · Movement judged every 30 sec · Movement threshold 25m · Stationary 25m / 2 min";
  if (configVersion === 2) return "Movement-based capture (config v2) · Monitoring target 30 sec · Movement threshold 25m · Stationary 25m / 2 min";
  return CAPTURE_LABEL.MOTION;
}
const captureOf = (s: OverallSession): CaptureFilter => captureModeOf(s).mode ?? "UNKNOWN";
function jobClass(j: JobCounts | null): Exclude<JobFilter, "ALL"> {
  if (!j) return "NONE";
  if (j.failed) return "FAILED";
  if (jobsWaiting(j as RouteJobs)) return "WAITING";
  return j.ready + j.finalized ? "PREPARED" : "NONE";
}
/**
 * One filter for map, person list, summary and details (the caller filters the session list once and passes the result everywhere).
 * Capture mode: the mode the session last reported (older sessions = UNKNOWN). GPS status: server health. Route job: FAILED beats WAITING
 * beats PREPARED; NONE = no job (or route jobs off).
 */
export function applyTrackingFilters(list: OverallSession[], f: TrackingFilters, fresher: (id: string) => JobCounts | null = () => null) {
  return list.filter((s) => (f.capture === "ALL" || captureOf(s) === f.capture) && (f.gps === "ALL" || s.tracking.health === f.gps) && (f.job === "ALL" || jobClass(jobsOf(s, fresher(s.id))) === f.job));
}

export interface DashboardSummary {
  activePersons: number; vendorPersons: number; inHousePersons: number; acceptedPoints: number;
  /** Records still waiting on the phones, as the phones last reported them (Phase 4 stream / heartbeat). Null = no phone reported it. */
  pendingUploads: number | null;
  /** Active sessions per server tracking state (Phase 3). Null = older server (no state sent). */
  stateCounts: Partial<Record<TrackingState, number>> | null;
  /** Null = route jobs off / older server (not 0). */
  pendingBatches: number | null; failedBatches: number | null;
  lastServerUpdate: string | null;
}
const personKey = (s: OverallSession) => `${s.person.type}:${s.person.id}`;
export function dashboardSummary(list: OverallSession[], refIso: string | null, fresher: (id: string) => JobCounts | null = () => null): DashboardSummary {
  const active = new Set(list.filter((s) => s.status === "ACTIVE").map(personKey));
  const people = new Map(list.map((s) => [personKey(s), s.person.type]));
  const jobs = list.map((s) => jobsOf(s, fresher(s.id))).filter((j): j is JobCounts => !!j);
  const anyJobs = jobs.length > 0;
  return {
    activePersons: active.size,
    vendorPersons: [...people.values()].filter((t) => t === "VENDOR").length,
    inHousePersons: [...people.values()].filter((t) => t === "IN_HOUSE").length,
    acceptedPoints: list.reduce((n, s) => n + s.acceptedPoints, 0),
    pendingUploads: pendingOf(list),
    stateCounts: stateCountsOf(list),
    pendingBatches: anyJobs ? jobs.reduce((n, j) => n + jobsWaiting(j as RouteJobs), 0) : null,
    failedBatches: anyJobs ? jobs.reduce((n, j) => n + j.failed, 0) : null,
    lastServerUpdate: refIso,
  };
}

function pendingOf(list: OverallSession[]): number | null {
  const reported = list.filter((s) => s.status === "ACTIVE" && typeof s.tracking.pendingReported === "number");
  return reported.length ? reported.reduce((n, s) => n + (s.tracking.pendingReported ?? 0), 0) : null;
}
function stateCountsOf(list: OverallSession[]): Partial<Record<TrackingState, number>> | null {
  const act = list.filter((s) => s.status === "ACTIVE" && s.tracking.state);
  if (!act.length) return null;
  const out: Partial<Record<TrackingState, number>> = {};
  for (const s of act) out[s.tracking.state!] = (out[s.tracking.state!] ?? 0) + 1;
  return out;
}

/**
 * Distance from the last validated (accepted) location to a NEWER raw reading that was not accepted. 0 when the newest reading is the
 * accepted one; null when either is missing or the raw reading is not newer (never a guess).
 */
export function distanceFromLastAccepted(pick: LocationPick): number | null {
  const t = pick.trusted, r = pick.raw;
  if (!t || !r) return null;
  if (pick.rawState === "SAME") return 0;
  if (!t.at || !r.at || Date.parse(r.at) <= Date.parse(t.at)) return null;
  return Math.round(haversineM(t, r));
}
/** Observed stationary time of an ACTIVE session whose LAST recorded interval is stationary (first to last sample there); else null. */
export function stationaryNow(s: OverallSession): number | null {
  if (s.status !== "ACTIVE") return null;
  const last = s.analysis?.intervals.at(-1);
  return last && last.kind === "STATIONARY" ? last.durationMs : null;
}
export const CAPTURE_TEXT: Record<CaptureFilter, string> = { ALL: "All", INTERVAL: "Interval (about every 10 min)", MOTION: "Motion (30 s moving, heartbeat 5 min)", UNKNOWN: "Not reported" };

/**
 * Tracking Health Monitor, server side (Phase 3e). Only what the SERVER can prove from stored facts; the phone keeps its own view
 * (upload queue, departure validation), which the server never receives. Monitoring, GPS acceptance and server sync stay separate:
 * a heartbeat is not a location, and SERVER_SYNCED only means the server stored something from this phone recently.
 */
export type ServerHealth = "LOCATION_PERMISSION_REQUIRED" | "LOCATION_UNAVAILABLE" | "MONITORING_STALLED" | "MONITORING_INTERRUPTED" | "STATIONARY" | "SERVER_SYNCED" | "MONITORING_ACTIVE" | "ENDED";
const ms = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
export function serverHealthOf(s: OverallSession): ServerHealth {
  if (s.status !== "ACTIVE" || s.endedAt) return "ENDED";
  const t = s.tracking;
  const lastFix = ms(t.lastFixAt);
  const failAt = ms(t.failure?.at);
  // A reported device problem counts only while no newer point arrived after it.
  const failing = !!t.failure && (Number.isNaN(lastFix) || failAt >= lastFix);
  if (failing && t.failure!.reason === "PERMISSION_DENIED") return "LOCATION_PERMISSION_REQUIRED";
  if (failing && ["GPS_DISABLED", "LOCATION_DISABLED", "LOCATION_UNAVAILABLE"].includes(t.failure!.reason)) return "LOCATION_UNAVAILABLE";
  // GPS recovery rule: the service still sends heartbeats but GPS gave nothing usable (server decided; never hidden by a heartbeat).
  if (t.monitoringStalled) return "MONITORING_STALLED";
  if (t.health === "INTERRUPTED") return "MONITORING_INTERRUPTED";
  const hb = ms(t.lastHeartbeatAt);
  if (t.motionState === "STATIONARY" && !Number.isNaN(hb) && (Number.isNaN(lastFix) || hb >= lastFix)) return "STATIONARY";
  if (t.lastSyncAt) return "SERVER_SYNCED";
  return "MONITORING_ACTIVE";
}
export const SERVER_HEALTH_TEXT: Record<ServerHealth, string> = {
  LOCATION_PERMISSION_REQUIRED: "Location permission required on the phone",
  LOCATION_UNAVAILABLE: "Location unavailable on the phone (GPS off or no fix)",
  MONITORING_STALLED: "Monitoring stalled (tracking service running, but no usable GPS reading)",
  MONITORING_INTERRUPTED: "Monitoring interrupted (no recent point or GPS reading)",
  STATIONARY: "Stationary (heartbeat only; no new GPS point is expected)",
  SERVER_SYNCED: "Server synced (points stored; phone upload queue not reported)",
  MONITORING_ACTIVE: "Monitoring active (nothing stored by the server yet)",
  ENDED: "Session ended",
};

/**
 * First sentence of the Route & Travel rule text, by capture mode (Phase 3e). INTERVAL / not reported keep the original wording.
 * Sessions of different modes in one selection are named both ways (never a single, wrong claim).
 */
export function timelineSourceText(sessions: { captureMode?: "INTERVAL" | "MOTION" | null }[]): string {
  const modes = new Set(sessions.map((s) => s.captureMode ?? "INTERVAL"));
  const motion = "Accepted GPS points are recorded after validated movement. Stationary heartbeat is not a GPS point. A place";
  const interval = "Derived from the accepted 10-minute GPS samples: a place";
  if (modes.size === 1 && modes.has("MOTION")) return motion;
  if (modes.size === 1) return interval;
  return `Mixed capture modes: interval sessions use about 10-minute samples; movement-based sessions record a point after validated movement (a stationary heartbeat is not a GPS point). A place`;
}
/** Manual Current Location captures are listed apart and never counted in travel or stationary time. */
export function manualNote(sessions: { manualPoints?: number }[]): string {
  const n = sessions.reduce((t, s) => t + (s.manualPoints ?? 0), 0);
  return n ? ` Manual GPS capture (Current Location): ${n} reading(s), shown separately on the map and not counted here.` : "";
}
