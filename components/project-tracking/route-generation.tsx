"use client";

import { JOB_STATUS_TEXT, jobsWaiting, type JobFinalization, type RouteJobs, type RouteSummary } from "@/lib/route-state";
import { fmtAt } from "./ui";

/** Road-route generation status text (server state only; never a guess from the screen). */
export const ROUTE_STATUS_TEXT: Record<RouteSummary["status"], string> = {
  PENDING: "Pending — road route is being generated",
  COMPLETED: "Completed",
  FAILED: "Failed — no road route drawn for the failed part",
  NONE: "Not generated yet",
};
const TONE: Record<RouteSummary["status"], string> = {
  PENDING: "bg-[#FFFBEB] text-[#B45309]", COMPLETED: "bg-[#ECFDF5] text-[#047857]", FAILED: "bg-[#FEF2F2] text-[#B91C1C]", NONE: "bg-[#F3F4F6] text-[#4B5563]",
};
export const FAILURE_TEXT: Record<string, string> = {
  QUOTA_EXCEEDED: "road service quota exceeded",
  TIMEOUT: "road service timed out",
  NETWORK: "road service unreachable",
  SERVICE_UNAVAILABLE: "road service unavailable",
  SERVICE_REJECTED: "request rejected by the road service",
  SERVICE_FAILED: "road service failed",
  DAILY_BUDGET_REACHED: "daily request budget used",
  INTERRUPTED: "generation was interrupted (server restart)",
};

export function RouteStatusPill({ r }: { r: RouteSummary }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[r.status]}`}>{ROUTE_STATUS_TEXT[r.status]}</span>;
}

/** One line per session on screen: route generation status, last completion, failure reason and outstanding segments. */
export function RouteGenerationStatus({ rows }: { rows: { id: string; label: string; r: RouteSummary }[] }) {
  if (!rows.length) return null;
  return (
    <div className="rounded-2xl border border-[#EEF0F3] bg-white p-3 text-xs text-[#374151] shadow-sm" role="status" aria-label="Road route generation">
      <p className="mb-1 text-sm font-semibold text-[#102449]">Road route generation</p>
      <div className="space-y-1">
        {rows.map(({ id, label, r }) => (
          <p key={id} className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111827]">{label}</span>
            <RouteStatusPill r={r} />
            <span>Last completed: {r.lastCompletedAt ? `${fmtAt(r.lastCompletedAt)} IST` : "—"}</span>
            {r.latest?.status === "FAILED" && r.latest.failureReason ? <span className="text-[#B91C1C]">Reason: {FAILURE_TEXT[r.latest.failureReason] ?? r.latest.failureReason}</span> : null}
            {r.latest && r.latest.retryCount ? <span>Retries: {r.latest.retryCount}</span> : null}
            {r.outstanding.length ? <span className="text-[#B45309]">{r.outstanding.length} outstanding segment{r.outstanding.length === 1 ? "" : "s"} (new GPS since the last route)</span> : null}
          </p>
        ))}
      </div>
    </div>
  );
}

const FINALIZATION_TEXT: Record<JobFinalization, string> = { SESSION_ACTIVE: "Session active", FINALIZING: "Finalizing", FINALIZED: "Finalized" };

/**
 * Stage 4 route-job queue (metadata only). Shown whenever the server has route jobs on, also with the paid road service OFF: the map then
 * keeps the raw / cleaned GPS trail. Counts never mean a stored road route.
 */
export function RouteJobStatus({ rows, roadOn = false }: { rows: { id: string; label: string; j: RouteJobs }[]; roadOn?: boolean }) {
  if (!rows.length) return null;
  return (
    <div className="rounded-2xl border border-[#EEF0F3] bg-white p-3 text-xs text-[#374151] shadow-sm" role="status" aria-label="Route batch status">
      <p className="mb-1 text-sm font-semibold text-[#102449]">Route batch status</p>
      <div className="space-y-1">
        {rows.map(({ id, label, j }) => (
          <p key={id} className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111827]">{label}</span>
            <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563]">{FINALIZATION_TEXT[j.finalization]}</span>
            <span className={jobsWaiting(j) ? "text-[#B45309]" : undefined}>Pending {j.pending} · Processing {j.processing} · Retry pending {j.retryPending}</span>
            <span className={j.failed ? "text-[#B91C1C]" : undefined}>Failed: {j.failed}</span>
            <span>Ready: {j.ready} · Finalized: {j.finalized}</span>
            <span>Last processed: {j.lastProcessedAt ? `${fmtAt(j.lastProcessedAt)} IST` : "—"}</span>
            <span>Last route request: {j.lastRequestAt ? `${fmtAt(j.lastRequestAt)} IST` : "—"}</span>
          </p>
        ))}
      </div>
      <ul className="mt-2 grid gap-x-4 gap-y-0.5 text-[11px] text-[#6B7280] sm:grid-cols-2">
        {(Object.keys(JOB_STATUS_TEXT) as (keyof typeof JOB_STATUS_TEXT)[]).map((k) => <li key={k}>{JOB_STATUS_TEXT[k]}</li>)}
      </ul>
      <p className="mt-1 text-[11px] text-[#6B7280]">{roadOn ? "" : "Google road route calls are disabled on this server. "}Batches hold GPS references only; no road geometry is stored. The map shows the recorded GPS trail unless a road route was fetched for an authorised view.</p>
    </div>
  );
}
