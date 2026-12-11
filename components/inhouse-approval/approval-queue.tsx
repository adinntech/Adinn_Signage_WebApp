"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Pencil, RotateCcw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useApprovalQueue, type QueueRow, type QueueTab } from "@/lib/api/planApproval";
import { formatDate, formatDateTime } from "@/lib/format";
import { inr } from "@/components/ops/plan/leg-card";

export const TAB_TITLE: Record<QueueTab, string> = { pending: "Pending approvals", cmd: "CMD pending", approved: "Approved", rejected: "Rejected" };
const EMPTY: Record<QueueTab, string> = {
  pending: "Nothing is waiting for you. New recce plans appear here when Operations sends them.",
  cmd: "No in-house amount is waiting for CMD.",
  approved: "No fully approved plan yet.",
  rejected: "No plan has a rejected allocation.",
};

const STORE = "approval-queue-filter";
/**
 * One filter for every tab (Pending, CMD pending, Approved, Rejected) of the Operation Head and CMD: kept for the browser tab
 * session, so switching tabs or opening a project and coming back keeps it. "Reset filters" clears it everywhere.
 */
type Filter = { q?: string; from?: string; to?: string; dueFrom?: string; dueTo?: string };
const KEYS: (keyof Filter)[] = ["q", "from", "to", "dueFrom", "dueTo"];
function useSharedFilter() {
  const [f, setF] = useState<Filter>({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try { const s = sessionStorage.getItem(STORE); if (s) { const o = JSON.parse(s) as Record<string, string>; setF(Object.fromEntries(KEYS.filter((k) => o[k]).map((k) => [k, o[k]]))); } } catch { /* ignore a bad saved value */ }
    setReady(true);
  }, []);
  useEffect(() => { if (ready) sessionStorage.setItem(STORE, JSON.stringify(f)); }, [f, ready]);
  return [f, setF] as const;
}

/** Every project's current plan version in one tab, newest first; a row opens the project's approval screen. */
export function ApprovalQueue({ tab, detailHref, compact }: { tab: QueueTab; detailHref: (projectId: string) => string; compact?: boolean }) {
  const [f, setF] = useSharedFilter();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const set = (k: keyof Filter, v: string) => setF((o) => ({ ...o, [k]: v || undefined }));
  const badRange = !!(f.from && f.to && f.from > f.to);
  const badDue = !!(f.dueFrom && f.dueTo && f.dueFrom > f.dueTo);
  // Submitted dates filter on the server (the version's own submit date); search and due date filter the loaded rows.
  const data = useApprovalQueue(tab, compact || badRange ? {} : { from: f.from, to: f.to });
  const active = KEYS.filter((k) => !!f[k]?.trim()).length;
  const filtered = active > 0;
  const needle = (f.q ?? "").trim().toLowerCase();
  const due = (r: QueueRow) => (r.targetDate ? new Date(r.targetDate).toLocaleDateString("en-CA") : "");
  const all = (data.data ?? []).filter((r) => {
    if (compact) return true;
    if (!badDue && (f.dueFrom || f.dueTo)) { const d = due(r); if (!d || (f.dueFrom && d < f.dueFrom) || (f.dueTo && d > f.dueTo)) return false; }
    if (!needle) return true;
    const words = [r.client, r.code, r.campaign, `V${r.versionNo}`, r.submittedBy, `${r.people} in-house`, `${r.vendors} vendor`, String(r.shops), String(r.total), String(r.waitingAmount), inr(r.total), inr(r.waitingAmount),
      r.counts.pendingHead ? "head pending waiting" : "", r.counts.pendingCmd ? "cmd pending waiting" : "", r.counts.approved ? "approved" : "", r.counts.rejected ? "rejected" : "", r.editing ? "operations editing" : ""];
    return words.join(" ").toLowerCase().includes(needle);
  });
  useEffect(() => setPage(1), [f, tab, size]);
  const pages = Math.max(1, Math.ceil(all.length / size));
  const pg = Math.min(page, pages);
  // The dashboard's short list is not filtered.
  const rows = compact ? all.slice(0, 5) : all.slice((pg - 1) * size, pg * size);
  const pick = (e: React.MouseEvent<HTMLInputElement>) => { try { e.currentTarget.showPicker?.(); } catch { /* not supported */ } };
  const dateBox = (k: keyof Filter, label: string) => (
    <label className="text-xs font-medium text-muted-foreground">{label}<Input aria-label={label} type="date" className="mt-1 w-40 cursor-pointer" value={f[k] ?? ""} onClick={pick} onChange={(e) => set(k, e.target.value)} /></label>
  );
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      {!compact && (
        <div className="flex flex-wrap items-end gap-2 border-b border-border px-4 py-3">
          <h2 className="w-full text-sm font-bold text-navy">{TAB_TITLE[tab]}{data.data ? ` (${all.length})` : ""}</h2>
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search" className="pl-8" placeholder="Search project, code, version, allocation, amount, status" value={f.q ?? ""} onChange={(e) => set("q", e.target.value)} />
          </div>
          {dateBox("from", "Submitted from")}
          {dateBox("to", "Submitted to")}
          {dateBox("dueFrom", "Due date from")}
          {dateBox("dueTo", "Due date to")}
          <Button size="sm" variant="outline" className="h-10" disabled={!filtered} onClick={() => setF({})}><RotateCcw className="size-3.5" aria-hidden /> Reset filters{active ? ` (${active})` : ""}</Button>
          {badRange && <p role="alert" className="w-full text-xs text-danger">Submitted from must be on or before Submitted to</p>}
          {badDue && <p role="alert" className="w-full text-xs text-danger">Due date from must be on or before Due date to</p>}
        </div>
      )}
      {data.isPending ? <RowsSkeleton rows={4} className="p-4" />
        : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the approvals" />
        : !rows.length ? <EmptyState title={filtered ? "No project matches" : "Nothing here"} description={filtered ? "Change the filters or use Reset filters." : EMPTY[tab]} />
        : (
          <div className="max-h-[70dvh] overflow-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 z-10 bg-[#eef4ff] text-left text-xs uppercase tracking-wide text-navy">
                <tr>{!compact && <th className="w-14 px-4 py-2.5">S.No</th>}<th className="px-4 py-2.5">Project</th><th className="px-4 py-2.5">Version</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5">Allocations</th><th className="px-4 py-2.5 text-right">{tab === "pending" || tab === "cmd" ? "Waiting" : "Total"}</th><th className="px-4 py-2.5">Status</th><th className="w-16 px-4 py-2.5 text-center">View</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, n) => (
                  <tr key={r.projectId} className="hover:bg-[#f8fafc]">
                    {!compact && <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{(pg - 1) * size + n + 1}</td>}
                    <td className="px-4 py-2.5">
                      <Link href={detailHref(r.projectId)} className="font-semibold text-navy hover:underline">{r.client ?? "-"} · {r.code}</Link>
                      <p className="text-xs text-muted-foreground">{r.campaign ?? ""}{r.targetDate ? ` · due ${formatDate(r.targetDate)}` : ""}</p>
                    </td>
                    <td className="px-4 py-2.5"><span className="font-bold">V{r.versionNo}</span><p className="text-xs text-muted-foreground">{r.submittedBy ?? "-"} · {formatDateTime(r.submittedAt)}</p></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.shops}</td>
                    <td className="px-4 py-2.5 text-xs">{r.people} in-house · {r.vendors} vendor</td>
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
                    <td className="px-4 py-2.5 text-center"><Link href={detailHref(r.projectId)} aria-label={`View ${r.code}`} title="View approval" className="inline-grid size-8 place-items-center rounded-lg text-royal hover:bg-[#eef4ff]"><Eye className="size-4" aria-hidden /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {!compact && data.data && all.length > 0 && <Pagination meta={{ page: pg, limit: size, total: all.length, totalPages: pages }} onPage={setPage} onLimit={setSize} sizes={[10, 25, 50]} />}
    </section>
  );
}
