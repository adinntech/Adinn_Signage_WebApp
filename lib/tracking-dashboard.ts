/**
 * Phase 3d tracking dashboard rules (pure; unit-tested in tests/unit). Every figure comes from the server answer of the sessions on screen;
 * nothing is invented: a value the server does not send is null ("Not available"), never 0.
 */
import type { OverallSession, TrackingHealth } from "@/lib/api/recceSessions";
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
const captureOf = (s: OverallSession): CaptureFilter => (s.tracking.captureMode === "INTERVAL" || s.tracking.captureMode === "MOTION" ? s.tracking.captureMode : "UNKNOWN");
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
  /** The phone's unsent queue is not reported to the server: always null here. */
  pendingUploads: null;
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
    pendingUploads: null,
    pendingBatches: anyJobs ? jobs.reduce((n, j) => n + jobsWaiting(j as RouteJobs), 0) : null,
    failedBatches: anyJobs ? jobs.reduce((n, j) => n + j.failed, 0) : null,
    lastServerUpdate: refIso,
  };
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
