"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Building2, CalendarDays, CheckCircle2, ClipboardCheck, Clock, Eye, FileText, Home, IndianRupee, ListChecks, Store, Wallet, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { usePlanShops } from "@/lib/api/costing";
import { STATUS_LOOK, useApproval } from "@/lib/api/planApproval";
import { useTrackingProject, type TrackLine } from "@/lib/api/approverTracking";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { SectionHead } from "@/components/ops/plan/section-head";
import { ApprovalVersions } from "@/components/ops/plan/approval-versions";
import { approverBase } from "@/components/inhouse-approval/approver-dashboard";
import { addCounts, BillsCell, CountPills, ProgressCell, td, th, Tile } from "./parts";

/** One project's tracking for the Operation Head / CMD: allocations, in-house money and bills, vendors, version history. */
export function TrackingProject({ stage }: { stage: "HEAD" | "CMD" }) {
  const { projectId } = useParams<{ projectId: string }>();
  const q = useTrackingProject(projectId);
  const approval = useApproval(projectId);
  const shopsQ = usePlanShops(projectId);
  const [open, setOpen] = useState<TrackLine | null>(null);
  const base = approverBase(stage);

  if (q.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load this project" />;
  const p = q.data;
  const all = addCounts(p.inHouseCounts, p.vendorCounts);
  const split = (c: "approved" | "waiting" | "rejected") => `In-house ${p.inHouseCounts[c]} · Vendor ${p.vendorCounts[c]}`;
  const shops = new Map((shopsQ.data ?? []).map((s) => [s.id, s]));
  const inhouse = p.lines.filter((l) => l.kind === "IN_HOUSE");
  const vendors = p.lines.filter((l) => l.kind === "VENDOR");
  const status = (l: TrackLine) => { const look = STATUS_LOOK[l.status]; return <Badge tone={look?.tone ?? "neutral"} dot>{look?.label ?? l.status}</Badge>; };
  const eye = (l: TrackLine) => <button type="button" onClick={() => setOpen(l)} title="View shops" aria-label={`View shops of ${l.name}`} className="inline-grid size-8 place-items-center rounded-lg border border-border text-royal hover:bg-[#EEF4FF]"><Eye className="size-4" aria-hidden /></button>;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`${base}/project-tracking`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline"><ArrowLeft className="size-4" aria-hidden /> Back to Project Tracking</Link>
        <Link href={`${base}/projects/${projectId}`} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><ClipboardCheck className="size-4 text-royal" aria-hidden /> Open approval</Link>
      </div>

      <header className="rounded-2xl border border-royal/20 bg-gradient-to-r from-[#EEF4FF] to-[#F8FAFF] p-5 text-navy shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wide text-royal">Project tracking · V{p.versionNo}</p>
        <h1 className="mt-1 text-xl font-bold">{p.client ?? "-"} · {p.code}</h1>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {p.campaign && <span>{p.campaign}</span>}
          {p.targetDate && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4 text-royal" aria-hidden />Due {formatDate(p.targetDate)}</span>}
          <span>{p.shops} shops ({p.inHouseShops} in-house · {p.vendorShops} vendor)</span>
          <span>Sent {formatDate(p.submittedAt)}{p.submittedBy ? ` by ${p.submittedBy}` : ""}</span>
          {p.editing && <span className="font-semibold text-approval">Operations is changing the plan</span>}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile icon={IndianRupee} tone="royal" label="Plan total" value={inr(p.total)} sub={`Approved ${inr(p.approvedAmount)}`} />
        <Tile icon={Home} tone="finance" label="In-house" value={inr(p.inHouse)} sub={`${p.inHouseShops} shops · ${p.people} people`} />
        <Tile icon={Building2} tone="vendor" label="Vendor" value={inr(p.vendor)} sub={`${p.vendorShops} shops · ${p.vendors} vendor(s)`} />
        <Tile icon={CheckCircle2} tone="finance" label="Approved" value={all.approved} sub={split("approved")} />
        <Tile icon={Clock} tone="approval" label="Waiting" value={all.waiting} sub={split("waiting")} />
        <Tile icon={XCircle} tone="loss" label="Rejected" value={all.rejected} sub={split("rejected")} />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile icon={Store} tone="recce" label="Recce progress" value={`${p.progress.done} / ${p.progress.shops}`} sub={`${p.progress.approved} approved · ${p.progress.pending} pending${p.progress.rework ? ` · ${p.progress.rework} rework` : ""}`} />
        <Tile icon={Wallet} tone="royal" label="Suspense allocated" value={inr(p.suspense.allocated)} sub={`Issued ${inr(p.suspense.issued)}`} />
        <Tile icon={Wallet} tone={p.suspense.balance > 0 ? "approval" : "finance"} label="In-house hand balance" value={inr(p.suspense.balance)} sub={`Settled ${inr(p.suspense.settled)} · Returned ${inr(p.suspense.returned)}`} />
        <Tile icon={FileText} tone="finance" label="Bills approved" value={inr(p.bills.approved)} sub={`Sent ${inr(p.bills.submitted)} · Pending ${inr(p.bills.pending)} · Rejected ${inr(p.bills.rejected)}`} />
      </div>

      <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        <SectionHead icon={ListChecks} tone="royal" title="All allocations" sub="Latest version: who does which shops, the amount and the decision" className="border-b border-border" right={<CountPills c={all} />} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Area</th><th className={th}>Type</th><th className={th}>Assigned to</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Recce</th><th className={th}>Shops</th></tr></thead>
            <tbody>
              {p.lines.map((l, i) => (
                <tr key={l.key} className={cn("border-t border-border", l.status === "REJECTED" && "bg-loss/5")}>
                  <td className={td}>{i + 1}</td>
                  <td className={td}>{l.legName}</td>
                  <td className={td}><Badge tone={l.kind === "VENDOR" ? "primary" : "success"}>{l.kind === "VENDOR" ? "Vendor" : "In-house"}</Badge></td>
                  <td className={cn(td, "font-semibold", l.kind === "VENDOR" ? "text-vendor" : "text-finance")}>{l.name}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{l.shops}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(l.amount)}</td>
                  <td className={td}>{status(l)}</td>
                  <td className={td}><ProgressCell p={l.progress} /></td>
                  <td className={td}>{eye(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {inhouse.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <SectionHead icon={Home} tone="finance" title="In-house people · money and bills" sub="Suspense Operations allocated and issued, what is still in hand, and the bills each person sent" className="border-b border-border" right={<CountPills c={p.inHouseCounts} />} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#EEF3FB]"><tr>
                <th className={th}>S.No</th><th className={th}>Person</th><th className={th}>Areas</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Plan amount</th>
                <th className={cn(th, "text-right")}>Allocated</th><th className={cn(th, "text-right")}>Issued</th><th className={cn(th, "text-right")}>Settled</th><th className={cn(th, "text-right")}>Returned</th><th className={cn(th, "text-right")}>In hand</th><th className={th}>Bills</th>
              </tr></thead>
              <tbody>
                {p.staff.map((s, i) => {
                  const mine = inhouse.filter((l) => l.id === s.id);
                  return (
                    <tr key={s.id} className="border-t border-border">
                      <td className={td}>{i + 1}</td>
                      <td className={cn(td, "font-semibold text-finance")}>{s.name}</td>
                      <td className={td}>{mine.map((l) => <p key={l.key} className="flex items-center gap-1.5 text-xs">{l.legName} {status(l)}</p>)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{mine.reduce((a, l) => a + l.shops, 0)}</td>
                      <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(mine.reduce((a, l) => a + l.amount, 0))}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.allocated)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.issued)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.settled)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.returned)}</td>
                      <td className={cn(td, "text-right font-bold tabular-nums", s.suspense.balance > 0 ? "text-approval" : "text-finance")}>{inr(s.suspense.balance)}</td>
                      <td className={td}>
                        <BillsCell b={s.bills} />
                        {s.bills.count > 0 && <p className="text-[10px] text-muted-foreground">{s.bills.count} bill(s) · pending {inr(s.bills.pending)}{s.bills.rejected ? ` · rejected ${inr(s.bills.rejected)}` : ""}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {vendors.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <SectionHead icon={Building2} tone="vendor" title="Vendors" sub="Vendor amount = the plan amount (approved when the line is approved)" className="border-b border-border" right={<CountPills c={p.vendorCounts} />} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Vendor</th><th className={th}>Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Recce</th><th className={th}>Shops</th></tr></thead>
              <tbody>
                {vendors.map((l, i) => (
                  <tr key={l.key} className="border-t border-border">
                    <td className={td}>{i + 1}</td>
                    <td className={cn(td, "font-semibold text-vendor")}>{l.name}</td>
                    <td className={td}>{l.legName}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{l.shops}</td>
                    <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(l.amount)}</td>
                    <td className={td}>{status(l)}</td>
                    <td className={td}><ProgressCell p={l.progress} /></td>
                    <td className={td}>{eye(l)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {approval.data && approval.data.versions.length > 0 && <ApprovalVersions view={approval.data} shops={shops} part="table" title="Approval history (all versions)" />}

      <Modal open={!!open} onOpenChange={(o) => !o && setOpen(null)} variant="drawer" title={open ? `${open.name} · ${open.legName}` : ""} description={open ? `${open.shops} shop(s) · ${inr(open.amount)}` : undefined}>
        {open && (open.siteIds.length === 0 ? <p className="text-sm text-muted-foreground">Every shop of {open.legName}.</p> : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th></tr></thead>
              <tbody>
                {open.siteIds.map((id, i) => {
                  const s = shops.get(id);
                  return <tr key={id} className="border-t border-border"><td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-navy")}>{s?.name ?? "Shop"}</td><td className={td}>{s ? [s.location, s.district].filter(Boolean).join(", ") : "–"}</td></tr>;
                })}
              </tbody>
            </table>
          </div>
        ))}
      </Modal>
    </div>
  );
}
