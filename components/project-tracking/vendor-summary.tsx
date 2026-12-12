"use client";

import { useState } from "react";
import { Ban, Building2, CheckCircle2, Clock3, History, Lock, MinusCircle, ReceiptIndianRupee, Users, Wallet } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { ROLE_LABEL, useVendorSummary } from "@/lib/api/shopRefusal";
import { cn } from "@/lib/utils";
import { RecceBillsPanel, Tile, inr } from "./recce-bills";
import { fmtAt } from "./ui";

/** The backend sends paise; shown as sent, divided only for display. */
const rs = (paise: number | null | undefined) => (paise == null ? null : paise / 100);

/** Recce Bills tab: In-house bills (existing panel, unchanged) or the consolidated Vendor money of the project. */
export function RecceBillsSection({ projectId }: { projectId: string }) {
  const [view, setView] = useState<"inhouse" | "vendor">("inhouse");
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Recce bills view" className="inline-flex rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-sm">
        {([["inhouse", "In-house", Users], ["vendor", "Vendor", Building2]] as const).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            onClick={() => setView(k)}
            className={cn("inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition", view === k ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-[#F3F4F6]")}
          >
            <Icon className="size-4" aria-hidden />{label}
          </button>
        ))}
      </div>
      {view === "inhouse" ? <RecceBillsPanel projectId={projectId} /> : <VendorSummaryPanel projectId={projectId} />}
    </div>
  );
}

/** Consolidated vendor money of one project: every figure comes from the backend (rates from the cost plan, never typed here). */
export function VendorSummaryPanel({ projectId }: { projectId: string }) {
  const q = useVendorSummary(projectId);
  if (q.isPending) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the vendor summary" />;
  const d = q.data;
  const t = d.totals;
  if (t.vendors === 0) return <EmptyState icon={Building2} title="No vendor shops" description="No shop of this project is allocated to a vendor." />;
  return (
    <div className="space-y-4">
      <div className={cn("flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm", d.paymentLocked ? "border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]" : "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]")}>
        {d.paymentLocked ? <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <p>
          {d.paymentLocked ? (d.paymentNote ?? "Vendor payment is released only after the project is completed.") : "Project completed: the eligible vendor amount can be paid."}
          {" "}Refused shops are paid at 50% of the vendor rate only when CS or Recce Operations approved the visit proof.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={Wallet} color="#102449" label="Total Allocated Amount" amount={rs(t.allocated)} sub={`${t.vendors} vendor${t.vendors === 1 ? "" : "s"} · ${t.shops} shops${t.rateMissing ? ` · ${t.rateMissing} without rate` : ""}`} />
        <Tile icon={CheckCircle2} color="#059669" label="Normal Recce Eligible" amount={rs(t.normalEligible)} sub="Approved recce shops (100%)" />
        <Tile icon={Ban} color="#B91C1C" label="Approved Refusal Amount" amount={rs(t.refusalEligible)} sub={`${t.refusalShops} refused shop${t.refusalShops === 1 ? "" : "s"} (50%)`} />
        <Tile icon={Clock3} color="#F59E0B" label="Pending Work Amount" amount={rs(t.pending)} sub={`${t.pendingShops} shop${t.pendingShops === 1 ? "" : "s"}${t.refusalPending ? ` · ${t.refusalPending} refusal to review` : ""}`} highlight={t.refusalPending > 0} />
        <Tile icon={MinusCircle} color="#6B7280" label="Refusal Deduction" amount={rs(t.refusalDeduction)} sub="Rate not paid on refused shops" />
        <Tile icon={ReceiptIndianRupee} color="#2563EB" label="Total Eligible Amount" amount={rs(t.totalEligible)} sub="Normal + approved refusal" />
        <Tile icon={History} color="#6B7280" label="Previously Paid" amount={rs(t.paid)} sub={d.paidSource === "NO_LEDGER" ? "No vendor payment ledger yet" : undefined} />
        <Tile icon={d.paymentLocked ? Lock : Wallet} color="#059669" label="Currently Payable" amount={rs(t.payable)} sub={d.paymentLocked ? "Locked until project completion" : "Eligible − previously paid"} />
      </div>

      <section className="rounded-2xl border border-[#EEF0F3] bg-white shadow-sm" aria-label="Vendor-wise amounts">
        <h3 className="border-b border-[#EEF0F3] px-4 py-3 text-sm font-bold text-[#111827]">Vendor-wise</h3>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="sticky top-0 bg-[#F9FAFB] text-left text-xs font-semibold text-[#4B5563]">
              <tr>
                {["Vendor", "Shops", "Allocated", "Normal eligible", "Approved refusal", "Pending work", "Refusal deduction", "Total eligible", "Paid", "Payable"].map((h) => <th key={h} className="px-3 py-2.5">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {d.vendors.map((v) => (
                <tr key={v.vendorId}>
                  <td className="px-3 py-2.5"><span className="block font-semibold text-[#111827]">{v.name}</span>{v.code && <span className="text-xs text-[#6B7280]">{v.code}</span>}</td>
                  <td className="px-3 py-2.5 tabular-nums">{v.shops}{v.rateMissing > 0 && <span className="block text-[11px] font-semibold text-[#B45309]">{v.rateMissing} without rate</span>}</td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.allocated))}</td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.normalEligible))}<span className="block text-[11px] text-[#6B7280]">{v.normalShops} shops</span></td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.refusalEligible))}<span className="block text-[11px] text-[#6B7280]">{v.refusalShops} shops{v.refusalPending ? ` · ${v.refusalPending} to review` : ""}</span></td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.pending))}<span className="block text-[11px] text-[#6B7280]">{v.pendingShops} shops</span></td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.refusalDeduction))}</td>
                  <td className="px-3 py-2.5 font-semibold tabular-nums">{inr(rs(v.totalEligible))}</td>
                  <td className="px-3 py-2.5 tabular-nums">{inr(rs(v.paid))}</td>
                  <td className="px-3 py-2.5 font-semibold tabular-nums">{d.paymentLocked ? <span className="inline-flex items-center gap-1 text-[#92400E]"><Lock className="size-3.5" aria-hidden />Locked</span> : inr(rs(v.payable))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {d.revertedHistory.length > 0 && (
        <section className="rounded-2xl border border-[#EEF0F3] bg-white shadow-sm" aria-label="Reverted refusals">
          <h3 className="border-b border-[#EEF0F3] px-4 py-3 text-sm font-bold text-[#111827]">Reverted refusals (history, not counted)</h3>
          <ul className="divide-y divide-[#F3F4F6]">
            {d.revertedHistory.map((h) => (
              <li key={h.id} className="px-4 py-2.5 text-sm">
                <p className="font-semibold text-[#111827]">{h.shopName ?? "-"} #{h.siteCode}{h.vendorName ? ` · ${h.vendorName}` : ""}</p>
                <p className="text-xs text-[#6B7280]">
                  {h.reasonLabel} · reverted by {h.revertedBy ?? "-"}{h.revertedRole ? ` (${ROLE_LABEL[h.revertedRole] ?? h.revertedRole})` : ""} · {fmtAt(h.revertedAt)}
                  {h.previousEntitlementPaise != null && ` · withdrawn ${inr(rs(h.previousEntitlementPaise))}`}
                </p>
                <p className="whitespace-pre-wrap text-xs text-[#374151]">{h.revertReason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
