"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Pencil, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useApprovalQueue, type QueueTab } from "@/lib/api/planApproval";
import { formatDate, formatDateTime } from "@/lib/format";
import { inr } from "@/components/ops/plan/leg-card";

export const TAB_TITLE: Record<QueueTab, string> = { pending: "Pending approvals", cmd: "CMD pending", approved: "Approved", rejected: "Rejected" };
const EMPTY: Record<QueueTab, string> = {
  pending: "Nothing is waiting for you. New recce plans appear here when Operations sends them.",
  cmd: "No in-house amount is waiting for CMD.",
  approved: "No fully approved plan yet.",
  rejected: "No plan has a rejected allocation.",
};

/** Every project's current plan version in one tab, newest first; a row opens the project's approval screen. */
export function ApprovalQueue({ tab, detailHref, compact }: { tab: QueueTab; detailHref: (projectId: string) => string; compact?: boolean }) {
  const [q, setQ] = useState("");
  const data = useApprovalQueue(tab, q.trim() || undefined);
  const rows = compact ? (data.data ?? []).slice(0, 5) : (data.data ?? []);
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      {!compact && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <h2 className="mr-auto text-sm font-bold text-navy">{TAB_TITLE[tab]}{data.data ? ` (${data.data.length})` : ""}</h2>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search projects" className="pl-8" placeholder="Project code, client or campaign" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      )}
      {data.isPending ? <RowsSkeleton rows={4} className="p-4" />
        : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the approvals" />
        : !rows.length ? <EmptyState title={q ? "No project matches" : "Nothing here"} description={q ? undefined : EMPTY[tab]} />
        : (
          <div className="max-h-[70dvh] overflow-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 z-10 bg-[#eef4ff] text-left text-xs uppercase tracking-wide text-navy">
                <tr><th className="px-4 py-2.5">Project</th><th className="px-4 py-2.5">Version</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5">Allocations</th><th className="px-4 py-2.5 text-right">{tab === "pending" || tab === "cmd" ? "Waiting" : "Total"}</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5" /></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.projectId} className="hover:bg-[#f8fafc]">
                    <td className="px-4 py-2.5">
                      <Link href={detailHref(r.projectId)} className="font-semibold text-navy hover:underline">{r.client ?? "-"} · {r.code}</Link>
                      <p className="text-xs text-muted-foreground">{r.campaign ?? ""}{r.targetDate ? ` · due ${formatDate(r.targetDate)}` : ""}</p>
                    </td>
                    <td className="px-4 py-2.5"><span className="font-bold">V{r.versionNo}</span><p className="text-xs text-muted-foreground">{r.submittedBy ?? "-"} · {formatDateTime(r.submittedAt)}</p></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.shops}</td>
                    <td className="px-4 py-2.5 text-xs">{r.people} in-house · {r.vendors} vendor{r.overLimit ? <span className="ml-1 font-semibold text-approval">· {r.overLimit} above limit</span> : null}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{inr(tab === "pending" || tab === "cmd" ? r.waitingAmount : r.total)}<p className="text-[11px] font-normal text-muted-foreground">of {inr(r.total)}</p></td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {r.counts.pendingHead > 0 && <Badge tone="warning">{r.counts.pendingHead} Head</Badge>}
                        {r.counts.pendingCmd > 0 && <Badge tone="info">{r.counts.pendingCmd} CMD</Badge>}
                        {r.counts.approved > 0 && <Badge tone="success">{r.counts.approved} approved</Badge>}
                        {r.counts.rejected > 0 && <Badge tone="danger">{r.counts.rejected} rejected</Badge>}
                        {r.editing && <Badge tone="neutral"><Pencil className="size-3" aria-hidden />Operations editing</Badge>}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right"><Link href={detailHref(r.projectId)} className="inline-flex items-center gap-1 text-sm font-semibold text-royal hover:underline">Open <ArrowRight className="size-3.5" aria-hidden /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
