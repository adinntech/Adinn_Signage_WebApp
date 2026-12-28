"use client";

import { CAPTURE_LABEL, SERVER_HEALTH_TEXT, captureLabelFor, type ServerHealth } from "@/lib/tracking-dashboard";
import { stateView, syncView, type TrackingStateInfo } from "@/lib/tracking-state";
import { ACCURACY_TEXT, accuracyLabel, ageText, classifyAccuracy, FRESHNESS_TEXT, gpsFreshness, RAW_STATE_TEXT, type Freshness, type LocationPick } from "@/lib/gps-location";
import { fmtAt } from "./ui";
import type { LiveMeta } from "@/lib/tracking-live";
import type { TrackingConnection } from "@/lib/tracking-socket";
import type { RouteSummary } from "@/lib/route-state";
import { FAILURE_TEXT, RouteStatusPill } from "./route-generation";

/** One person's current-location status (newest of that person's active sessions in scope). Display only; every value is from the server. */
export interface LocationRow {
  sessionId: string; label: string; personName: string; pick: LocationPick;
  health: string; failure: string | null; lastInterval: "TRAVEL" | "STATIONARY" | "UNKNOWN" | null;
  /** Phase 3 server tracking state (absent on older servers: the health pill is used). */
  trackingState?: TrackingStateInfo | null;
  /** Newest socket readings of this session (null = none received since the last REST answer). */
  live?: LiveMeta | null;
  /** Newest manual (Current Location) capture time; shown apart from the live GPS. */
  manualAt?: string | null;
  /** Phase 2: road-route generation state of this session (null = road routing off on the server). */
  route?: RouteSummary | null;
  /** Server time of the last stored update this screen knows (newest socket reading's receive time, else the last REST refresh). */
  persistedAt?: { at: string; via: "socket" | "refresh" } | null;
  /** Phase 1 ownership: readings of another phone kept as raw history; owner unknown with several phones. */
  ownership?: { review: boolean; otherPoints: number } | null;
  /** Phase 3d person details (server facts; null = not reported). */
  details?: {
    type: "VENDOR" | "IN_HOUSE"; vendorName: string | null; projectLabel: string | null; startedAt: string; endedAt: string | null;
    captureMode: "INTERVAL" | "MOTION" | null; configVersion?: number; lastHeartbeatAt: string | null; acceptedPoints: number;
    /** GPS recovery: last usable GPS reading the phone reported (time only); undefined = older server / phone. */
    lastGpsAt?: string | null;
    /** Phase 3e: where the mode came from (phone report or stored grant) and the server-side tracking health. */
    captureSource?: "DEVICE" | "GRANT" | null; health?: ServerHealth | null;
    jobs: { pending: number; processing: number; ready: number; retryPending: number; failed: number; finalized: number } | null;
    fromAcceptedM: number | null; stationaryMs: number | null;
  } | null;
}
const minutes = (ms: number) => (ms < 60_000 ? "under 1 min" : `${Math.round(ms / 60_000)} min`);
export interface SocketStatus { status: TrackingConnection; error: string | null; lastEventAt: number | null }

const CONN: Record<TrackingConnection, { text: string; tone: string }> = {
  CONNECTED: { text: "Connected", tone: "bg-[#ECFDF5] text-[#047857]" },
  CONNECTING: { text: "Connecting", tone: "bg-[#EFF6FF] text-[#1D4ED8]" },
  RECONNECTING: { text: "Reconnecting", tone: "bg-[#FFFBEB] text-[#B45309]" },
  DISCONNECTED: { text: "Disconnected", tone: "bg-[#F3F4F6] text-[#4B5563]" },
  ERROR: { text: "Error", tone: "bg-[#FEF2F2] text-[#B91C1C]" },
};
const MOTION: Record<string, string> = { INITIALIZING: "Initializing", MOVING: "Moving", STATIONARY_CANDIDATE: "Possibly stationary", STATIONARY: "Stationary", UNKNOWN: "Unknown" };
const CLASS: Record<string, string> = { VALID: "Valid (≤ 50 m)", LOW_ACCURACY: "Low accuracy (≤ 200 m)", UNTRUSTED_FOR_ROUTE: "Untrusted for route (> 200 m)" };
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });

const TONE: Record<Freshness, string> = {
  FRESH: "bg-[#ECFDF5] text-[#047857]", DELAYED: "bg-[#FFFBEB] text-[#B45309]", STALE: "bg-[#FEF2F2] text-[#B91C1C]",
  CLOCK_AHEAD: "bg-[#FEF2F2] text-[#B91C1C]", UNKNOWN_TIME: "bg-[#F3F4F6] text-[#4B5563]",
};
const FAILURE: Record<string, string> = { GPS_DISABLED: "GPS unavailable (location off)", PERMISSION_DENIED: "Permission denied", TIMEOUT: "No GPS fix in the capture window", POOR_ACCURACY: "Poor accuracy reported", SERVICE_INTERRUPTED: "Tracking service interrupted" };
const STATE: Record<string, string> = { TRAVEL: "Travelling (last recorded interval)", STATIONARY: "Stationary (last recorded interval)", UNKNOWN: "Unknown (GPS gap)" };

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[#E5E7EB] bg-white p-2.5">
      <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-[#102449]">{title}</h4>
      <dl className="space-y-1">{children}</dl>
    </section>
  );
}
function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] text-[#6B7280]">{k}</dt>
      <dd className="text-xs font-medium text-[#111827]">{v}</dd>
    </div>
  );
}

/**
 * Accuracy, capture time, age and freshness of the marker shown for each person. The marker is the LAST VALIDATED location (accuracy within
 * the accepted range, accepted by the server's route rules); it is never called the device's present position.
 */
export function LocationStatusPanel({ rows, refIso, socket }: { rows: LocationRow[]; refIso: string | null; socket?: SocketStatus }) {
  return (
    <div className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" role="status" aria-label="Location status">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-[#102449]">Location status</p>
        {socket ? (
          <span className="flex flex-wrap items-center gap-2 text-[11px] text-[#4B5563]">
            <span className={`rounded-full px-2 py-0.5 font-semibold ${CONN[socket.status].tone}`} title="Connection of this page to the live-update channel. It is not the phone's GPS status.">Live updates: {CONN[socket.status].text}</span>
            {socket.status === "ERROR" && socket.error === "NO_ACCESS" ? <span>No access to this project&apos;s live updates</span> : null}
            <span>Last socket event: {socket.lastEventAt ? `${clock(socket.lastEventAt)} IST (this browser)` : "none yet"}</span>
            {socket.status !== "CONNECTED" ? <span>· Updates come from the regular refresh meanwhile</span> : null}
          </span>
        ) : null}
      </div>
      <div className="space-y-2">
        {rows.map((r) => {
          const shown = r.pick.trusted ?? r.pick.raw;
          if (!shown) return null;
          const f = gpsFreshness(shown.at, refIso);
          const validated = !!r.pick.trusted;
          const cls = classifyAccuracy(shown.accuracy);
          const warn = validated ? RAW_STATE_TEXT[r.pick.rawState] : null;
          const raw = r.pick.raw;
          return (
            <div key={r.sessionId} className="rounded-xl bg-[#F9FAFB] p-2.5 text-xs text-[#374151]">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-[#111827]">
                {r.label}
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[f.status]}`}>{FRESHNESS_TEXT[f.status]}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${validated ? "bg-[#EFF6FF] text-[#1D4ED8]" : "bg-[#FFFBEB] text-[#B45309]"}`}>{validated ? "Validated" : "Unverified"}</span>
                {(() => {
                  const v = stateView(r.trackingState);
                  if (v) return <span title={v.hint} className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: v.color, background: v.bg }}>{v.label}</span>;
                  return r.health === "INTERRUPTED" ? <span className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">Tracking interrupted</span> : null;
                })()}
              </p>
              <div className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Group title="Location">
                  <Row k={validated ? "Last validated location" : "Latest reading"} v={validated ? "Yes" : "None validated"} />
                  <Row k="Accuracy" v={`${accuracyLabel(shown.accuracy)}${cls === "UNKNOWN" ? "" : ` · ${ACCURACY_TEXT[cls]}`}`} />
                  <Row k="GPS captured" v={`${shown.at ? `${fmtAt(shown.at)} IST` : "Capture time unavailable"} · ${ageText(f.ageMs)}`} />
                  <Row k="Server received" v={r.live?.receivedAt && r.live.liveAt === shown.at ? `${fmtAt(r.live.receivedAt)} IST` : "Not provided by this view"} />
                  {r.live ? <Row k={`Live reading${r.live.liveAt ? ` (${fmtAt(r.live.liveAt)} IST)` : ""}`} v={`${r.live.motionState ? MOTION[r.live.motionState] ?? r.live.motionState : "Motion not reported"} · ${r.live.accuracyClass ? CLASS[r.live.accuracyClass] ?? r.live.accuracyClass : "Accuracy class not reported"}`} /> : null}
                  <Row k="Manual capture" v={r.manualAt ? `${fmtAt(r.manualAt)} IST (separate from live GPS)` : "None"} />
                </Group>
                <Group title="Tracking">
                  <Row k="Status" v={r.lastInterval ? STATE[r.lastInterval] : "Not available"} />
                  {r.details?.health ? <Row k="Health" v={SERVER_HEALTH_TEXT[r.details.health]} /> : null}
                  {r.trackingState?.state ? <Row k="Last GPS evidence" v={r.trackingState.lastGpsEvidenceAt ? `${fmtAt(r.trackingState.lastGpsEvidenceAt)} IST` : "None yet"} /> : null}
                  {r.details ? <Row k="Last heartbeat" v={r.details.lastHeartbeatAt ? `${fmtAt(r.details.lastHeartbeatAt)} IST (service alive; not a location)` : r.details.captureMode === "INTERVAL" ? "Not used in interval capture" : "None"} /> : null}
                  {r.details && r.details.lastGpsAt !== undefined && r.details.captureMode !== "INTERVAL" ? <Row k="Last usable GPS (phone)" v={r.details.lastGpsAt ? `${fmtAt(r.details.lastGpsAt)} IST` : "None reported"} /> : null}
                  {r.details && r.details.stationaryMs !== null ? <Row k="Stationary for" v={`${minutes(r.details.stationaryMs)} (first to last sample)`} /> : null}
                  {r.failure ? <Row k="Last device problem" v={FAILURE[r.failure] ?? r.failure} /> : null}
                </Group>
                {r.details ? (
                  <Group title="Session">
                    <Row k="Person" v={`${r.details.type === "VENDOR" ? `Vendor${r.details.vendorName ? ` (${r.details.vendorName})` : ""}` : "In-house"}`} />
                    {r.details.projectLabel ? <Row k="Project" v={r.details.projectLabel} /> : null}
                    <Row k="Started" v={`${fmtAt(r.details.startedAt)} IST${r.details.endedAt ? ` · ended ${fmtAt(r.details.endedAt)} IST` : " · running"}`} />
                    <Row k="Capture mode" v={r.details.captureMode ? `${captureLabelFor(r.details.captureMode, r.details.configVersion)}${r.details.captureSource === "GRANT" ? " (from grant)" : ""}` : CAPTURE_LABEL.LEGACY} />
                    {r.ownership ? <Row k="Device ownership" v={r.ownership.review ? "Needs review (several phones, owner unknown)" : r.ownership.otherPoints ? `Owner phone confirmed · ${r.ownership.otherPoints} reading(s) of another phone kept as raw history` : "Owner phone only"} /> : null}
                  </Group>
                ) : null}
                <Group title="Data & sync">
                  {syncView(r.trackingState) ? <Row k="Sync" v={syncView(r.trackingState)!.label} /> : null}
                  <Row k="Last persisted update" v={r.persistedAt ? `${fmtAt(r.persistedAt.at)} IST (${r.persistedAt.via === "socket" ? "live update" : "last refresh"})` : "Not available"} />
                  {r.details ? <Row k="Accepted GPS points" v={r.details.acceptedPoints.toLocaleString("en-IN")} /> : null}
                  {r.details ? <Row k="Pending uploads" v="Not available (phone queue not reported)" /> : null}
                  {r.details ? <Row k="From last accepted point" v={r.details.fromAcceptedM === null ? "Not available" : r.details.fromAcceptedM === 0 ? "0 m (newest reading is the accepted one)" : `${r.details.fromAcceptedM.toLocaleString("en-IN")} m (newer reading not accepted)`} /> : null}
                  {r.details ? <Row k="Route batches" v={r.details.jobs ? `pending ${r.details.jobs.pending + r.details.jobs.processing + r.details.jobs.retryPending} · failed ${r.details.jobs.failed} · ready ${r.details.jobs.ready} · finalized ${r.details.jobs.finalized}` : "Not available"} /> : null}
                  {r.route ? <Row k="Route generation" v={<span className="inline-flex flex-wrap items-center gap-1"><RouteStatusPill r={r.route} />{r.route.latest?.status === "FAILED" && r.route.latest.failureReason ? FAILURE_TEXT[r.route.latest.failureReason] ?? r.route.latest.failureReason : ""}</span>} /> : null}
                  {r.route ? <Row k="Last route completed" v={r.route.lastCompletedAt ? `${fmtAt(r.route.lastCompletedAt)} IST` : "—"} /> : null}
                </Group>
              </div>
              {f.status === "CLOCK_AHEAD" ? <p className="mt-1 text-[#B91C1C]">The phone clock is ahead of the server by more than 2 minutes; this reading is not treated as fresh.</p> : null}
              {f.status === "STALE" || f.status === "DELAYED" ? <p className="mt-1 text-[#92400E]">This is the last known position, not the device&apos;s present location.</p> : null}
              {warn && raw ? <p className="mt-1 text-[#92400E]">{warn} Newer reading: {accuracyLabel(raw.accuracy)}{raw.at ? ` at ${fmtAt(raw.at)} IST` : ""}.</p> : null}
              {!validated ? <p className="mt-1 text-[#92400E]">No reading of this session is within the accepted accuracy range (≤ 50 m) and the route rules; the amber marker is unverified.</p> : null}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-[#6B7280]">Freshness uses the GPS capture time against the server time of the last refresh. Interval mode sends a reading about every 10 minutes; motion mode sends a reading after real movement and only a heartbeat (no location) while stationary, so a stationary person keeps an older GPS time: Fresh ≤ 12 min, Delayed ≤ 20 min, Stale beyond.</p>
    </div>
  );
}
