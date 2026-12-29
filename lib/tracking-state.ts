/**
 * Phase 3 tracking state (server-decided, kept apart from the work-session lifecycle). Pure helpers: the web never recomputes the
 * state, it only words what the server sent. Older servers send no `state`: callers then fall back to the earlier health pill.
 */
export type TrackingState = "ACTIVE" | "ACTIVE_MOVING" | "STATIONARY_ACTIVE" | "GPS_WEAK" | "LOCATION_BLOCKED" | "INTERRUPTED" | "RECOVERY_REQUIRED";
export type SyncState = "PENDING_SYNC" | "SYNCED" | "UNKNOWN";

export type TrackingStateInfo = {
  state?: TrackingState | null;
  stateReason?: string | null;
  /** Newest GPS evidence the server accepts (usable reading or point); heartbeats of older phones count, see server rule. */
  lastGpsEvidenceAt?: string | null;
  lastReadingAt?: string | null;
  lastReadingAccuracyM?: number | null;
  lastGpsAccuracyM?: number | null;
  sync?: { state: SyncState; pending: number | null; missing: number; reportedAt: string | null } | SyncState | null;
  pendingReported?: number | null;
  recovery?: { required: boolean; reason: string | null; at: string | null } | null;
  lastHeartbeatAt?: string | null;
};

export const STATE_TEXT: Record<TrackingState, { label: string; color: string; bg: string; hint: string }> = {
  ACTIVE: { label: "Tracking", color: "#047857", bg: "#ECFDF5", hint: "GPS readings are arriving." },
  ACTIVE_MOVING: { label: "Moving", color: "#047857", bg: "#ECFDF5", hint: "GPS readings are arriving; the phone reports movement." },
  STATIONARY_ACTIVE: { label: "Stationary", color: "#1D4ED8", bg: "#EFF6FF", hint: "The person stays in one place; the phone keeps reading GPS." },
  GPS_WEAK: { label: "GPS weak", color: "#B45309", bg: "#FFFBEB", hint: "The tracking service is alive, but no usable GPS reading arrived recently." },
  LOCATION_BLOCKED: { label: "Location blocked", color: "#B91C1C", bg: "#FEF2F2", hint: "Location permission or GPS is turned off on the phone." },
  INTERRUPTED: { label: "Interrupted", color: "#C2410C", bg: "#FFF7ED", hint: "Nothing (no GPS, no status) arrived from the phone within the alert window." },
  RECOVERY_REQUIRED: { label: "Recovery required", color: "#B91C1C", bg: "#FEF2F2", hint: "The phone stopped tracking (force stop / restart); the person must resume it in the app." },
};

const REASON_TEXT: Record<string, string> = {
  STARTING: "waiting for the first reading",
  LOW_ACCURACY: "readings too inaccurate",
  NO_USABLE_FIX: "no reading at all",
  STATIONARY_LOW_ACCURACY: "stationary, readings above the accuracy limit",
  PERMISSION_DENIED: "location permission denied",
  GPS_DISABLED: "GPS turned off",
};

export function stateView(info: TrackingStateInfo | null | undefined): { label: string; color: string; bg: string; hint: string } | null {
  const s = info?.state;
  if (!s || !(s in STATE_TEXT)) return null;
  const v = STATE_TEXT[s];
  const r = info?.stateReason ? REASON_TEXT[info.stateReason] : undefined;
  return r ? { ...v, hint: `${v.hint} (${r})` } : v;
}

/** Sync wording from the server's numbers only: pending = records still on the phone; missing = holes in the received sequence. */
export function syncView(info: TrackingStateInfo | null | undefined): { label: string; tone: "ok" | "warn" | "unknown" } | null {
  const raw = info?.sync;
  if (!raw) return null;
  const sync = typeof raw === "string" ? { state: raw, pending: info?.pendingReported ?? null, missing: 0, reportedAt: null } : raw;
  if (sync.state === "PENDING_SYNC") {
    const parts = [];
    if ((sync.pending ?? 0) > 0) parts.push(`${sync.pending} waiting on the phone`);
    if (sync.missing > 0) parts.push(`${sync.missing} missing in the received sequence`);
    return { label: `Pending sync${parts.length ? ` · ${parts.join(" · ")}` : ""}`, tone: "warn" };
  }
  if (sync.state === "SYNCED") return { label: "Synced", tone: "ok" };
  return { label: "Sync not reported", tone: "unknown" };
}
