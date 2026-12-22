"use client";

import type { RouteSummary } from "@/lib/route-state";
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
