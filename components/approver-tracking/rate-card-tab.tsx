"use client";

import { useState } from "react";
import { Download, Eye, FileText, ReceiptIndianRupee } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { openRateCardPdf, useTrackingRateCard } from "@/lib/api/approverTracking";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { SectionHead } from "@/components/ops/plan/section-head";
import { td, th } from "./parts";

const UNIT: Record<string, string> = { SQFT: "Sq.ft", RFT: "Running feet", UNIT: "Unit", KM: "KM" };
const show = (v: unknown) => (v == null || v === "" ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Project Tracking: the project's rate card (Client Servicing's Rate Card step) with every revision and its PDF. */
export function RateCardTab({ projectId }: { projectId: string }) {
  const q = useTrackingRateCard(projectId, true);
  const toast = useToast();
  const [sel, setSel] = useState<number | null>(null);
  if (q.isPending) return <RowsSkeleton rows={6} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the rate card" />;
  const rc = q.data;
  if (rc.state === "SKIPPED") return <EmptyState icon={ReceiptIndianRupee} title="Client Servicing skipped the rate card" description={rc.doneAt ? `Skipped on ${formatDate(rc.doneAt)}. Operations got the request without a rate card.` : undefined} className="py-10" />;
  if (rc.state === "NONE") return <EmptyState icon={ReceiptIndianRupee} title="No rate card for this project" description="Client Servicing has not made a rate card for this project's order." className="py-10" />;
  const cur = rc.revisions.find((r) => r.revision === (sel ?? rc.includedRevision ?? rc.latestRevision)) ?? rc.revisions[0]!;
  const open = (download?: boolean) => openRateCardPdf(projectId, cur.revision, cur.label, download).catch((e) => toast(errorMessage(e), "error"));

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-royal">Project rate card · {cur.label}</p>
            <h2 className="mt-1 text-lg font-bold text-navy">{cur.quotationRef}</h2>
            <p className="text-sm text-muted-foreground">{cur.subject}</p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <span>Client: <strong className="text-navy">{cur.clientName}</strong></span>
              <span>Quotation date: {formatDate(cur.quotationDate)}</span>
              {cur.contact?.name && <span>Kind Attn: {cur.contact.name}{cur.contact.designation ? ` (${cur.contact.designation})` : ""}</span>}
              {cur.createdAt && <span>Saved {formatDateTime(cur.createdAt)}</span>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {cur.revision === rc.includedRevision && <Badge tone="success" dot>Sent to Operations</Badge>}
              {cur.revision === rc.latestRevision && <Badge tone="info">Latest</Badge>}
              {rc.includedRevision != null && rc.latestRevision != null && rc.includedRevision !== rc.latestRevision && cur.revision === rc.latestRevision && <Badge tone="warning">Newer than the one sent to Operations</Badge>}
            </div>
          </div>
          {cur.hasPdf ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => open()} className="inline-flex items-center gap-1.5 rounded-xl bg-royal px-3 py-2 text-sm font-semibold text-white hover:bg-royal/90"><Eye className="size-4" aria-hidden /> View PDF</button>
              <button type="button" onClick={() => open(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><Download className="size-4" aria-hidden /> Download</button>
            </div>
          ) : <span className="text-xs text-muted-foreground">No PDF saved for this version</span>}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
            <SectionHead icon={ReceiptIndianRupee} tone="royal" title={`Rate items · ${cur.items.length}`} sub="Quoted rate against the master rate; a lower quote shows the difference and the reason" className="border-b border-border" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Particulars</th><th className={th}>Specification</th><th className={th}>Unit</th><th className={cn(th, "text-right")}>Master rate</th><th className={cn(th, "text-right")}>Quoted rate</th><th className={cn(th, "text-right")}>Difference</th><th className={th}>Reason</th></tr></thead>
                <tbody>
                  {cur.items.map((i, n) => {
                    const diff = i.masterRate != null ? Math.round((i.quotedRate - i.masterRate) * 100) / 100 : null;
                    const pct = diff != null && i.masterRate ? Math.round((diff / i.masterRate) * 1000) / 10 : null;
                    return (
                      <tr key={n} className="border-t border-border">
                        <td className={td}>{n + 1}</td>
                        <td className={cn(td, "font-semibold text-navy")}>{i.particulars}</td>
                        <td className={cn(td, "text-xs")}>{i.specifications || "–"}</td>
                        <td className={td}>{UNIT[i.unit] ?? i.unit}</td>
                        <td className={cn(td, "text-right tabular-nums")}>{i.masterRate != null ? inr(i.masterRate) : "–"}</td>
                        <td className={cn(td, "text-right font-bold tabular-nums text-navy")}>{inr(i.quotedRate)}</td>
                        <td className={cn(td, "text-right tabular-nums", diff != null && diff < 0 ? "text-approval" : diff ? "text-finance" : "text-muted-foreground")}>{diff == null ? "–" : diff === 0 ? "Same" : `${diff > 0 ? "+" : ""}${inr(diff)} (${pct}%)`}</td>
                        <td className={cn(td, "text-xs")}>{i.overrideReason || "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          {cur.changes.length > 0 && (
            <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
              <SectionHead icon={FileText} tone="approval" title={`Changes in ${cur.label}`} sub="What changed from the previous version, with the reason" className="border-b border-border" />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[#EEF3FB]"><tr><th className={th}>Change</th><th className={th}>Field</th><th className={th}>Before</th><th className={th}>After</th><th className={th}>Reason</th></tr></thead>
                  <tbody>
                    {cur.changes.map((c, n) => (
                      <tr key={n} className="border-t border-border">
                        <td className={td}><Badge tone={c.changeType === "REMOVED" ? "danger" : c.changeType === "ADDED" ? "success" : "warning"}>{c.changeType ?? "UPDATED"}</Badge></td>
                        <td className={td}>{show(c.field)}</td><td className={cn(td, "text-xs")}>{show(c.oldValue)}</td><td className={cn(td, "text-xs")}>{show(c.newValue)}</td><td className={cn(td, "text-xs")}>{c.reason || "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {cur.terms && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
              <h3 className="text-sm font-bold text-navy">Terms</h3>
              <p className="mt-2 whitespace-pre-line text-sm text-navy">{cur.terms}</p>
            </section>
          )}
        </div>

        <aside className="h-fit rounded-2xl border border-border bg-surface p-3 shadow-soft">
          <h3 className="px-1 pb-2 text-sm font-bold text-navy">Versions · {rc.revisions.length}</h3>
          <ul className="space-y-1.5">
            {rc.revisions.map((r) => (
              <li key={r.revision}>
                <button type="button" onClick={() => setSel(r.revision)} aria-current={r.revision === cur.revision} className={cn("w-full rounded-xl border px-3 py-2 text-left", r.revision === cur.revision ? "border-royal bg-[#EEF4FF]" : "border-border hover:bg-[#F8FAFF]")}>
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-navy">{r.label}
                    {r.revision === rc.includedRevision && <Badge tone="success">Sent</Badge>}
                    {r.revision === rc.latestRevision && <Badge tone="info">Latest</Badge>}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">{formatDate(r.quotationDate)} · {r.items.length} items{r.changes.length ? ` · ${r.changes.length} changes` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
