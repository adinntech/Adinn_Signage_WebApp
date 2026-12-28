"use client";

import type { TrackingHealth } from "@/lib/api/recceSessions";
import { CAPTURE_TEXT, type CaptureFilter, type DashboardSummary, type GpsFilter, type JobFilter, type TrackingFilters, NO_TRACKING_FILTERS } from "@/lib/tracking-dashboard";
import { fmtAt } from "./ui";
import { STATE_TEXT, type TrackingState } from "@/lib/tracking-state";

/** Phase 3d tracking summary + extra filters. Display only: every figure comes from the server answer of the sessions on screen. */
const n = (v: number | null) => (v === null ? "Not available" : v.toLocaleString("en-IN"));

export function TrackingSummary({ s, roadOn, jobsOn }: { s: DashboardSummary; roadOn: boolean | null; jobsOn: boolean | null }) {
  const cards: [string, string, string?][] = [
    ["Active tracking persons", n(s.activePersons)],
    ["Vendor persons", n(s.vendorPersons)],
    ["In-house persons", n(s.inHousePersons)],
    ["Accepted GPS points", n(s.acceptedPoints)],
    ["Pending uploads", n(s.pendingUploads), s.pendingUploads === null ? "No phone has reported its unsent queue (older app or server)." : "Records still on the phones, as last reported by them."],
    ["Pending route batches", jobsOn === false ? "Off" : n(s.pendingBatches), "Pending + processing + retry pending"],
    ["Failed route batches", jobsOn === false ? "Off" : n(s.failedBatches)],
    ["Last server update", s.lastServerUpdate ? `${fmtAt(s.lastServerUpdate)} IST` : "Not available"],
  ];
  return (
    <div className="space-y-2" aria-label="Tracking summary">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([k, v, title]) => (
          <div key={k} className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" title={title}>
            <p className="text-xs text-[#6B7280]">{k}</p>
            <p className="text-lg font-bold tabular-nums text-[#111827]">{v}</p>
          </div>
        ))}
      </div>
      {s.stateCounts ? (
        <p className="flex flex-wrap gap-2 text-[11px]" aria-label="Tracking states">
          {(Object.keys(STATE_TEXT) as TrackingState[]).filter((k) => s.stateCounts![k]).map((k) => (
            <span key={k} title={STATE_TEXT[k].hint} className="rounded-full px-2 py-0.5 font-semibold" style={{ color: STATE_TEXT[k].color, background: STATE_TEXT[k].bg }}>{STATE_TEXT[k].label}: {s.stateCounts![k]}</span>
          ))}
        </p>
      ) : null}
      {roadOn === false ? <p className="text-[11px] text-[#6B7280]">Road route calls to Google are disabled on this server: lines are recorded GPS (raw / cleaned), not calculated road geometry.</p> : null}
    </div>
  );
}

const CAPTURES: CaptureFilter[] = ["ALL", "INTERVAL", "MOTION", "UNKNOWN"];
const GPS: GpsFilter[] = ["ALL", "TRACKING", "DELAYED", "INTERRUPTED", "STOPPED", "UNKNOWN"];
const GPS_TEXT: Record<GpsFilter, string> = { ALL: "All", TRACKING: "Tracking", DELAYED: "Delayed", INTERRUPTED: "Interrupted", STOPPED: "Stopped (ended)", UNKNOWN: "Unknown" } satisfies Record<"ALL" | TrackingHealth, string>;
const JOBS: JobFilter[] = ["ALL", "WAITING", "FAILED", "PREPARED", "NONE"];
const JOB_TEXT: Record<JobFilter, string> = { ALL: "All", WAITING: "Pending / processing / retry", FAILED: "Has failed batch", PREPARED: "All batches prepared", NONE: "No route batch" };

/** Capture mode, GPS status and route-job status filters. Applied once to the session list, so map, people, summary and details agree. */
export function TrackingFiltersRow({ value, onChange, jobsOn }: { value: TrackingFilters; onChange: (v: TrackingFilters) => void; jobsOn: boolean }) {
  const cls = "h-9 rounded-lg border border-[#E5E7EB] bg-white px-2 text-sm text-[#111827]";
  const changed = value.capture !== "ALL" || value.gps !== "ALL" || value.job !== "ALL";
  return (
    <div className="flex flex-wrap items-end gap-3" aria-label="Tracking filters">
      <label className="flex flex-col gap-1 text-xs font-medium text-[#374151]">Capture mode
        <select className={cls} value={value.capture} onChange={(e) => onChange({ ...value, capture: e.target.value as CaptureFilter })}>{CAPTURES.map((c) => <option key={c} value={c}>{CAPTURE_TEXT[c]}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-[#374151]">GPS status
        <select className={cls} value={value.gps} onChange={(e) => onChange({ ...value, gps: e.target.value as GpsFilter })}>{GPS.map((c) => <option key={c} value={c}>{GPS_TEXT[c]}</option>)}</select>
      </label>
      {jobsOn ? (
        <label className="flex flex-col gap-1 text-xs font-medium text-[#374151]">Route-job status
          <select className={cls} value={value.job} onChange={(e) => onChange({ ...value, job: e.target.value as JobFilter })}>{JOBS.map((c) => <option key={c} value={c}>{JOB_TEXT[c]}</option>)}</select>
        </label>
      ) : null}
      {changed ? <button type="button" className="h-9 rounded-lg px-3 text-sm font-medium text-[#2563EB] hover:bg-[#EFF6FF]" onClick={() => onChange(NO_TRACKING_FILTERS)}>Reset tracking filters</button> : null}
    </div>
  );
}
