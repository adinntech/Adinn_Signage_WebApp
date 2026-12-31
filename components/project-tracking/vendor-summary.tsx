"use client";

import { useMemo, useState } from "react";
import { Ban, Building2, CheckCircle2, ChevronDown, ChevronRight, Clock3, History, ImageIcon, Lock, Mail, MinusCircle, Printer, ReceiptIndianRupee, RefreshCw, RotateCcw, Search, Send, Store, Users, Wallet } from "lucide-react";
import { PhotoLightbox, type LightboxPhoto } from "@/components/preview/photo-lightbox";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { ROLE_LABEL, useCheckVendorPaymentReplies, useRefusalFileUrl, useResendVendorPayment, useSendVendorPayment, useVendorShopDetail, useVendorSummary, type VendorMoney, type VendorPayment, type VendorShop, type VendorShopDetail, type VendorShopHistory, type VendorShopStatus, type VendorSummary } from "@/lib/api/shopRefusal";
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

/* ---------------------------------------------------------------- shop status (labels only; the status itself is the backend's) */

const STATUS: Record<VendorShopStatus, { label: string; cls: string }> = {
  APPROVED: { label: "Approved", cls: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]" },
  REFUSED: { label: "Refused (50%)", cls: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]" },
  REFUSAL_PENDING: { label: "Refusal pending", cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]" },
  PENDING_APPROVAL: { label: "Pending approval", cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]" },
  REWORK: { label: "Rework", cls: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]" },
  NOT_STARTED: { label: "Not started", cls: "bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]" },
};
/** What each status means for the vendor's money (shown in the shop drawer). */
const STATUS_HINT: Record<VendorShopStatus, string> = {
  APPROVED: "Recce approved by Recce Operations or Client Servicing. The full rate (100%) is eligible.",
  REFUSED: "The owner refused the board and the visit proof was approved. 50% of the rate is eligible.",
  REFUSAL_PENDING: "Refusal visit proof is waiting for Recce Operations / Client Servicing review. Nothing is eligible yet.",
  PENDING_APPROVAL: "Recce submitted by the vendor, waiting for Recce Operations or Client Servicing approval.",
  REWORK: "Sent back to the vendor for correction. Eligible only after the corrected recce is approved.",
  NOT_STARTED: "The vendor has not submitted the recce of this shop yet.",
};
const ORDER: VendorShopStatus[] = ["APPROVED", "REFUSED", "REFUSAL_PENDING", "PENDING_APPROVAL", "REWORK", "NOT_STARTED"];
/** Shops whose amount is still "pending work". */
const OPEN: VendorShopStatus[] = ["REFUSAL_PENDING", "PENDING_APPROVAL", "REWORK", "NOT_STARTED"];
type Filter = VendorShopStatus | "ALL" | "OPEN";

function StatusBadge({ status }: { status: VendorShopStatus }) {
  const s = STATUS[status];
  return <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold", s.cls)}>{s.label}</span>;
}

const countBy = (shops: VendorShop[]) => {
  const c = Object.fromEntries(ORDER.map((k) => [k, 0])) as Record<VendorShopStatus, number>;
  for (const s of shops) c[s.status]++;
  return c;
};

/* ---------------------------------------------------------------- panel */

/** Consolidated vendor money of one project: every figure comes from the backend (rates from the cost plan, never typed here). */
export function VendorSummaryPanel({ projectId }: { projectId: string }) {
  const q = useVendorSummary(projectId);
  const [pick, setPick] = useState("ALL");
  if (q.isPending) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the vendor summary" />;
  const d = q.data;
  if (d.totals.vendors === 0) return <EmptyState icon={Building2} title="No vendor shops" description="No shop of this project is allocated to a vendor." />;
  const one = pick === "ALL" ? null : d.vendors.find((v) => v.vendorId === pick) ?? null;
  const t = one ?? d.totals;
  const shops = d.shops ?? [];
  const reverted = one ? d.revertedHistory.filter((h) => h.vendorId === one.vendorId) : d.revertedHistory;
  const locked = one ? one.locked : d.paymentLocked;
  return (
    <div className="space-y-4">
      <div className={cn("flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm", locked ? "border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]" : "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]")}>
        {locked ? <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <p>
          {locked ? "Vendor payment is released only after every shop of the vendor is completed (approved recce or approved refusal)." : `${one ? "All shops of this vendor are completed" : "Vendors with every shop completed"}: the eligible amount can be released through the payment mail to Accounts.`}
          {" "}Refused shops are paid at 50% of the vendor rate only when CS or Recce Operations approved the visit proof.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={Wallet} color="#102449" label="Total Allocated Amount" amount={rs(t.allocated)} sub={`${one ? "1 vendor" : `${d.totals.vendors} vendor${d.totals.vendors === 1 ? "" : "s"}`} · ${t.shops} shops${t.rateMissing ? ` · ${t.rateMissing} without rate` : ""}`} />
        <Tile icon={CheckCircle2} color="#059669" label="Normal Recce Eligible" amount={rs(t.normalEligible)} sub="Approved recce shops (100%)" />
        <Tile icon={Ban} color="#B91C1C" label="Approved Refusal Amount" amount={rs(t.refusalEligible)} sub={`${t.refusalShops} refused shop${t.refusalShops === 1 ? "" : "s"} (50%)`} />
        <Tile icon={Clock3} color="#F59E0B" label="Pending Work Amount" amount={rs(t.pending)} sub={`${t.pendingShops} shop${t.pendingShops === 1 ? "" : "s"}${t.refusalPending ? ` · ${t.refusalPending} refusal to review` : ""}`} highlight={t.refusalPending > 0} />
        <Tile icon={MinusCircle} color="#6B7280" label="Refusal Deduction" amount={rs(t.refusalDeduction)} sub="Rate not paid on refused shops" />
        <Tile icon={ReceiptIndianRupee} color="#2563EB" label="Total Eligible Amount" amount={rs(t.totalEligible)} sub="Normal + approved refusal" />
        <Tile icon={History} color="#6B7280" label="Previously Paid" amount={rs(t.paid)} sub="Accounts replied paid" />
        <Tile icon={locked ? Lock : Wallet} color="#059669" label="Currently Payable" amount={rs(t.payable)} sub={locked ? "Locked until every shop is completed" : t.requested ? `${inr(rs(t.requested))} mail waiting for Accounts` : "Eligible − previously paid"} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-80">
          <Select aria-label="Vendor" value={one ? one.vendorId : "ALL"} onChange={(e) => setPick(e.target.value)}>
            <option value="ALL">All vendors ({d.vendors.length})</option>
            {d.vendors.map((v) => <option key={v.vendorId} value={v.vendorId}>{v.name}{v.code ? ` · ${v.code}` : ""}</option>)}
          </Select>
        </div>
        <p className="text-xs text-[#6B7280]">{one ? "Showing this vendor only." : "All vendors. Open a vendor to see its shops and amount breakdown."}</p>
      </div>

      {one ? (
        <section className="rounded-2xl border border-[#EEF0F3] bg-white shadow-sm" aria-label={`${one.name} shops`}>
          <VendorBody projectId={projectId} vendor={one} shops={shops.filter((s) => s.vendorId === one.vendorId)} d={d} />
        </section>
      ) : (
        <div className="space-y-3">
          {d.vendors.map((v) => <VendorAccordion key={v.vendorId} projectId={projectId} vendor={v} shops={shops.filter((s) => s.vendorId === v.vendorId)} d={d} />)}
        </div>
      )}

      {reverted.length > 0 && (
        <section className="rounded-2xl border border-[#EEF0F3] bg-white shadow-sm" aria-label="Reverted refusals">
          <h3 className="border-b border-[#EEF0F3] px-4 py-3 text-sm font-bold text-[#111827]">Reverted refusals (history, not counted)</h3>
          <ul className="divide-y divide-[#F3F4F6]">
            {reverted.map((h) => (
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

function VendorAccordion({ projectId, vendor: v, shops, d }: { projectId: string; vendor: VendorMoney; shops: VendorShop[]; d: VendorSummary }) {
  const [open, setOpen] = useState(false);
  const c = countBy(shops);
  return (
    <section className="rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-left hover:bg-[#F9FAFB]">
        <ChevronDown className={cn("size-4 shrink-0 text-[#6B7280] transition", open ? "" : "-rotate-90")} aria-hidden />
        <span className="min-w-[14rem] flex-1">
          <span className="block font-semibold text-[#111827]">{v.name}</span>
          <span className="text-xs text-[#6B7280]">{v.code ? `${v.code} · ` : ""}{v.shops} shops · allocated {inr(rs(v.allocated))}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {ORDER.filter((k) => c[k] > 0).map((k) => <span key={k} className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", STATUS[k].cls)}>{STATUS[k].label} {c[k]}</span>)}
        </span>
        <span className="text-right text-sm">
          <span className="block text-[11px] text-[#6B7280]">Total eligible</span>
          <span className="font-bold tabular-nums text-[#111827]">{inr(rs(v.totalEligible))}</span>
        </span>
        <span className="text-right text-sm">
          <span className="block text-[11px] text-[#6B7280]">Payable</span>
          {v.locked ? <span className="inline-flex items-center gap-1 font-semibold text-[#92400E]"><Lock className="size-3.5" aria-hidden />Locked</span> : v.requested ? <span className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8]"><Mail className="size-3.5" aria-hidden />Waiting</span> : v.payable === 0 && v.paid > 0 ? <span className="font-semibold text-[#047857]">Paid</span> : <span className="font-bold tabular-nums">{inr(rs(v.payable))}</span>}
        </span>
      </button>
      {open && <div className="border-t border-[#EEF0F3]"><VendorBody projectId={projectId} vendor={v} shops={shops} d={d} /></div>}
    </section>
  );
}

/** One vendor: Shops (filters, search, expandable rows) and Breakdown (how the payable is reached). */
function VendorBody({ projectId, vendor: v, shops, d }: { projectId: string; vendor: VendorMoney; shops: VendorShop[]; d: VendorSummary }) {
  const [tab, setTab] = useState<"shops" | "breakdown" | "payments">("shops");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [releasing, setReleasing] = useState(false);
  // Head / CMD get no paymentMail: they only read. Recce Operations release once every shop is completed and nothing is waiting.
  const canRelease = !!d.paymentMail && !v.locked && v.payable > 0 && v.requested === 0;
  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={`${v.name} view`} className="inline-flex rounded-xl border border-[#E5E7EB] bg-white p-1">
          {([["shops", `Shops (${shops.length})`], ["breakdown", "Amount breakdown"], ["payments", `Payment mails (${v.requests.length})`]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold transition", tab === k ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-[#F3F4F6]")}>
              {label}
            </button>
          ))}
        </div>
        {v.requested > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#1D4ED8]"><Mail className="size-3.5" aria-hidden />{inr(rs(v.requested))} mail waiting for Accounts</span>
        ) : canRelease ? (
          <Button size="sm" onClick={() => setReleasing(true)}><Send className="size-4" aria-hidden />Release payment · {inr(rs(v.payable))}</Button>
        ) : null}
      </div>
      {tab === "shops" ? <ShopsTable projectId={projectId} shops={shops} filter={filter} setFilter={setFilter} /> : tab === "breakdown" ? <Breakdown projectId={projectId} v={v} shops={shops} d={d} /> : <PaymentMails v={v} canSend={!!d.paymentMail} />}
      {releasing && d.paymentMail && <ReleasePayment projectId={projectId} v={v} d={d} onClose={(sent) => { setReleasing(false); if (sent) setTab("payments"); }} />}
    </div>
  );
}

/** Bill order: approved, refused, then the shops still pending; inside a group by shop code. */
const BILL_ORDER: VendorShopStatus[] = ["APPROVED", "REFUSED", "PENDING_APPROVAL", "REWORK", "REFUSAL_PENDING", "NOT_STARTED"];
const percentOf = (s: VendorShop) => (s.ratePaise && s.eligible ? Math.round((s.eligible / s.ratePaise) * 100) : null);
const billRows = (shops: VendorShop[]) => [...shops].sort((a, b) => BILL_ORDER.indexOf(a.status) - BILL_ORDER.indexOf(b.status) || a.siteCode.localeCompare(b.siteCode, undefined, { numeric: true }));
const esc = (t: string) => t.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** One vendor's statement as a bill: every shop on one line (rate, %, eligible, deduction in red, pending), totals and the summary. */
function Breakdown({ projectId, v, shops, d }: { projectId: string; v: VendorMoney; shops: VendorShop[]; d: VendorSummary }) {
  const [openShop, setOpenShop] = useState<VendorShop | null>(null);
  const rows = billRows(shops);
  const total = (k: "eligible" | "deduction" | "pending") => rows.reduce((a, r) => a + r[k], 0);
  const rated = rows.reduce((a, r) => a + (r.ratePaise ?? 0), 0);
  const payable = Math.max(0, v.totalEligible - v.paid);
  const balanced = v.totalEligible + v.refusalDeduction + v.pending === v.allocated;
  const summary: { label: string; sub?: string; amount: number; sign: string; tone: string; strong?: boolean }[] = [
    { label: "Total allocated", sub: `${v.shops} shops${v.rateMissing ? ` · ${v.rateMissing} without rate` : ""}`, amount: v.allocated, sign: "", tone: "text-[#111827]" },
    { label: "Less: Pending work", sub: `${v.pendingShops} shops, added when approved`, amount: v.pending, sign: "−", tone: "text-[#B45309]" },
    { label: "Less: Refusal deduction", sub: `${v.refusalShops} refused shops, 50% not paid`, amount: v.refusalDeduction, sign: "−", tone: "text-[#DC2626]" },
    { label: "Total eligible", sub: `Approved recce ${inr(rs(v.normalEligible))} + approved refusal ${inr(rs(v.refusalEligible))}`, amount: v.totalEligible, sign: "=", tone: "text-[#1D4ED8]", strong: true },
    { label: "Less: Already paid", sub: "Payment mails Accounts replied paid", amount: v.paid, sign: "−", tone: "text-[#111827]" },
  ];

  const print = () => {
    const money = (p: number | null) => (p == null ? "-" : esc(inr(rs(p))));
    const line = rows.map((r, i) => `<tr class="${r.status === "REFUSED" ? "ref" : OPEN.includes(r.status) ? "pen" : ""}"><td>${i + 1}</td><td><b>${esc(r.shopName || "-")}</b><br><small>${esc(r.siteCode)}</small></td><td>${esc(STATUS[r.status].label)}</td><td class="n">${money(r.ratePaise)}</td><td class="n">${percentOf(r) != null ? `${percentOf(r)}%` : "-"}</td><td class="n g">${r.eligible ? money(r.eligible) : "-"}</td><td class="n r">${r.deduction ? `−${money(r.deduction)}` : "-"}</td><td class="n a">${r.pending ? money(r.pending) : "-"}</td></tr>`).join("");
    const sum = summary.map((x) => `<tr class="${x.strong ? "st" : ""}"><td>${x.sign} ${esc(x.label)}${x.sub ? `<br><small>${esc(x.sub)}</small>` : ""}</td><td class="n">${x.sign === "−" && x.amount ? "−" : ""}${money(x.amount)}</td></tr>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Vendor statement ${esc(v.code ?? v.name)} - ${esc(d.project.code)}</title><style>
      body{font-family:Arial,Helvetica,sans-serif;color:#111827;margin:24px;font-size:12px}h1{font-size:18px;margin:0 0 4px}p{margin:2px 0;color:#4B5563}
      table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #E5E7EB;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F3F4F6;font-size:11px}
      .n{text-align:right;white-space:nowrap}.g{color:#047857;font-weight:bold}.r{color:#DC2626;font-weight:bold}.a{color:#B45309}.ref td{background:#FEF2F2}.pen td{background:#FFFBEB}
      tfoot td{font-weight:bold;background:#F9FAFB}.sum{width:60%;margin-left:auto}.st td{font-weight:bold;background:#EFF6FF}.pay td{font-size:15px;font-weight:bold;background:#ECFDF5}small{color:#6B7280}
    </style></head><body>
      <h1>Vendor Statement</h1><p><b>${esc(v.name)}</b>${v.code ? ` · ${esc(v.code)}` : ""}</p>
      <p>Project ${esc(d.project.code)} · ${esc(d.project.name)} · Printed ${esc(new Date().toLocaleString("en-IN"))}</p>
      <p>Payment: ${v.locked ? "LOCKED until every shop of the vendor is completed" : "Open"}</p>
      <table><thead><tr><th>S.No</th><th>Shop</th><th>Status</th><th class="n">Rate</th><th class="n">%</th><th class="n">Eligible</th><th class="n">Deduction</th><th class="n">Pending</th></tr></thead>
      <tbody>${line}</tbody><tfoot><tr><td colspan="3">Total (${rows.length} shops)</td><td class="n">${money(rated)}</td><td></td><td class="n g">${money(total("eligible"))}</td><td class="n r">−${money(total("deduction"))}</td><td class="n a">${money(total("pending"))}</td></tr></tfoot></table>
      <table class="sum"><tbody>${sum}<tr class="pay"><td>= Amount payable${v.locked ? " (locked)" : ""}</td><td class="n">${money(payable)}</td></tr></tbody></table>
      <p style="margin-top:10px">Check: eligible ${money(v.totalEligible)} + deduction ${money(v.refusalDeduction)} + pending ${money(v.pending)} = allocated ${money(v.allocated)}</p>
    </body></html>`;
    const w = window.open("", "_blank", "width=1000,height=800");
    if (!w) return;
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const money = (p: number | null | undefined) => inr(rs(p));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#EEF0F3] bg-[#F9FAFB] px-4 py-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Vendor statement</p>
          <p className="text-base font-bold text-[#111827]">{v.name}{v.code ? <span className="font-normal text-[#6B7280]"> · {v.code}</span> : null}</p>
          <p className="text-xs text-[#6B7280]">Project {d.project.code} · {d.project.name}</p>
        </div>
        <div className="flex items-center gap-2">
          {v.locked && <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-xs font-semibold text-[#92400E]"><Lock className="size-3.5" aria-hidden />Payment locked</span>}
          <button type="button" onClick={print} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-sm font-semibold text-[#374151] hover:bg-[#F3F4F6]" title="Opens the print view. Choose Save as PDF in the print dialog for a PDF.">
            <Printer className="size-4" aria-hidden />Print / PDF
          </button>
        </div>
      </div>

      <div className="max-h-[36rem] overflow-auto rounded-xl border border-[#EEF0F3]">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="sticky top-0 z-10 bg-[#F3F4F6] text-left text-xs font-semibold text-[#4B5563]">
            <tr>{["S.No", "Shop", "Status", "Rate", "%", "Eligible", "Deduction", "Pending"].map((h, i) => <th key={h} className={cn("px-3 py-2.5", i >= 3 && "text-right")}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {rows.map((r, i) => {
              const pct = percentOf(r);
              return (
                <tr key={r.siteId} onClick={() => setOpenShop(r)} className={cn("cursor-pointer", r.status === "REFUSED" ? "bg-[#FEF2F2] hover:bg-[#FEE2E2]" : OPEN.includes(r.status) ? "bg-[#FFFBEB]/60 hover:bg-[#FEF3C7]" : "hover:bg-[#F9FAFB]")}>
                  <td className="px-3 py-2.5 tabular-nums text-[#6B7280]">{i + 1}</td>
                  <td className="px-3 py-2.5"><span className="block font-semibold text-[#111827]">{r.shopName || "-"}</span><span className="text-xs text-[#6B7280]">{r.siteCode}</span></td>
                  <td className="px-3 py-2.5"><StatusBadge status={r.status} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.ratePaise == null ? <span className="text-xs font-semibold text-[#B45309]">No rate</span> : money(r.ratePaise)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#6B7280]">{pct != null ? `${pct}%` : "-"}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#047857]">{r.eligible ? money(r.eligible) : "-"}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#DC2626]">{r.deduction ? `− ${money(r.deduction)}` : "-"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#B45309]">{r.pending ? money(r.pending) : "-"}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 bg-[#F9FAFB] text-sm font-bold">
            <tr>
              <td className="px-3 py-2.5" colSpan={3}>Total ({rows.length} shops)</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{money(rated)}</td>
              <td />
              <td className="px-3 py-2.5 text-right tabular-nums text-[#047857]">{money(total("eligible"))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-[#DC2626]">− {money(total("deduction"))}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-[#B45309]">{money(total("pending"))}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="ml-auto w-full max-w-xl overflow-hidden rounded-xl border border-[#EEF0F3] bg-white">
        <div className="divide-y divide-[#F3F4F6]">
          {summary.map((x) => (
            <div key={x.label} className={cn("flex items-center gap-3 px-4 py-2.5", x.strong && "bg-[#EFF6FF]")}>
              <span className="w-4 shrink-0 text-center font-bold text-[#6B7280]">{x.sign}</span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", x.strong ? "font-bold text-[#111827]" : "font-medium text-[#374151]")}>{x.label}</span>
                {x.sub && <span className="block text-xs text-[#6B7280]">{x.sub}</span>}
              </span>
              <span className={cn("shrink-0 tabular-nums", x.strong ? "text-base font-bold" : "text-sm font-semibold", x.tone)}>{x.sign === "−" && x.amount ? "− " : ""}{money(x.amount)}</span>
            </div>
          ))}
          <div className="flex items-center gap-3 bg-[#ECFDF5] px-4 py-3">
            <span className="w-4 shrink-0 text-center font-bold text-[#047857]">=</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-[#065F46]">Amount payable</span>
              <span className="block text-xs text-[#047857]">{v.locked ? "Locked until every shop of this vendor is completed" : "Eligible − already paid"}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-lg font-bold tabular-nums text-[#065F46]">{v.locked && <Lock className="size-4 text-[#92400E]" aria-hidden />}{money(payable)}</span>
          </div>
        </div>
        <p className={cn("border-t border-[#EEF0F3] px-4 py-2 text-xs", balanced ? "text-[#047857]" : "text-[#B45309]")}>
          Check: eligible {money(v.totalEligible)} + deduction {money(v.refusalDeduction)} + pending {money(v.pending)} = allocated {money(v.allocated)} {balanced ? "✓" : "(rate missing on some shops)"}
        </p>
      </div>
      <p className="text-xs text-[#6B7280]">Click a shop to see its boards and history.</p>
      {openShop && <ShopDrawer projectId={projectId} shop={openShop} onClose={() => setOpenShop(null)} />}
    </div>
  );
}

function ShopsTable({ projectId, shops, filter, setFilter }: { projectId: string; shops: VendorShop[]; filter: Filter; setFilter: (f: Filter) => void }) {
  const [q, setQ] = useState("");
  const [openShop, setOpenShop] = useState<VendorShop | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const c = countBy(shops);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return shops.filter((x) => (filter === "ALL" || (filter === "OPEN" ? OPEN.includes(x.status) : x.status === filter)) && (!s || x.siteCode.toLowerCase().includes(s) || x.shopName.toLowerCase().includes(s)));
  }, [shops, filter, q]);
  const sum = (k: "eligible" | "deduction" | "pending") => rows.reduce((a, r) => a + r[k], 0);
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const cur = Math.min(page, totalPages);
  const pageRows = rows.slice((cur - 1) * limit, cur * limit);
  const chip = (k: Filter, label: string, n: number) => (
    <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(1); }} className={cn("rounded-full border px-3 py-1 text-xs font-semibold transition", filter === k ? "border-[#102449] bg-[#102449] text-white" : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]")}>
      {label} <span className="tabular-nums opacity-80">{n}</span>
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {chip("ALL", "All", shops.length)}
        {ORDER.map((k) => chip(k, STATUS[k].label, c[k]))}
        {filter === "OPEN" && chip("OPEN", "All pending work", OPEN.reduce((a, k) => a + c[k], 0))}
        <label className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[#9CA3AF]" aria-hidden />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search shop code or name" aria-label="Search shops" className="h-9 w-full rounded-lg border border-[#E5E7EB] pl-8 pr-3 text-sm outline-none focus:border-[#2563EB]" />
        </label>
      </div>
      <div className="max-h-[36rem] overflow-auto rounded-xl border border-[#EEF0F3]">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="sticky top-0 z-10 bg-[#F9FAFB] text-left text-xs font-semibold text-[#4B5563]">
            <tr>{["S.No", "Shop", "Status", "Boards", "Rate", "Eligible", "Deduction", "Pending", "Last update", ""].map((h, i) => <th key={i} className="px-3 py-2.5">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {rows.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-sm text-[#6B7280]">No shops in this filter.</td></tr>}
            {pageRows.map((s, i) => {
              const open = openShop?.siteId === s.siteId;
              return (
                  <tr key={s.siteId} className={cn("cursor-pointer hover:bg-[#F9FAFB]", open && "bg-[#EFF6FF]")} onClick={() => setOpenShop(s)}>
                    <td className="px-3 py-2.5 tabular-nums text-[#6B7280]">{(cur - 1) * limit + i + 1}</td>
                    <td className="px-3 py-2.5"><span className="block font-semibold text-[#111827]">{s.shopName || "-"}</span><span className="text-xs text-[#6B7280]">{s.siteCode}</span></td>
                    <td className="px-3 py-2.5"><StatusBadge status={s.status} /></td>
                    <td className="px-3 py-2.5 text-xs">
                      {s.boards.total ? (
                        <>
                          <span className="font-semibold text-[#111827]">{s.boards.approved}/{s.boards.total} approved</span>
                          {(s.boards.rework > 0 || s.boards.pending > 0) && <span className="block text-[#6B7280]">{[s.boards.rework && `${s.boards.rework} rework`, s.boards.pending && `${s.boards.pending} pending`].filter(Boolean).join(" · ")}</span>}
                        </>
                      ) : <span className="text-[#9CA3AF]">-</span>}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{s.ratePaise == null ? <span className="text-xs font-semibold text-[#B45309]">No rate</span> : inr(rs(s.ratePaise))}</td>
                    <td className="px-3 py-2.5 font-semibold tabular-nums text-[#047857]">{s.eligible ? inr(rs(s.eligible)) : "-"}</td>
                    <td className="px-3 py-2.5 tabular-nums text-[#6B7280]">{s.deduction ? inr(rs(s.deduction)) : "-"}</td>
                    <td className="px-3 py-2.5 tabular-nums text-[#B45309]">{s.pending ? inr(rs(s.pending)) : "-"}</td>
                    <td className="px-3 py-2.5 text-xs text-[#6B7280]">{fmtAt(s.updatedAt)}</td>
                    <td className="px-3 py-2.5"><ChevronRight className="size-4 text-[#6B7280]" aria-label="Open shop details" /></td>
                  </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="sticky bottom-0 bg-[#F9FAFB] text-sm font-semibold">
              <tr>
                <td className="px-3 py-2.5" colSpan={5}>Total ({rows.length} shops)</td>
                <td className="px-3 py-2.5 tabular-nums text-[#047857]">{inr(rs(sum("eligible")))}</td>
                <td className="px-3 py-2.5 tabular-nums text-[#6B7280]">{inr(rs(sum("deduction")))}</td>
                <td className="px-3 py-2.5 tabular-nums text-[#B45309]">{inr(rs(sum("pending")))}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[#EEF0F3] bg-white">
          <Pagination meta={{ page: cur, limit, total: rows.length, totalPages }} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} sizes={[10, 25, 50]} numbers noun="shops" />
        </div>
      )}
      {openShop && <ShopDrawer projectId={projectId} shop={openShop} onClose={() => setOpenShop(null)} />}
    </div>
  );
}

/* ---------------------------------------------------------------- one shop: boards + history */

/** The shop drawer (opened from the Shops table and from the bill). */
function ShopDrawer({ projectId, shop, onClose }: { projectId: string; shop: VendorShop; onClose: () => void }) {
  return (
      <Modal
        open
        onOpenChange={(o) => !o && onClose()}
        variant="drawer"
        className="max-w-5xl"
        title={shop.shopName || `Shop #${shop.siteCode}`}
        titleClassName="text-xl font-bold text-[#111827]"
        icon={<span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#FEF2F2] ring-1 ring-[#FEE2E2]"><Store className="size-6 text-[#DC2626]" aria-hidden /></span>}
        description={`#${shop.siteCode}${shop.boards.total ? ` · ${shop.boards.approved}/${shop.boards.total} boards approved` : ""}`}
      >
        <div className={cn("mb-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3", STATUS[shop.status].cls)}>
          <span className="text-[11px] font-semibold uppercase tracking-wide opacity-80">Status</span>
          <span className="text-base font-bold">{STATUS[shop.status].label}</span>
          <span className="min-w-[14rem] flex-1 text-sm">{STATUS_HINT[shop.status]}</span>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([["Rate", shop.ratePaise, "text-[#111827]"], ["Eligible", shop.eligible, "text-[#047857]"], ["Deduction", shop.deduction, "text-[#DC2626]"], ["Pending", shop.pending, "text-[#B45309]"]] as const).map(([l, v, tone]) => (
            <div key={l} className="rounded-xl border border-[#EEF0F3] bg-white px-3 py-2">
              <p className="text-[11px] font-medium text-[#6B7280]">{l}</p>
              <p className={cn("text-base font-bold tabular-nums", tone)}>{v == null ? "No rate" : inr(rs(v))}</p>
            </div>
          ))}
        </div>
        <ShopDetail projectId={projectId} siteId={shop.siteId} />
      </Modal>
  );
}

const UNIT_STATUS: Record<string, { label: string; cls: string }> = {
  APPROVED: STATUS.APPROVED,
  REWORK: STATUS.REWORK,
  REJECTED: STATUS.REWORK,
  SUBMITTED: STATUS.PENDING_APPROVAL,
  UNDER_REVIEW: STATUS.PENDING_APPROVAL,
  DRAFT: STATUS.NOT_STARTED,
};
const unitStatus = (s: string) => UNIT_STATUS[s] ?? { label: s, cls: STATUS.NOT_STARTED.cls };
const HISTORY_TONE = (kind: string) =>
  kind.includes("APPROVED") ? "bg-[#059669]" : kind === "REWORK" || kind.includes("REJECTED") ? "bg-[#EA580C]" : kind.includes("REVERTED") ? "bg-[#DC2626]" : "bg-[#2563EB]";

function ShopDetail({ projectId, siteId }: { projectId: string; siteId: string }) {
  const q = useVendorShopDetail(projectId, siteId);
  if (q.isPending) return <Skeleton className="h-40 rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load this shop" />;
  const d = q.data;
  return <ShopDetailBody d={d} />;
}

function ShopDetailBody({ d }: { d: VendorShopDetail }) {
  // The board (unit) whose photo was clicked: the modal shows only that board's photos.
  const [lb, setLb] = useState<{ key: string; i: number } | null>(null);
  const unitPhotos = (key: string): LightboxPhoto[] => d.boards.flatMap((b) => b.units.filter((u) => `${b.key}-${u.unitId}` === key).flatMap((u) => u.photos.filter((p) => p.url).map((p) => ({ id: p.id, src: p.url, title: `${b.name} · ${u.unitId}`, subtitle: p.label }))));
  const photos = lb ? unitPhotos(lb.key) : [];
  const open = (key: string, id: string) => setLb({ key, i: Math.max(0, unitPhotos(key).findIndex((p) => p.id === id)) });
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <PhotoLightbox solid photos={photos} index={lb ? lb.i : null} onIndexChange={(i) => setLb((x) => (x ? { ...x, i } : x))} onClose={() => setLb(null)} />
      <div className="space-y-3">
        <h4 className="text-sm font-bold text-[#111827]">Boards {d.recce ? <span className="font-normal text-[#6B7280]">· recce v{d.recce.version}</span> : null}</h4>
        {d.boards.length === 0 && <p className="text-sm text-[#6B7280]">{d.refusals.length ? "No recce boards: the shop was refused." : "No recce submitted yet."}</p>}
        {d.boards.map((b) => b.units.map((u) => {
          const st = unitStatus(u.status);
          const m = u.measurement;
          return (
            <div key={`${b.key}-${u.unitId}`} className="rounded-xl border border-[#EEF0F3] bg-white p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#111827]">{b.name} · {u.unitId}</span>
                <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
                {m?.width != null && m?.height != null && <span className="text-xs text-[#6B7280]">{m.width} × {m.height} {m.unit ?? ""}</span>}
                <span className="text-xs text-[#6B7280]">v{u.version}</span>
              </div>
              {u.approvedBy && <p className="mt-1 text-xs text-[#047857]">Approved by {u.approvedBy.name ?? "-"} ({u.approvedBy.stage}) · {fmtAt(u.approvedBy.at)}</p>}
              {u.photos.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {u.photos.map((p) => p.url ? (
                    <button key={p.id} type="button" onClick={() => open(`${b.key}-${u.unitId}`, p.id)} title={`View ${p.label}`} className="block overflow-hidden rounded-lg border border-[#E5E7EB] transition hover:ring-2 hover:ring-[#2563EB]">
                      <img src={p.url} alt={`${b.name} ${u.unitId} ${p.label}`} loading="lazy" className="h-16 w-20 object-cover" />
                    </button>
                  ) : (
                    <span key={p.id} className="grid h-16 w-20 place-items-center rounded-lg border border-dashed border-[#E5E7EB] text-[#9CA3AF]"><ImageIcon className="size-4" aria-label="Photo not available" /></span>
                  ))}
                </div>
              )}
            </div>
          );
        }))}
        {d.refusals.filter((r) => r.photoFileId).map((r) => <RefusalProof key={r.id} id={r.id} fileId={r.photoFileId!} label={`${r.reasonLabel} · ${r.status.toLowerCase().replace("_", " ")}`} />)}
      </div>
      <ShopHistory d={d} />
    </div>
  );
}

/** History of the shop, newest first: All, or one tab per board (unit). Refusal events have no board, so they are under All only. */
function ShopHistory({ d }: { d: VendorShopDetail }) {
  const [tab, setTab] = useState("ALL");
  const boards = d.boards.flatMap((b) => b.units.map((u) => `${b.name} ${u.unitId}`));
  const newest = [...d.history].sort((a, b) => (b.at ? +new Date(b.at) : 0) - (a.at ? +new Date(a.at) : 0));
  const pick = boards.includes(tab) ? tab : "ALL";
  const items = pick === "ALL" ? newest : newest.filter((h) => h.boards.includes(pick));
  const count = (label: string) => newest.filter((h) => h.boards.includes(label)).length;
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-sm font-bold text-[#111827]">History <span className="font-normal text-[#6B7280]">· latest first</span></h4>
      {boards.length > 1 && (
        <div role="tablist" aria-label="History by board" className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
          {[["ALL", "All boards", newest.length] as const, ...boards.map((l) => [l, l, count(l)] as const)].map(([k, label, n]) => (
            <button key={k} type="button" role="tab" aria-selected={pick === k} onClick={() => setTab(k)} className={cn("shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition", pick === k ? "border-[#102449] bg-[#102449] text-white" : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]")}>
              {label} <span className="tabular-nums opacity-80">{n}</span>
            </button>
          ))}
        </div>
      )}
      {items.length === 0 ? <p className="text-sm text-[#6B7280]">No activity yet.</p> : <div className="max-h-[26rem] min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain pl-2 pr-2 pt-1"><Timeline items={items} hideBoards={pick !== "ALL"} /></div>}
    </div>
  );
}

function Timeline({ items, hideBoards }: { items: VendorShopHistory[]; hideBoards?: boolean }) {
  return (
    <ol className="relative ml-1.5 space-y-3 border-l-2 border-[#E5E7EB] pl-4">
      {items.map((h, i) => (
        <li key={i} className="relative min-w-0 break-words">
          <span className={cn("absolute -left-[1.4rem] top-1 size-3 rounded-full ring-2 ring-white", HISTORY_TONE(h.kind))} aria-hidden />
          <p className="text-[11px] text-[#6B7280]">{fmtAt(h.at)}</p>
          <p className="text-sm font-semibold text-[#111827]">
            {h.kind.includes("REVERTED") && <RotateCcw className="mr-1 inline size-3.5" aria-hidden />}
            {h.title}{h.amountPaise != null ? ` · ${inr(rs(h.amountPaise))}` : ""}
          </p>
          {(h.by || h.role) && <p className="text-xs text-[#374151]">by {h.by ?? "-"}{h.role ? ` (${ROLE_LABEL[h.role] ?? h.role})` : ""}</p>}
          {!hideBoards && h.boards.length > 0 && <p className="text-xs text-[#6B7280]">{h.boards.join(", ")}</p>}
          {h.note && <p className="whitespace-pre-wrap text-xs text-[#B45309]">{h.note}</p>}
        </li>
      ))}
    </ol>
  );
}

function RefusalProof({ id, fileId, label }: { id: string; fileId: string; label: string }) {
  const [on, setOn] = useState(false);
  const [big, setBig] = useState<number | null>(null);
  const { url, failed, loading } = useRefusalFileUrl(id, fileId, on);
  return (
    <div className="rounded-xl border border-[#FECACA] bg-white p-3">
      <p className="text-sm font-semibold text-[#B91C1C]">Refusal visit proof</p>
      <p className="text-xs text-[#6B7280]">{label}</p>
      {!on ? (
        <button type="button" onClick={() => setOn(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6]"><ImageIcon className="size-3.5" aria-hidden />View photo</button>
      ) : loading ? <Skeleton className="mt-2 h-32 w-44 rounded-lg" /> : failed || !url ? <p className="mt-2 text-xs text-[#B91C1C]">Photo could not be loaded.</p> : (
        <>
          <button type="button" onClick={() => setBig(0)} title="View refusal photo" className="mt-2 block w-fit overflow-hidden rounded-lg border border-[#E5E7EB] transition hover:ring-2 hover:ring-[#2563EB]"><img src={url} alt="Refusal visit proof" className="h-32 w-44 object-cover" /></button>
          <PhotoLightbox solid photos={[{ id: fileId, src: url, title: "Refusal visit proof", subtitle: label }]} index={big} onIndexChange={setBig} onClose={() => setBig(null)} />
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- 2026-12-30: vendor payment release mail (Recce Operations) */

const PAY_BADGE: Record<string, { label: string; cls: string }> = {
  WAITING: { label: "Waiting for Accounts", cls: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]" },
  PAID: { label: "Paid", cls: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]" },
  REJECTED: { label: "Not paid (rejected)", cls: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]" },
  REVIEW: { label: "Check the reply", cls: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]" },
  FAILED: { label: "Mail failed", cls: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]" },
  SENDING: { label: "Sending", cls: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]" },
};
const payState = (p: VendorPayment) => (p.status !== "SENT" ? p.status : p.paymentStatus ?? "WAITING");

/** Confirm and send the payment mail: every figure is the backend's; only Full / Partial and the partial amount are chosen here. */
function ReleasePayment({ projectId, v, d, onClose }: { projectId: string; v: VendorMoney; d: VendorSummary; onClose: (sent: boolean) => void }) {
  const toast = useToast();
  const send = useSendVendorPayment();
  const [kind, setKind] = useState<"FULL" | "PARTIAL">("FULL");
  const [amount, setAmount] = useState("");
  const paise = Math.round(Number(amount) * 100);
  const partialError = kind !== "PARTIAL" ? null : !amount.trim() || !Number.isFinite(paise) || paise <= 0 ? "Enter the amount to release" : paise >= v.payable ? `Must be less than ${inr(rs(v.payable))}. Choose Full payment for the whole balance.` : null;
  const now = kind === "FULL" ? v.payable : partialError ? 0 : paise;
  const submit = () => {
    if (partialError) return;
    send.mutate(
      { projectId, vendorId: v.vendorId, kind, ...(kind === "PARTIAL" ? { amountPaise: paise } : {}) },
      { onSuccess: (r) => { toast(`Payment mail ${r.requestId} sent to Accounts: ${inr(rs(r.amountPaise))}`); onClose(true); }, onError: (e) => toast(errorMessage(e), "error") },
    );
  };
  const fig = (label: string, p: number, tone = "text-[#111827]") => (
    <div className="rounded-xl border border-[#EEF0F3] bg-[#F9FAFB] px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">{label}</p>
      <p className={cn("text-base font-bold tabular-nums", tone)}>{inr(rs(p))}</p>
    </div>
  );
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose(false)}
      persistent
      locked={send.isPending}
      title="Release vendor payment"
      description={`${v.name}${v.code ? ` · ${v.code}` : ""} · Project ${d.project.code}`}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={() => onClose(false)} disabled={send.isPending}>Cancel</Button>
          <Button onClick={submit} loading={send.isPending} disabled={!!partialError}><Send className="size-4" aria-hidden />Send mail to Accounts</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1 rounded-xl border border-[#EEF0F3] px-3 py-2 text-sm">
          <p><span className="inline-block w-10 font-semibold text-[#6B7280]">To</span>{d.paymentMail?.to.join(", ") || <span className="text-[#B91C1C]">Not set (In-house Allowance › Mail recipients)</span>}</p>
          {!!d.paymentMail?.cc.length && <p><span className="inline-block w-10 font-semibold text-[#6B7280]">Cc</span>{d.paymentMail.cc.join(", ")}</p>}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {fig("Bill value", v.allocated)}
          {fig("Approved value", v.totalEligible, "text-[#1D4ED8]")}
          {fig("Already paid", v.paid)}
          {fig("Balance", v.payable, "text-[#047857]")}
        </div>
        <p className="text-xs text-[#6B7280]">{v.shops} shops all completed · bill value = allocated, approved value = eligible ({v.refusalShops} refused shop{v.refusalShops === 1 ? "" : "s"} at 50%).</p>
        <div role="radiogroup" aria-label="Payment type" className="grid gap-2 sm:grid-cols-2">
          {([["FULL", "Full payment", `Whole balance ${inr(rs(v.payable))}`], ["PARTIAL", "Partial payment", "Release a part now, the rest later"]] as const).map(([k, label, sub]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn("rounded-xl border px-3 py-2.5 text-left transition", kind === k ? "border-[#102449] bg-[#EEF2FF] ring-1 ring-[#102449]" : "border-[#E5E7EB] hover:bg-[#F9FAFB]")}>
              <span className="block text-sm font-bold text-[#111827]">{label}</span>
              <span className="block text-xs text-[#6B7280]">{sub}</span>
            </button>
          ))}
        </div>
        {kind === "PARTIAL" && (
          <div>
            <label htmlFor="vp-amount" className="mb-1 block text-sm font-semibold text-[#374151]">Amount to release now (₹) <span className="text-[#DC2626]">*</span></label>
            <Input id="vp-amount" type="number" inputMode="decimal" min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`Less than ${rs(v.payable)}`} aria-invalid={!!partialError && !!amount} />
            {partialError && amount && <p className="mt-1 text-xs text-[#B91C1C]">{partialError}</p>}
          </div>
        )}
        <div className="flex items-center justify-between rounded-xl bg-[#ECFDF5] px-4 py-3">
          <span className="text-sm font-bold text-[#065F46]">Release now</span>
          <span className="text-lg font-bold tabular-nums text-[#065F46]">{inr(rs(now))}</span>
        </div>
        {kind === "PARTIAL" && !partialError && <p className="text-xs text-[#6B7280]">Balance after this payment: {inr(rs(v.payable - now))} (released with a later mail).</p>}
      </div>
    </Modal>
  );
}

/** The vendor's payment mails and Accounts' answers (Paid / Not paid). Head / CMD read only. */
function PaymentMails({ v, canSend }: { v: VendorMoney; canSend: boolean }) {
  const toast = useToast();
  const check = useCheckVendorPaymentReplies();
  const resend = useResendVendorPayment();
  const waiting = v.requests.filter((p) => p.status === "SENT" && p.paymentStatus !== "PAID" && p.paymentStatus !== "REJECTED").map((p) => p.requestId);
  if (!v.requests.length) return <EmptyState icon={Mail} title="No payment mail yet" description={v.locked ? "The payment can be released after every shop of this vendor is completed." : "Release payment sends the mail to Accounts. Their reply shows here as Paid or Not paid."} />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#6B7280]">Accounts&apos; reply is read by the server every 2 minutes; this list refreshes every minute.</p>
        {canSend && waiting.length > 0 && (
          <Button size="sm" variant="outline" loading={check.isPending} onClick={() => check.mutate(waiting, { onSuccess: (r) => toast(`${r.checked} mail${r.checked === 1 ? "" : "s"} read · ${r.outcomes.saved ?? 0} reply saved`), onError: (e) => toast(errorMessage(e), "error") })}>
            <RefreshCw className="size-4" aria-hidden />Check accounts reply
          </Button>
        )}
      </div>
      <div className="overflow-auto rounded-xl border border-[#EEF0F3]">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-[#F3F4F6] text-left text-xs font-semibold text-[#4B5563]">
            <tr>{["Request ID", "Sent", "Type", "Amount", "Accounts status", "Reply"].map((h, i) => <th key={h} className={cn("px-3 py-2.5", i === 3 && "text-right")}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {v.requests.map((p) => {
              const b = PAY_BADGE[payState(p)] ?? PAY_BADGE.WAITING!;
              return (
                <tr key={p.id} className="align-top">
                  <td className="px-3 py-2.5"><span className="block font-semibold text-[#111827]">{p.requestId}</span><span className="text-xs text-[#6B7280]">To {p.to.join(", ") || "-"}</span></td>
                  <td className="px-3 py-2.5 text-xs text-[#374151]">{fmtAt(p.sentAt ?? p.createdAt)}<span className="block text-[#6B7280]">{p.sentByName ?? ""}</span></td>
                  <td className="px-3 py-2.5">{p.kind === "FULL" ? "Full" : "Partial"}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(rs(p.amountPaise))}</td>
                  <td className="px-3 py-2.5">
                    <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold", b.cls)}>{b.label}</span>
                    {p.paidAt && <span className="mt-0.5 block text-xs text-[#6B7280]">{fmtAt(p.paidAt)}</span>}
                    {p.status === "FAILED" && p.error && <span className="mt-0.5 block max-w-[16rem] text-xs text-[#B91C1C]">{p.error}</span>}
                    {canSend && p.status === "FAILED" && (
                      <Button size="sm" variant="outline" className="mt-1.5" loading={resend.isPending && resend.variables === p.id} onClick={() => resend.mutate(p.id, { onSuccess: () => toast(`${p.requestId} resent to Accounts`), onError: (e) => toast(errorMessage(e), "error") })}>
                        <RotateCcw className="size-3.5" aria-hidden />Resend
                      </Button>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {p.reply ? (
                      <>
                        <span className="block font-semibold text-[#374151]">{p.reply.from} · {fmtAt(p.reply.receivedAt)}</span>
                        <span className="block whitespace-pre-wrap text-[#374151]">{p.reply.snippet}</span>
                        {p.paymentStatus === "REVIEW" && <span className="block text-[#C2410C]">{p.reply.reason}</span>}
                      </>
                    ) : <span className="text-[#6B7280]">No reply yet</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
