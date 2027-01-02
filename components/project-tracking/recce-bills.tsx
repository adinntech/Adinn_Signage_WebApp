"use client";

import { useState, type ReactNode } from "react";
import { RotateCcw, AlertTriangle, Banknote, Bike, Bus, Fuel, Undo2, CheckCircle2, ChevronDown, ChevronRight, Clock3, FileText, History, Hourglass, ImageIcon, MailCheck, Mic, Send, ReceiptIndianRupee, XCircle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangeFilter, EMPTY_RANGE, rangeParams, type DateRange } from "@/components/ui/date-range-filter";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { fetchBillFile, useApproveBill, useBillFileUrl, useMoveToHead, useRecceBills, useReleaseOverflow, useRejectBill, useUnverifyBill, useVerifyBills, type BillFile, type BillStatusFilter, type OverflowAccounts, type OverflowAccountsStatus, type OverflowPayout, type PendingRelease, type RecceBill, type RecceBillStatus } from "@/lib/api/recceBills";
import { useBalanceReplyDraft, useExcessReturns, useReleaseBalance } from "@/lib/api/inhouseAllowance";
import { ExcessLockTag, ExcessReturnButton, ExcessReturnModal, excessPeople } from "./excess-return-mail";
import { InhouseMailHistory } from "@/components/inhouse-allowance/mail-history";
import { usePetrolClaims, type PetrolClaim } from "@/lib/api/petrolClaims";
import { useRecceReturns } from "@/lib/api/recceReturns";
import { cn } from "@/lib/utils";
import { fmtAt } from "./ui";
import { RecceReturnsPanel } from "./recce-returns";
import { PetrolClaimsPanel } from "./petrol-claims";
import { MoneyMap } from "./money-map";
import { AmountCut, ApproveAmountModal } from "./approve-amount";

/** Amounts arrive in rupees from the backend; shown as sent (never recalculated here). */
export const inr = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "-" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_VIEW: Record<RecceBillStatus, { label: string; color: string; bg: string }> = {
  PENDING: { label: "Pending Review", color: "#B45309", bg: "#FFFBEB" },
  SETTLING: { label: "Settling", color: "#1D4ED8", bg: "#EFF6FF" },
  SETTLED: { label: "Approved · Settled", color: "#047857", bg: "#ECFDF5" },
  REJECTED: { label: "Rejected", color: "#B42318", bg: "#FEF3F2" },
};
const ACTION_LABEL: Record<string, string> = {
  SUBMITTED: "Submitted",
  EDITED: "Edited",
  RESUBMITTED: "Resubmitted",
  REJECTED: "Rejected",
  APPROVED: "Approved",
  SETTLED: "Settled",
  OPS_APPROVED: "Move to Operation Head",
  HEAD_APPROVED: "Approved by Operation Head → CMD",
  VERIFIED: "Verified by Operations",
  UNVERIFIED: "Verification undone by Operations",
  OVERFLOW_ADJUSTED: "Overflow paid back with the pending release",
  OVERFLOW_PAID: "Overflow above the allocation released",
  AMOUNT_CHANGED_OPS: "Amount changed by Operations",
  AMOUNT_CHANGED_HEAD: "Amount changed by Operation Head",
  AMOUNT_CHANGED_CMD: "Amount changed by CMD",
};

/**
 * 2026-12-19: the part of a bill above the released cash. Adjust = inside the allocation (taken off the pending release);
 * pay = above the allocation (paid to the person when CMD approves). Open bills show what it would be now.
 */
/** 2026-12-29: Accounts' answer on an overflow release mail. */
const ACC: Record<OverflowAccountsStatus, { text: string; color: string; bg: string }> = {
  PAID: { text: "Accounts paid", color: "#047857", bg: "#ECFDF5" },
  AWAITING: { text: "Awaiting accounts", color: "#4B5563", bg: "#F3F4F6" },
  REJECTED: { text: "Accounts rejected", color: "#B42318", bg: "#FEF3F2" },
  REVIEW: { text: "Accounts reply to check", color: "#B45309", bg: "#FFFBEB" },
  FAILED: { text: "Accounts mail failed", color: "#B42318", bg: "#FEF3F2" },
};
/** "Accounts: Paid ₹X · Awaiting ₹Y ..." for the released overflow (null = no overflow mail yet). */
export function accountsText(a?: OverflowAccounts | null) {
  if (!a?.mails) return null;
  const parts = [a.paid && `Paid ${inr(a.paid)}`, a.awaiting && `Awaiting ${inr(a.awaiting)}`, a.rejected && `Rejected ${inr(a.rejected)}`, a.review && `To check ${inr(a.review)}`, a.failed && `Mail failed ${inr(a.failed)}`].filter(Boolean);
  return parts.length ? `Accounts: ${parts.join(" · ")}` : null;
}
/** The worst state of a person's overflow mails, for one tag: rejected / failed, then to check, awaiting, all paid. */
export function OverflowAccountsTag({ a }: { a?: OverflowAccounts | null }) {
  if (!a?.mails) return null;
  const s: OverflowAccountsStatus = a.rejected ? "REJECTED" : a.failed ? "FAILED" : a.review ? "REVIEW" : a.awaiting ? "AWAITING" : "PAID";
  const total = a.paid + a.awaiting + a.rejected + a.review + a.failed;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ color: ACC[s].color, background: ACC[s].bg }} title={accountsText(a) ?? undefined}>
      Overflow {inr(total)} · {s === "PAID" ? "Paid" : ACC[s].text}
    </span>
  );
}

export function OverflowTag({ o }: { o: NonNullable<RecceBill["overflow"]> }) {
  const parts: { text: string; color: string; bg: string }[] = [];
  if (o.adjust > 0) parts.push(o.adjustedAt
    ? { text: `Overflow ${inr(o.adjust)} · paid back with the pending release`, color: "#047857", bg: "#ECFDF5" }
    : { text: `Overflow ${inr(o.adjust)} · ${o.predicted ? "paid back with the pending release" : "approved, paid back with the pending release"}`, color: "#B45309", bg: "#FFFBEB" });
  if (o.pay > 0) parts.push(o.paidAt
    ? { text: `Released overflow ${inr(o.pay)} · above the allocation`, color: "#B42318", bg: "#FEF3F2" }
    : { text: `Overflow ${inr(o.pay)} · above the allocation, ${o.predicted ? "needs CMD approval" : "approved, waiting release"}`, color: "#B42318", bg: "#FEF3F2" });
  if (o.pay > 0 && o.paidAt && o.accounts) parts.push(ACC[o.accounts]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {parts.map((p) => <span key={p.text} className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: p.color, background: p.bg }}>{p.text}</span>)}
    </div>
  );
}

/** 2026-12-19: Bills / Breakdown switch (Ops, Head, CMD). */
export function BillsViewTabs({ view, onChange, count }: { view: "bills" | "breakdown"; onChange: (v: "bills" | "breakdown") => void; count: number }) {
  return (
    <div className="inline-flex rounded-xl bg-[#F3F4F6] p-1" role="tablist" aria-label="Bills or breakdown">
      {(["bills", "breakdown"] as const).map((v) => (
        <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => onChange(v)}
          className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", view === v ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-white")}>
          {v === "bills" ? `Bills (${count})` : "Breakdown"}
        </button>
      ))}
    </div>
  );
}

/**
 * 2026-12-19: how a set of bills is paid, bill by bill: first release, then the pending release (amber),
 * then above the allocation (red). Rejected bills are left out. UI preview from backend overflow figures.
 */
export function ClaimBreakdown({ allocation, issued, bills }: {
  allocation: number; issued: number;
  bills: { id: string; billNo: string; amount: number; status?: string; overflow?: RecceBill["overflow"] }[];
}) {
  const live = bills.filter((b) => b.status !== "REJECTED");
  const rows = live.map((b) => {
    const adj = b.overflow?.adjust ?? 0, pay = b.overflow?.pay ?? 0;
    return { id: b.id, billNo: b.billNo, amount: b.amount, first: Math.max(0, b.amount - adj - pay), adj, pay };
  });
  const tot = (k: "amount" | "first" | "adj" | "pay") => rows.reduce((n, r) => n + r[k], 0);
  const unadj = live.reduce((n, b) => n + (b.overflow && !b.overflow.adjustedAt ? b.overflow.adjust : 0), 0);
  const pending = Math.max(0, allocation - issued);
  const overflow = tot("adj") + tot("pay");
  const cell = "px-3 py-2 text-right tabular-nums";
  if (!rows.length) return <p className="py-6 text-center text-sm text-[#6B7280]">No bills to break down.</p>;
  return (
    <div className="space-y-3">
      <div className="overflow-auto rounded-xl border border-[#EEF0F3]">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-[#F8FAFC] text-xs text-[#6B7280]">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">Bill</th>
              <th className="px-3 py-2 text-right font-semibold">Bill amount</th>
              <th className="px-3 py-2 text-right font-semibold">From first release</th>
              <th className="px-3 py-2 text-right font-semibold">From pending release</th>
              <th className="px-3 py-2 text-right font-semibold text-[#B42318]">Overflow (above allocation)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 font-medium text-navy">{r.billNo}</td>
                <td className={cn(cell, "font-semibold text-[#047857]")}>{inr(r.amount)}</td>
                <td className={cn(cell, "text-[#2563EB]")}>{r.first ? inr(r.first) : "-"}</td>
                <td className={cn(cell, "text-[#B45309]")}>{r.adj ? inr(r.adj) : "-"}</td>
                <td className={cn(cell, "font-semibold text-[#B42318]")}>{r.pay ? inr(r.pay) : "-"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-[#E5E7EB] bg-[#F8FAFC] font-bold">
            <tr>
              <td className="px-3 py-2 text-navy">Total ({rows.length} bill{rows.length === 1 ? "" : "s"})</td>
              <td className={cn(cell, "text-[#047857]")}>{inr(tot("amount"))}</td>
              <td className={cn(cell, "text-[#2563EB]")}>{inr(tot("first"))}</td>
              <td className={cn(cell, "text-[#B45309]")}>{inr(tot("adj"))}</td>
              <td className={cn(cell, "text-[#B42318]")}>{inr(tot("pay"))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <dl className="max-w-md space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-[#4B5563]">Total allocation</dt><dd className="font-semibold tabular-nums text-navy">{inr(allocation)}</dd></div>
        <div className="flex justify-between"><dt className="text-[#4B5563]">First release (issued)</dt><dd className="font-semibold tabular-nums text-[#2563EB]">{inr(issued)}</dd></div>
        <div className="flex justify-between"><dt className="text-[#4B5563]">Pending release{unadj > 0 ? ` (includes overflow ${inr(unadj)} the person already spent)` : ""}</dt><dd className="font-semibold tabular-nums text-[#B45309]">{inr(pending)} to release</dd></div>
        <div className="flex justify-between border-t border-[#E5E7EB] pt-1"><dt className="font-semibold text-[#B42318]">Total overflow (above first release)</dt><dd className="font-bold tabular-nums text-[#B42318]">{inr(overflow)}</dd></div>
        <div className="flex justify-between"><dt className="font-semibold text-[#B42318]">Extra above allocation (paid to the person)</dt><dd className="font-bold tabular-nums text-[#B42318]">{inr(tot("pay"))}</dd></div>
      </dl>
    </div>
  );
}

const STAGE_VIEW = {
  HEAD: { label: "Waiting Operation Head", color: "#C2410C", bg: "#FFF7ED" },
  CMD: { label: "Waiting CMD", color: "#7C3AED", bg: "#F5F3FF" },
} as const;

export function BillStatus({ bill }: { bill: RecceBill }) {
  // 2026-12-15: a pending bill Operations approved waits for the Operation Head, then CMD (CMD's approval settles it).
  const v = bill.status === "PENDING" && (bill.stage === "HEAD" || bill.stage === "CMD") ? STAGE_VIEW[bill.stage]
    : bill.status === "PENDING" && bill.verified ? { label: "Verified · not moved yet", color: "#0F766E", bg: "#F0FDFA" } : STATUS_VIEW[bill.status];
  if (v !== STATUS_VIEW[bill.status]) return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: v.color, background: v.bg }}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {v.label}
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: v.color, background: v.bg }}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {bill.resubmitted ? "Resubmitted" : v.label}
    </span>
  );
}

export function Tile({ icon: Icon, color, label, count, sub, amount, highlight, alert, onClick }: { icon: LucideIcon; color: string; label: string; count?: number; sub?: string; amount: number | null | undefined; highlight?: boolean; alert?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-full" style={{ background: `${color}14`, color }}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-left">
        <p className="truncate text-xs font-medium text-[#4B5563]">{label}</p>
        <p className={cn("text-xl font-bold leading-tight tabular-nums", alert ? "text-[#B91C1C]" : "text-[#111827]")}>{inr(amount)}</p>
        <p className="truncate text-[11px] text-[#6B7280]">{sub ?? (count != null ? `${count} bill${count === 1 ? "" : "s"}` : "")}</p>
      </div>
      {onClick && <ChevronRight className="size-4 shrink-0 text-[#9CA3AF]" aria-hidden />}
    </>
  );
  const cls = cn("flex items-center gap-3 rounded-2xl border p-3.5 shadow-sm", alert ? "border-[#FCA5A5] bg-[#FEF2F2]" : highlight ? "border-[#FCD34D] bg-white" : "border-[#EEF0F3] bg-white");
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "w-full transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-[#2563EB]")} aria-label={`${label}: ${inr(amount)}. Open details`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Excess Amount details of the selected project (one person when filtered): backend figures only, plus the bills counted in it. */
function ExcessModal({ projectId, userId, scope, onClose }: { projectId: string; userId: string; scope: string; onClose: () => void }) {
  // Every bill of the scope (no status / date filter: the excess does not depend on them); only the open ones are counted.
  const q = useRecceBills(projectId, { userId: userId || undefined });
  const x = q.data?.suspense?.excess;
  const open = (q.data?.bills ?? []).filter((b) => b.status === "PENDING" || b.status === "SETTLING");
  const row = (label: string, v: number | null | undefined, strong?: boolean) => (
    <div className={cn("flex items-center justify-between gap-3 py-1.5 text-sm", strong && "border-t border-[#EEF0F3] pt-2.5 font-bold")}>
      <span className="text-[#4B5563]">{label}</span>
      <span className={cn("tabular-nums", strong && (v ?? 0) > 0 ? "text-[#B91C1C]" : "text-[#111827]")}>{inr(v)}</span>
    </div>
  );
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Overflow Amount" description={scope} className="max-w-2xl">
      {q.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : q.isError || !x ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the excess details" />
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#EEF0F3] p-3">
            {row("Issued Amount", x.issued)}
            {row("Outstanding Suspense", x.outstanding)}
            {row("Settled Amount", x.settled)}
            {row(`Active submitted bills (${x.submittedBillsCount})`, x.submittedBillsAmount)}
            {row("Returned Amount", x.returned)}
            {row("Total recognised expense", x.recognizedExpense)}
            {row("Overflow Amount", x.excessAmount, true)}
          </div>
          <p className="text-xs text-[#6B7280]">Excess = settled + active submitted bills above the issued cash (less returned cash), per person; calculated by the server, the same figure the recce app shows.</p>
          {x.people.length > 1 && (
            <div className="text-sm">
              <p className="mb-1 font-semibold text-[#111827]">By person</p>
              {x.people.map((p) => <div key={p.userId} className="flex justify-between py-0.5"><span>{p.name ?? "-"}</span><span className="tabular-nums text-[#B91C1C]">{inr(p.excessAmount)}</span></div>)}
            </div>
          )}
          <div>
            <p className="mb-2 text-sm font-semibold text-[#111827]">Bills counted ({open.length})</p>
            {open.length === 0 ? (
              <p className="text-sm text-[#6B7280]">No bills waiting for review.</p>
            ) : (
              <ul className="max-h-64 divide-y divide-[#F3F4F6] overflow-auto rounded-xl border border-[#EEF0F3]">
                {open.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0"><span className="font-semibold">{b.billNo}</span> <span className="text-[#6B7280]">· {b.user?.name ?? "-"} · {fmtAt(b.lastSubmittedAt ?? b.submittedAt)}</span></span>
                    <span className="flex shrink-0 items-center gap-2"><BillStatus bill={b} /><span className="tabular-nums font-semibold">{inr(b.amount)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/**
 * 2027-01-01: Total / Verified / Not verified / Rejected of the bills in the list (same filters as the list), so the user sees at a
 * glance how much is claimed and how much is still to verify. Verified = verified by Operations, with the Head / CMD, or settled.
 */
function BillTotals({ bills }: { bills: RecceBill[] }) {
  const sum = (list: RecceBill[]) => ({ count: list.length, amount: list.reduce((n, b) => n + (b.amount ?? 0), 0) });
  const rejected = bills.filter((b) => b.status === "REJECTED");
  const notVerified = bills.filter((b) => b.status === "PENDING" && (b.stage ?? "OPS") === "OPS" && !b.verified);
  const verified = bills.filter((b) => b.status !== "REJECTED" && !notVerified.includes(b));
  const cells: { label: string; hint: string; v: { count: number; amount: number }; icon: LucideIcon; tone: string; bg: string }[] = [
    { label: "Total bills", hint: "All bills in this list", v: sum(bills), icon: ReceiptIndianRupee, tone: "#102449", bg: "#EEF2FF" },
    { label: "Verified", hint: "Verified, with Head / CMD or settled", v: sum(verified), icon: CheckCircle2, tone: "#047857", bg: "#ECFDF5" },
    { label: "Not verified", hint: "Waiting for Operations to verify", v: sum(notVerified), icon: Clock3, tone: "#B45309", bg: "#FFFBEB" },
    { label: "Rejected", hint: "Not counted in any amount", v: sum(rejected), icon: XCircle, tone: "#B42318", bg: "#FEF3F2" },
  ];
  return (
    <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Bill totals">
      {cells.map(({ label, hint, v, icon: Icon, tone, bg }) => (
        <div key={label} className="flex items-center gap-3 rounded-xl border border-[#EEF0F3] bg-white px-3 py-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: bg, color: tone }}><Icon className="size-4" aria-hidden /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-[#4B5563]">{label} <span className="font-normal text-[#6B7280]">· {v.count} bill{v.count === 1 ? "" : "s"}</span></span>
            <span className="block text-lg font-bold tabular-nums" style={{ color: tone }}>{inr(v.amount)}</span>
            <span className="block truncate text-[11px] text-[#6B7280]">{hint}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

const kindOf = (f: BillFile): "image" | "pdf" | "audio" | "other" => {
  const m = f.mimeType ?? "";
  if (m.startsWith("image/")) return "image";
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("audio/") || f.kind === "audio") return "audio";
  return "other";
};

/** Opens one bill file through the authorised route; nothing is fetched until the reviewer clicks it. */
export function FileViewer({ billId, file, onClose, fetcher = fetchBillFile }: { billId: string; file: BillFile; onClose: () => void; fetcher?: typeof fetchBillFile }) {
  const { url, failed, loading } = useBillFileUrl(billId, file.id, true, fetcher);
  const kind = kindOf(file);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={file.name} className="max-w-3xl">
      <div className="grid min-h-48 place-items-center">
        {loading ? (
          <Skeleton className="h-72 w-full rounded-xl" />
        ) : failed || !url ? (
          <p className="text-sm text-[#B42318]">Could not open this file.</p>
        ) : kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- blob URL from the authorised route; next/image cannot optimise it.
          <img src={url} alt={file.name} className="max-h-[70vh] w-auto rounded-lg object-contain" />
        ) : kind === "pdf" ? (
          <iframe src={url} title={file.name} className="h-[70vh] w-full rounded-lg border border-[#EEF0F3]" />
        ) : kind === "audio" ? (
          <audio src={url} controls autoPlay className="w-full" />
        ) : (
          <a href={url} download={file.name} className="text-sm font-semibold text-[#2563EB] underline">Download {file.name}</a>
        )}
      </div>
    </Modal>
  );
}

export function FileChips({ bill, files, onOpen }: { bill: RecceBill; files: BillFile[]; onOpen: (f: BillFile) => void }) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => {
        const k = kindOf(f);
        const Icon = k === "image" ? ImageIcon : k === "audio" ? Mic : FileText;
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => onOpen(f)}
            className="inline-flex max-w-56 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6]"
            aria-label={`Open ${f.name} of ${bill.billNo}`}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{f.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export function BillHistory({ bill, onOpen }: { bill: RecceBill; onOpen: (f: BillFile) => void }) {
  return (
    <div className="mt-3 grid gap-3 rounded-xl border border-[#EEF0F3] bg-[#F9FAFB] p-3 lg:grid-cols-2">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Versions</p>
        <ol className="space-y-2">
          {[...bill.versions].reverse().map((v) => (
            <li key={v.version} className="rounded-lg border border-[#EEF0F3] bg-white p-2.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-[#111827]">V{v.version}{v.version === bill.currentVersion ? " (current)" : ""}</b>
                <span className="tabular-nums font-semibold text-[#111827]">{inr(v.amount)}</span>
              </div>
              <p className="text-xs text-[#6B7280]">{fmtAt(v.submittedAt)}</p>
              {v.description && <p className="mt-1 whitespace-pre-wrap text-[#374151]">{v.description}</p>}
              <div className="mt-1.5"><FileChips bill={bill} files={[...v.files, ...v.voice]} onOpen={onOpen} /></div>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Activity</p>
        <ol className="space-y-1.5">
          {[...bill.events].reverse().map((e, i) => (
            <li key={`${e.at}-${i}`} className="text-sm text-[#374151]">
              <b>{ACTION_LABEL[e.action] ?? e.action}</b>
              {e.version != null ? ` · V${e.version}` : ""}
              {e.fromAmount != null && e.amount != null ? ` · ${inr(e.fromAmount)} → ${inr(e.amount)}` : e.amount != null ? ` · ${inr(e.amount)}` : ""}
              {e.by ? ` · ${e.by}` : ""}
              <span className="block text-xs text-[#6B7280]">{fmtAt(e.at)}</span>
              {e.reason && <span className="block whitespace-pre-wrap text-xs text-[#B42318]">Reason: {e.reason}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function BillCard({ bill, onApprove, onReject, onOpen, onUnverify, selectable, selected, onSelect, locked }: { /** 2027-01-01: in an excess return mail: no reject / undo verify. */ locked?: boolean; bill: RecceBill; onApprove: () => void; onReject: () => void; onOpen: (f: BillFile) => void; onUnverify?: () => void; /** 2026-12-29: a bill Operations can still verify can be picked for "Verify selected". */ selectable?: boolean; selected?: boolean; onSelect?: (v: boolean) => void }) {
  const [history, setHistory] = useState(false);
  return (
    <li className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {selectable && <input type="checkbox" className="size-4 cursor-pointer accent-[#16A34A]" checked={!!selected} onChange={(e) => onSelect?.(e.target.checked)} aria-label={`Select ${bill.billNo}`} />}
            <b className="text-[#111827]">{bill.billNo}</b>
            <BillStatus bill={bill} />
            {bill.currentVersion > 1 && <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#374151]">V{bill.currentVersion}</span>}
            {locked && <ExcessLockTag />}
          </div>
          <p className="text-sm text-[#4B5563]">
            {bill.user.name ?? "In-house staff"} · Submitted {fmtAt(bill.submittedAt)}
            {bill.currentVersion > 1 ? ` · Last change ${fmtAt(bill.lastSubmittedAt)}` : ""}
          </p>
          {bill.description ? <p className="whitespace-pre-wrap text-sm text-[#111827]">{bill.description}</p> : <p className="text-sm italic text-[#9CA3AF]">No description</p>}
          <FileChips bill={bill} files={[...bill.files, ...bill.voice]} onOpen={onOpen} />
          {bill.overflow && <OverflowTag o={bill.overflow} />}
          {bill.status !== "REJECTED" && <AmountCut claimed={bill.claimedAmount} approved={bill.amount} />}
          {bill.status === "REJECTED" && bill.rejection && (
            <p className="rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318]">
              Rejected{bill.rejection.stage === "HEAD" ? " (Operation Head)" : bill.rejection.stage === "CMD" ? " (CMD)" : ""} by {bill.rejection.by ?? "Recce Operations"} on {fmtAt(bill.rejection.at)}: <span className="whitespace-pre-wrap">{bill.rejection.reason}</span>
            </p>
          )}
          {bill.status === "SETTLED" && bill.approval && (
            <p className="text-sm text-[#047857]">
              Approved by {bill.approval.by ?? "Recce Operations"} on {fmtAt(bill.approval.at)} · settled to suspense{bill.settlementRef ? ` (${bill.settlementRef})` : ""}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-row items-center gap-2 md:flex-col md:items-end">
          <p className="text-right">
            {bill.claimedAmount != null && bill.claimedAmount > bill.amount && <s className="block text-sm tabular-nums text-[#9CA3AF]">{inr(bill.claimedAmount)}</s>}
            <span className="text-xl font-bold tabular-nums text-[#111827]">{inr(bill.amount)}</span>
          </p>
          {bill.status === "PENDING" && (bill.stage ?? "OPS") === "OPS" && !locked && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" onClick={onReject}>
                <XCircle className="size-4" aria-hidden />Reject
              </Button>
              {bill.verified ? (
                <Button size="sm" variant="outline" onClick={onUnverify}>Undo verify</Button>
              ) : (
                <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" onClick={onApprove}>
                  <CheckCircle2 className="size-4" aria-hidden />Verify
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <button type="button" onClick={() => setHistory((h) => !h)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]" aria-expanded={history}>
        <History className="size-3.5" aria-hidden />History ({bill.versions.length} version{bill.versions.length === 1 ? "" : "s"})
        <ChevronDown className={cn("size-3.5 transition-transform", history && "rotate-180")} aria-hidden />
      </button>
      {history && <BillHistory bill={bill} onOpen={onOpen} />}
    </li>
  );
}

const REASON_MIN = 5;
const REASON_MAX = 500;

/**
 * 2026-12-19: "Release pending amount": each person's balance, less the overflow already approved above the first release.
 * Ready only when the first release is covered by approved bills and no bill of the person is waiting (the backend checks again).
 */
/** 2026-12-20: "Release overflow amount": CMD-approved overflow above the allocation, person by person; Approve marks it paid. CMD page only (2026-12-21). */
export function OverflowReleaseModal({ projectId, rows, onClose }: { projectId: string; rows: OverflowPayout[]; onClose: () => void }) {
  const toast = useToast();
  const release = useReleaseOverflow();
  const [confirm, setConfirm] = useState<OverflowPayout | null>(null);
  const go = () => confirm && release.mutate({ projectId, userId: confirm.userId }, {
    onSuccess: (r) => { toast(`Overflow ${inr(r.released)} released to ${confirm.name ?? "the person"} (${r.bills.join(", ")}).${r.mail.sent ? ` Mail sent to Accounts (${r.mail.requestId}).` : ` Mail to Accounts failed${r.mail.error ? `: ${r.mail.error}` : ""}. Resend it from Mail history.`}`, r.mail.sent ? undefined : "error"); setConfirm(null); if (rows.length <= 1) onClose(); },
    onError: (e) => { toast(errorMessage(e), "error"); setConfirm(null); },
  });
  const line = (label: string, v: number, strong?: boolean, color?: string) => (
    <div className="flex justify-between gap-3 text-sm"><span className="text-[#4B5563]">{label}</span><span className={cn("tabular-nums", strong && "font-bold")} style={color ? { color } : undefined}>{inr(v)}</span></div>
  );
  return (
    <Modal open onOpenChange={(o) => !o && !release.isPending && onClose()} title="Release overflow amount" description="Overflow above each person's allocation, approved by CMD. Approve releases it to the person." className="max-w-2xl"
      footer={<Button variant="outline" onClick={onClose} disabled={release.isPending}>Cancel</Button>}>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.userId} className="rounded-xl border border-[#EEF0F3] p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <b className="text-[#111827]">{r.name ?? "In-house staff"}</b>
              <span className="text-xs text-[#6B7280]">{r.bills.length} item{r.bills.length === 1 ? "" : "s"} with overflow{r.bills.some((b) => b.petrol) ? " (incl. petrol claim)" : ""}</span>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 sm:gap-x-6">
              {line("Total allocation", r.allocation)}
              {line("Issued", r.issued)}
              {line(`Approved bills (${r.approvedCount})`, r.approvedBills, false, "#047857")}
              {line("Overflow approved by CMD", r.overflow, true, "#B42318")}
            </div>
            <ul className="mt-2 divide-y divide-[#F3F4F6] rounded-lg bg-[#F8FAFC] px-3 text-xs">
              {r.bills.map((b) => (
                <li key={b.id} className="flex justify-between py-1.5"><span className="font-medium text-navy">{b.billNo} · bill {inr(b.amount)}</span><span className="font-semibold tabular-nums text-[#B42318]">{inr(b.overflow)}</span></li>
              ))}
            </ul>
            <div className="mt-2 flex justify-end">
              <Button size="sm" className="bg-[#DC2626] text-white hover:bg-[#B91C1C]" onClick={() => setConfirm(r)}>
                <CheckCircle2 className="size-4" aria-hidden />Approve & release {inr(r.overflow)}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && !release.isPending && setConfirm(null)}
        title={`Release overflow ${inr(confirm?.overflow ?? 0)} to ${confirm?.name ?? "this person"}?`}
        description={confirm ? `Above the allocation ${inr(confirm.allocation)}, approved by CMD on ${confirm.bills.length} bill(s). It is marked released (Released overflow); Accounts' answer shows on it.` : undefined}
        confirmLabel="Approve & release"
        loading={release.isPending}
        onConfirm={go}
      />
    </Modal>
  );
}

function ReleaseModal({ rows, onClose }: { rows: PendingRelease[]; onClose: () => void }) {
  const toast = useToast();
  const release = useReleaseBalance();
  const [confirm, setConfirm] = useState<PendingRelease | null>(null);
  // 2026-12-21: each location is released on its own; Operations may release one, or every ready location at once.
  const readyRows = rows.filter((r) => r.ready);
  const [confirmAll, setConfirmAll] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const goAll = async () => {
    setAllBusy(true);
    let done = 0; let paid = 0; const failed: string[] = [];
    for (const r of readyRows) {
      try { const out = await release.mutateAsync(r.id); done += 1; paid += out.released; }
      catch (e) { failed.push(`${r.name ?? "Person"} (${r.area}): ${errorMessage(e)}`); }
    }
    setAllBusy(false); setConfirmAll(false);
    if (done) toast(`${done} location(s) released · ${inr(paid)}.`);
    if (failed.length) toast(`Not released: ${failed.join("; ")}`, "error");
  };
  const line = (label: string, v: number, strong?: boolean, color?: string) => (
    <div className="flex justify-between gap-3 text-sm"><span className="text-[#4B5563]">{label}</span><span className={cn("tabular-nums", strong && "font-bold")} style={color ? { color } : undefined}>{inr(v)}</span></div>
  );
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Release pending amount" description="The balance of each person's allocation. Overflow the person already spent above the first release is paid back in it." className="max-w-2xl">
      {readyRows.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2">
          <span className="text-sm text-[#065F46]">{readyRows.length} locations are ready. Release one by one below, or all of them now.</span>
          <Button size="sm" className="bg-[#0D9488] text-white hover:bg-[#0F766E]" loading={allBusy} onClick={() => setConfirmAll(true)}>
            <CheckCircle2 className="size-4" aria-hidden />Release all ready ({readyRows.length} · {inr(readyRows.reduce((a, r) => a + r.net, 0))})
          </Button>
        </div>
      )}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-xl border border-[#EEF0F3] p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <b className="text-[#111827]">{r.name ?? "In-house staff"}</b>
              <span className="text-xs text-[#6B7280]">{r.area}</span>
              <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-xs font-semibold", r.ready ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#FFFBEB] text-[#B45309]")}>
                {r.ready ? "Ready to release" : r.openBills ? `${r.openBills} bill(s) still waiting approval` : `${inr(r.needMore)} more approved bills needed for this location`}
              </span>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 sm:gap-x-6">
              {line("Total allocation", r.allocation)}
              {line("First release (issued)", r.firstRelease)}
              {line("Approved bills / returns", r.approvedUsed)}
              {line("Pending balance", r.balance)}
              {r.adjust > 0 && line("Of it: overflow already spent (paid back)", r.adjust, false, "#B45309")}
              {line("Release now", r.net, true, "#0F766E")}
            </div>
            <div className="mt-2 flex justify-end">
              <Button size="sm" className="bg-[#0D9488] text-white hover:bg-[#0F766E]" disabled={!r.ready} onClick={() => setConfirm(r)}>
                <CheckCircle2 className="size-4" aria-hidden />Approve & release {inr(r.net)}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {/* 2026-12-28: Approve & release opens the reply to Accounts (in the CMD approval mail thread). */}
      {confirm && <ReleaseReplyModal row={confirm} onClose={() => setConfirm(null)} />}
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={(o) => !o && !allBusy && setConfirmAll(false)}
        title={`Release ${readyRows.length} locations · ${inr(readyRows.reduce((a, r) => a + r.net, 0))}?`}
        description={readyRows.map((r) => `${r.name ?? "Person"} · ${r.area}: ${inr(r.net)}`).join("; ") + ". Each location is released with its own Accounts mail."}
        confirmLabel="Release all"
        loading={allBusy}
        onConfirm={() => void goAll()}
      />
    </Modal>
  );
}

const istTime = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "-");

/** 2026-12-28: "Approve & release" = a plain reply to Accounts in the person's CMD approval mail thread; the text is filled in and can be changed. */
function ReleaseReplyModal({ row, onClose }: { row: PendingRelease; onClose: () => void }) {
  const toast = useToast();
  const release = useReleaseBalance();
  const draft = useBalanceReplyDraft(row.id);
  const [text, setText] = useState<string | null>(null);
  const d = draft.data;
  const message = text ?? d?.message ?? "";
  const send = () => release.mutate({ id: row.id, message: message.trim() }, {
    onSuccess: (r) => {
      toast(`${inr(r.released)} released to ${row.name ?? "the person"}${r.mail.error ? `. Reply not sent: ${r.mail.error}. Resend it from Accounts Payment.` : r.mail.sent ? " · reply sent to Accounts." : "."}`, r.mail.error ? "error" : undefined);
      onClose();
    },
    onError: (e) => toast(errorMessage(e), "error"),
  });
  const field = (k: string, v: ReactNode) => <div className="grid grid-cols-[6rem_1fr] gap-2 py-1.5 text-sm"><span className="text-[#6B7280]">{k}</span><span className="min-w-0 break-words text-[#111827]">{v}</span></div>;
  return (
    <Modal open onOpenChange={(o) => !o && !release.isPending && onClose()} title={`Reply to Accounts · release ${inr(row.net)}`} description={`${row.name ?? "In-house staff"} · ${row.area}`} className="max-w-2xl"
      footer={<>
        <Button variant="outline" disabled={release.isPending} onClick={onClose}>Cancel</Button>
        <Button className="bg-[#0D9488] text-white hover:bg-[#0F766E]" loading={release.isPending} disabled={!d || !d.to.length || !message.trim()} onClick={send}><Send className="size-4" aria-hidden />Approve, release & send</Button>
      </>}>
      {draft.isPending ? <Skeleton className="h-72 rounded-xl" />
        : draft.isError || !d ? <ErrorState error={draft.error} onRetry={() => draft.refetch()} title="Could not prepare the reply" />
        : (
          <div className="space-y-3">
            <div className="divide-y divide-[#EEF0F3] rounded-xl border border-[#EEF0F3] px-3">
              {field("To", d.to.length ? d.to.join(", ") : <span className="text-loss">No recipient set. Add it in In-house allowance › Mail recipients.</span>)}
              {d.cc.length > 0 && field("Cc", d.cc.join(", "))}
              {field("Subject", d.subject)}
              {field("Replying to", d.thread ? `CMD approval mail · ${istTime(d.thread.sentAt)} · ${d.thread.requestId}` : <span className="text-[#B45309]">The CMD approval mail thread was not found: this goes as a new mail.</span>)}
            </div>
            <label className="block text-sm font-medium text-[#374151]">Message
              <Textarea className="mt-1" rows={13} maxLength={5000} value={message} onChange={(e) => setText(e.target.value)} aria-label="Reply message" />
            </label>
            <p className="text-xs text-[#6B7280]">Sent as plain text. The Request ID is added at the end, so Accounts&apos; reply is matched to this release.</p>
          </div>
        )}
    </Modal>
  );
}

/**
 * 2026-12-23: travel mode of the person(s), from the mobile app's session modes (travel records).
 * Bike = BIKE / WITH_BIKE / BOTH or any bike journey; Bus = PUBLIC_TRANSPORT / WITHOUT_BIKE / BOTH.
 */
const BIKE_MODES = ["BIKE", "WITH_BIKE", "BOTH"];
const BUS_MODES = ["PUBLIC_TRANSPORT", "WITHOUT_BIKE", "BOTH"];
export function travelOf(rows: PetrolClaim[]) {
  const modes = rows.flatMap((r) => [r.mode, ...r.sessions.map((s) => s.mode)]);
  const bike = rows.some((r) => r.journeys.length > 0) || modes.some((m) => BIKE_MODES.includes(m));
  const bus = modes.some((m) => BUS_MODES.includes(m));
  return { bike, bus, label: bike && bus ? "Bus + Bike" : bike ? "Bike Only" : bus ? "Bus Only" : null };
}

/** 2026-12-24: the selected person's travel mode, beside the In-house person dropdown (data from the recce app sessions). */
export function TravelModeTag({ t, loading, small }: { t: ReturnType<typeof travelOf>; loading?: boolean; small?: boolean }) {
  const known = !loading && !!t.label;
  return (
    <span title="Travel mode from the recce app sessions" aria-label={`Travel mode: ${loading ? "checking" : t.label ?? "Not specified"}`}
      className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-lg border font-semibold", small ? "mt-1 px-2 py-0.5 text-[10px]" : "h-10 px-3 text-sm",
        known ? "border-[#C4B5FD] bg-[#F5F3FF] text-[#5B21B6]" : "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280]")}>
      {known && t.bus && <Bus className={small ? "size-3" : "size-4"} style={{ color: "#0D9488" }} aria-hidden />}
      {known && t.bike && <Bike className={small ? "size-3" : "size-4"} style={{ color: "#7C3AED" }} aria-hidden />}
      {loading ? "Checking…" : t.label ?? "Not specified"}
    </span>
  );
}

export type BillsTab = "bills" | "breakdown" | "petrol" | "returns" | "payments";

/** Recce Bills tab of /recce-tracking: in-house daily bills of the selected project, approve (= settle) or reject each one. */
export function RecceBillsPanel({ projectId }: { projectId: string }) {
  const toast = useToast();
  // Starts on the bills waiting for a decision; "" = every status (2026-12-18).
  const [status, setStatus] = useState<BillStatusFilter | "">(""); // 2026-12-21: default All status
  const [userId, setUserId] = useState("");
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const q = useRecceBills(projectId, { status: status || undefined, userId: userId || undefined, ...rangeParams(range) });
  const approve = useApproveBill();
  const verifyMany = useVerifyBills();
  const unverify = useUnverifyBill();
  const move = useMoveToHead();
  const [moving, setMoving] = useState(false);
  const reject = useRejectBill();
  const [rejecting, setRejecting] = useState<RecceBill | null>(null);
  const [reason, setReason] = useState("");
  const [viewing, setViewing] = useState<{ billId: string; file: BillFile } | null>(null);
  const [excessOpen, setExcessOpen] = useState(false);
  // 2027-01-01: excess return mail to Accounts (one person each), after the bills and the return are verified.
  const excess = useExcessReturns(projectId);
  const [returnMailOpen, setReturnMailOpen] = useState(false);
  const lockedBills = new Set(excess.data?.lockedBillIds ?? []);
  // 2026-12-19: bills inside the released cash vs overflow bills; the pending release modal.
  const [releaseOpen, setReleaseOpen] = useState(false);
  const d = q.data;
  const people = d?.people ?? [];
  const money = d?.suspense?.scope === "PERSON" ? people.find((p) => p.id === userId)?.name ?? "Selected person" : "This project · all in-house staff";
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;

  // 2026-12-16: Verify (stays with Operations) -> "Move to Operation Head" sends every verified bill together.
  // 2026-12-24 part approval: Verify opens the amount box (unchanged = full amount; lower = the rest rejected, reason required).
  const [verifying, setVerifying] = useState<RecceBill | null>(null);
  const doVerify = (b: RecceBill, amount?: number, why?: string) => approve.mutate({ id: b.id, expectedVersion: b.currentVersion, amount, reason: why }, { onSuccess: (x) => { toast(`${x.billNo} verified${x.cutAmount ? ` · ${inr(x.amount)} approved, ${inr(x.cutAmount)} rejected` : ""}.`); setVerifying(null); }, onError: (e) => toast(errorMessage(e), "error") });
  const toVerify = (q.data?.bills ?? []).filter((b) => b.status === "PENDING" && (b.stage ?? "OPS") === "OPS" && !b.verified);
  // 2026-12-29: Operations pick the bills to verify (full amount); a bill no longer in the list drops out of the pick by itself.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [askVerify, setAskVerify] = useState(false);
  const pickedBills = toVerify.filter((b) => picked[b.id]);
  const pickedAmount = pickedBills.reduce((n, b) => n + b.amount, 0);
  const allPicked = toVerify.length > 0 && pickedBills.length === toVerify.length;
  const pickAll = (on: boolean) => setPicked(on ? Object.fromEntries(toVerify.map((b) => [b.id, true])) : {});
  const doVerifySelected = () => verifyMany.mutate(pickedBills.map((b) => ({ id: b.id, expectedVersion: b.currentVersion })), {
    onSuccess: (r) => { toast(`${r.verified} bill(s) verified${r.skipped.length ? `; ${r.skipped.length} skipped (${r.skipped[0]!.reason})` : ""}`, r.skipped.length ? "error" : undefined); setPicked({}); setAskVerify(false); },
    onError: (e) => { toast(errorMessage(e), "error"); setAskVerify(false); },
  });
  const ready = q.data?.summary.verified;
  const doMove = () => move.mutate({ projectId, ...(userId ? { userId } : {}) }, {
    onSuccess: (r) => { toast(`${r.moved} bill(s) · ${inr(r.amount)} moved to the Operation Head.`); setMoving(false); },
    onError: (e) => { toast(errorMessage(e), "error"); setMoving(false); },
  });
  const doReject = () => {
    if (!rejecting || !reasonOk) return;
    reject.mutate(
      { id: rejecting.id, expectedVersion: rejecting.currentVersion, reason: reason.trim() },
      {
        onSuccess: (b) => { toast(`${b.billNo} rejected.`); setRejecting(null); setReason(""); },
        onError: (e) => toast(errorMessage(e), "error"),
      },
    );
  };

  // 2026-12-19: Bills / Overflow tabs removed; every bill in one list, the breakdown explains the split.
  const shownBills = d?.bills ?? [];
  // 2026-12-23 (Stage A): one tab row Bills | Breakdown | Petrol Claim (bike / bike + bus only) | Return Amount (only once a return exists).
  const [tab, setTab] = useState<BillsTab>("bills");
  const petrol = usePetrolClaims(projectId, { userId: userId || undefined });
  const ret = useRecceReturns(projectId, { userId: userId || undefined });
  const travel = travelOf(petrol.data?.rows ?? []);
  // While the new person's rows load, the previous person's are kept: show "Checking…" instead of a stale mode.
  const travelLoading = petrol.isPending || petrol.isPlaceholderData;
  const rs = ret.data?.summary;
  const showPetrol = travel.bike;
  const showReturns = (rs?.total.count ?? 0) > 0;
  const active: BillsTab = (tab === "petrol" && !showPetrol) || (tab === "returns" && !showReturns) ? "bills" : tab;
  const onBills = active === "bills" || active === "breakdown";
  // Petrol amount by claim status (backend amounts per record; verified uses the verified amount when sent).
  const pa = petrol.data?.summary.approval;
  const ps = petrol.data?.summary.settlement;
  const petrolBy = (st: string[]) => (petrol.data?.rows ?? []).filter((r) => st.includes(r.status))
    .reduce((n, r) => n + (r.status === "VERIFIED" ? r.review?.verifiedAmount ?? r.totals.amount : r.totals.amount), 0);
  // 2026-12-24 part approval: the cut part of petrol claims not rejected.
  const petrolCut = (petrol.data?.rows ?? []).filter((r) => r.status !== "REJECTED").reduce((n, r) => n + (r.review?.cutAmount ?? 0), 0);
  // Pending petrol preview: cash in hand first, then pending release, the rest is the amount to pay.
  const petrolPending = petrolBy(["PENDING_VERIFICATION", "CORRECTION_REQUIRED", "INCOMPLETE_TRAVEL"]) + (pa?.HEAD.amount ?? 0) + (pa?.CMD.amount ?? 0);
  const petrolFromCash = Math.min(petrolPending, Math.max(0, d?.suspense?.outstanding ?? 0));
  const petrolFromRelease = Math.min(petrolPending - petrolFromCash, Math.max(0, d?.money?.pendingRelease ?? 0));
  const petrolToPay = Math.max(0, petrolPending - petrolFromCash - petrolFromRelease);

  if (q.isPending) return <div className="space-y-3"><div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div><Skeleton className="h-48 rounded-2xl" /></div>;
  if (q.isError || !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the recce bills" />;

  return (
    <div className="space-y-4">
      {/* 2026-12-23 order: allocation, first release, pending release, cash in hand; bills, approved, petrol, returned; overflow, paid overflow, rejected. Backend figures. */}
      {/* 2026-12-23 (Stage B): the cards are now one money mind map. Petrol only for bike / bike + bus, Return only once submitted. */}
      <MoneyMap
        key={userId || "all"}
        allocation={d.money?.allocation}
        scope={money}
        badge={userId ? <TravelModeTag t={travel} loading={travelLoading} small /> : undefined}
        branches={[
          { key: "release", title: "Release", side: "left", color: "#2563EB", icon: Banknote, total: d.suspense?.issued, totalLabel: "First release issued", leaves: [
            { key: "first", label: "First Release (Issued)", amount: d.suspense?.issued },
            { key: "pending", label: "Pending Release", amount: d.money?.pendingRelease, sub: d.money?.overflow.adjustPending ? `Includes overflow ${inr(d.money.overflow.adjustPending)} to pay back` : d.releases?.length ? `${d.releases.filter((r) => r.ready).length}/${d.releases.length} ready to release` : undefined, onClick: d.releases?.length ? () => setReleaseOpen(true) : undefined },
            { key: "cash", label: "Cash in Hand", amount: d.suspense?.outstanding, sub: "Issued − settled − returned" },
          ] },
          { key: "bills", title: "Bills", side: "left", color: "#F59E0B", icon: ReceiptIndianRupee, total: d.summary.submittedBillsAmount, totalLabel: `${d.summary.submittedBillsCount} submitted bill${d.summary.submittedBillsCount === 1 ? "" : "s"}`, leaves: [
            { key: "sub", label: "Submitted Bills", amount: d.summary.submittedBillsAmount, sub: `${d.summary.submittedBillsCount} bill${d.summary.submittedBillsCount === 1 ? "" : "s"}`, onClick: () => { setTab("bills"); setStatus("PENDING"); } },
            { key: "ok", label: "Approved Amount", amount: (d.summary.approved ?? d.summary.settled).amount, sub: `${(d.summary.approved ?? d.summary.settled).count} bills`, onClick: () => { setTab("bills"); setStatus("SETTLED"); } },
            { key: "rej", label: "Rejected Amount", amount: d.summary.rejected.amount, sub: `${d.summary.rejected.count} bills${d.summary.rejected.partCut?.amount ? ` · incl. part cut ${inr(d.summary.rejected.partCut.amount)}` : ""}`, alert: true, onClick: () => { setTab("bills"); setStatus(d.summary.rejected.partCut?.count ? "" : "REJECTED"); } },
          ] },
          ...(showPetrol && petrol.data ? [{ key: "petrol", title: "Petrol Claim", side: "right" as const, color: "#7C3AED", icon: Fuel, total: petrol.data.summary.odometerAmount, totalLabel: `${petrol.data.summary.odometerDistanceKm} km × ${inr(petrol.data.ratePerKm)}/km`, leaves: [
            { key: "pp", label: "Petrol Claim Pending", amount: petrolBy(["PENDING_VERIFICATION", "CORRECTION_REQUIRED", "INCOMPLETE_TRAVEL"]) + (pa?.HEAD.amount ?? 0) + (pa?.CMD.amount ?? 0), sub: pa && (pa.HEAD.count || pa.CMD.count) ? `With Operation Head ${inr(pa.HEAD.amount)} · with CMD ${inr(pa.CMD.amount)}` : "Waiting Operations verification", onClick: () => setTab("petrol") },
            // 2026-12-24: easy view of the pending petrol — first from cash in hand, then pending release, rest to pay (preview; backend splits at CMD approval).
            ...(userId && petrolPending > 0 ? [{ key: "ppay", label: "Petrol to Pay", amount: petrolToPay, alert: petrolToPay > 0, sub: `${inr(petrolPending)} − cash in hand ${inr(petrolFromCash)}${petrolFromRelease ? ` − release ${inr(petrolFromRelease)}` : ""}`, onClick: () => setTab("petrol") }] : []),
            // 2026-12-24 (Stage E): CMD-approved petrol, paid from the allocation (cash held / pending release) or as petrol overflow.
            { key: "pv", label: "Petrol from Allocation", amount: ps?.fromAllocation ?? 0, sub: `${pa?.APPROVED.count ?? 0} claim(s) CMD approved`, onClick: () => setTab("petrol") },
            { key: "po", label: "Petrol Overflow", amount: (ps?.overflowWaiting ?? 0) + (ps?.overflowPaid ?? 0), alert: true, sub: ps?.overflowWaiting ? `Waiting CMD release ${inr(ps.overflowWaiting)}` : ps?.overflowPaid ? "Paid to the person" : "Above the allocation", onClick: () => setTab("petrol") },
            { key: "pr", label: "Petrol Rejected", amount: petrolBy(["REJECTED"]) + petrolCut, sub: petrolCut ? `incl. part cut ${inr(petrolCut)}` : undefined, alert: true, onClick: () => setTab("petrol") },
          ] }] : []),
          ...(showReturns && rs ? [{ key: "return", title: "Return Amount", side: "right" as const, color: "#16A34A", icon: Undo2, total: rs.total.amount, totalLabel: `${rs.total.count} return${rs.total.count === 1 ? "" : "s"} submitted`, leaves: [
            { key: "rp", label: "Pending Return", amount: rs.pending.amount, sub: `${rs.pending.count} · Operations to verify`, onClick: () => setTab("returns") },
            { key: "rd", label: "Returned Amount", amount: d.suspense?.returned ?? rs.returned.amount, sub: "Cash returned to the company", onClick: () => setTab("returns") },
            { key: "rr", label: "Rejected Return", amount: rs.rejected.amount, sub: `${rs.rejected.count} return${rs.rejected.count === 1 ? "" : "s"}`, alert: true, onClick: () => setTab("returns") },
          ] }] : []),
          { key: "overflow", title: "Overflow", side: "right", color: "#DC2626", icon: AlertTriangle, total: (d.suspense?.excess?.excessAmount ?? 0) + (d.money?.petrol?.pay ?? 0), totalLabel: d.money?.petrol?.pay ? "Bills + petrol overflow" : "Above the issued cash", leaves: [
            ...(d.money?.petrol && (d.money.petrol.pay > 0) ? [{ key: "pov", label: "Petrol Overflow", amount: d.money.petrol.pay, alert: true, sub: d.money.petrol.paid >= d.money.petrol.pay ? "Paid to the person" : "Waiting CMD release", onClick: () => setTab("petrol") }] : []),
            { key: "ov", label: "Overflow Amount", amount: d.suspense?.excess?.excessAmount, alert: true, sub: d.money?.overflow.waiting ? `Waiting approval ${inr(d.money.overflow.waiting)}` : undefined, onClick: d.suspense?.excess ? () => setExcessOpen(true) : undefined },
            // 2026-12-29: released by CMD; Accounts' answer on those mails shown under it (opens Accounts Payment).
            { key: "po", label: "Released Overflow", amount: d.money?.overflow.paid, alert: !!(d.overflowAccounts?.rejected || d.overflowAccounts?.failed), sub: accountsText(d.overflowAccounts) ?? (d.money?.overflow.payApproved ? `Approved, waiting release ${inr(d.money.overflow.payApproved)}` : "Released to the person"), onClick: d.overflowAccounts?.mails ? () => setTab("payments") : undefined },
          ] },
        ]}
      />
      {releaseOpen && d.releases && <ReleaseModal rows={d.releases} onClose={() => setReleaseOpen(false)} />}
      {returnMailOpen && excess.data && <ExcessReturnModal data={excess.data} people={excessPeople(excess.data, userId)} onClose={() => setReturnMailOpen(false)} />}
      {excessOpen && <ExcessModal projectId={projectId} userId={userId} scope={money} onClose={() => setExcessOpen(false)} />}

      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        {/* 2026-12-23: Status → In-house person → Submitted date → Reset. Status / date only filter the bills. */}
        <div className={cn("mb-4 grid gap-3 md:items-end", onBills ? "md:grid-cols-[minmax(0,12rem)_minmax(0,22rem)_minmax(0,1fr)_auto]" : "md:grid-cols-[minmax(0,22rem)_auto]")}>
          {onBills && (
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value as BillStatusFilter | "")} aria-label="Bill status">
              <option value="">All status</option>
              <option value="PENDING">All pending</option>
              <option value="TO_VERIFY">To verify</option>
              <option value="VERIFIED">Verified · not moved</option>
              <option value="WITH_HEAD">With Operation Head</option>
              <option value="WITH_CMD">With CMD</option>
              <option value="SETTLED">Approved · Settled</option>
              <option value="REJECTED_ABOVE">Rejected by Head / CMD</option>
              <option value="REJECTED">Rejected</option>
            </Select>
          </label>
          )}
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            In-house person
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <Select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="In-house person">
                  <option value="">Everyone</option>
                  {d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </span>
              {userId && <TravelModeTag t={travel} loading={travelLoading} />}
            </span>
          </label>
          {onBills && <DateRangeFilter label="Submitted date" value={range} onChange={setRange} />}
          {/* 2026-12-16: one click back to every bill (any date). 2026-12-23: also clears the person. */}
          <div>
            <Button variant="outline" disabled={status === "" && !range.from && !range.to && !userId} onClick={() => { setStatus(""); setRange(EMPTY_RANGE); setUserId(""); }}>
              <RotateCcw className="size-4" aria-hidden />Reset filters
            </Button>
          </div>
        </div>

        {/* 2026-12-23: Bills | Breakdown | Petrol Claim | Return Amount; bill actions only on the bill tabs. */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-xl bg-[#F3F4F6] p-1" role="tablist" aria-label="Bills, breakdown, petrol claim or return amount">
            {([
              ["bills", `Bills (${shownBills.length})`, ReceiptIndianRupee, true],
              ["breakdown", "Breakdown", FileText, true],
              ["petrol", "Petrol Claim", Fuel, showPetrol],
              ["returns", `Return Amount (${rs?.total.count ?? 0})`, Undo2, showReturns],
              // 2026-12-28: the allowance mails to Accounts (1st release, balance, overflow) with Accounts' answer (Paid / Rejected).
              ["payments", "Accounts Payment", MailCheck, true],
            ] as const).filter((t) => t[3]).map(([k, label, Icon]) => (
              <button key={k} type="button" role="tab" aria-selected={active === k} onClick={() => setTab(k)}
                className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold", active === k ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-white")}>
                <Icon className="size-4" aria-hidden />{label}
              </button>
            ))}
          </div>
          {active === "returns" && (
            <span className="ml-auto"><ExcessReturnButton count={excessPeople(excess.data, userId).length} onClick={() => setReturnMailOpen(true)} /></span>
          )}
          {onBills && (
          <span className="ml-auto flex flex-wrap gap-2">
            <ExcessReturnButton count={excessPeople(excess.data, userId).length} onClick={() => setReturnMailOpen(true)} />
            {!!d.releases?.length && (
              <Button size="sm" variant="outline" className="border-[#99F6E4] text-[#0F766E]" onClick={() => setReleaseOpen(true)}>
                <Hourglass className="size-4" aria-hidden />Release pending amount ({d.releases.filter((r) => r.ready).length}/{d.releases.length} ready)
              </Button>
            )}
            {!!d.payouts?.length && (
              // 2026-12-21: CMD releases the overflow from the CMD page; Operations only see that it is waiting.
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1.5 text-sm font-semibold text-[#B45309]" title={d.payouts.map((p) => `${p.name ?? "In-house staff"}: ${inr(p.overflow)}`).join(", ")}>
                <Clock3 className="size-4" aria-hidden />Overflow {inr(d.payouts.reduce((n, p) => n + p.overflow, 0))} · waiting for CMD release ({d.payouts.length})
              </span>
            )}
            {toVerify.length > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-sm font-medium text-navy">
                <input type="checkbox" className="size-4 accent-[#16A34A]" checked={allPicked} ref={(el) => { if (el) el.indeterminate = pickedBills.length > 0 && !allPicked; }} onChange={(e) => pickAll(e.target.checked)} aria-label="Select all bills to verify" />
                Select all ({toVerify.length})
              </label>
            )}
            <Button size="sm" variant="outline" disabled={!pickedBills.length} loading={verifyMany.isPending} onClick={() => setAskVerify(true)}><CheckCircle2 className="size-4" aria-hidden />Verify selected ({pickedBills.length}{pickedBills.length ? ` · ${inr(pickedAmount)}` : ""})</Button>
            <Button size="sm" className="bg-[#F97316] text-white hover:bg-[#EA580C]" disabled={!ready?.count} onClick={() => setMoving(true)}>Move to Operation Head ({ready?.count ?? 0} · {inr(ready?.amount ?? 0)})</Button>
          </span>
          )}
        </div>

        {active === "bills" && shownBills.length > 0 && <BillTotals bills={shownBills} />}
        {active === "payments" ? (
          <InhouseMailHistory key={`pay-${userId}`} source="ALL" projectId={projectId} userId={userId || undefined} allowResend={["BALANCE_RELEASE", "EXCESS_RETURN"]} full />
        ) : active === "petrol" ? (
          <PetrolClaimsPanel key={`pet-${userId}`} projectId={projectId} personId={userId} money={userId ? { cash: d.suspense?.outstanding ?? 0, pendingRelease: d.money?.pendingRelease ?? 0 } : undefined} />
        ) : active === "returns" ? (
          <RecceReturnsPanel key={`ret-${userId}`} projectId={projectId} personId={userId} />
        ) : active === "breakdown" ? (
          <ClaimBreakdown allocation={d.money?.allocation ?? 0} issued={d.suspense?.issued ?? 0} bills={shownBills} />
        ) : shownBills.length === 0 ? (
          <EmptyState icon={ReceiptIndianRupee} title="No bills" description={userId || range.from || range.to || status !== "" ? "No bill matches these filters." : "Bills submitted by the in-house recce team appear here."} />
        ) : (
          <ul className="space-y-3">
            {shownBills.map((b) => (
              <BillCard
                key={b.id}
                bill={b}
                onApprove={() => setVerifying(b)}
                onUnverify={() => unverify.mutate({ id: b.id }, { onError: (e) => toast(errorMessage(e), "error") })}
                onReject={() => { setReason(""); setRejecting(b); }}
                onOpen={(file) => setViewing({ billId: b.id, file })}
                selectable={toVerify.some((x) => x.id === b.id)}
                selected={!!picked[b.id]}
                onSelect={(v) => setPicked((p) => ({ ...p, [b.id]: v }))}
                locked={lockedBills.has(b.id)}
              />
            ))}
          </ul>
        )}
        <ConfirmDialog
          open={askVerify}
          onOpenChange={(o) => !o && !verifyMany.isPending && setAskVerify(false)}
          title={`Verify ${pickedBills.length} bill(s) · ${inr(pickedAmount)}?`}
          description={`${pickedBills.map((b) => b.billNo).join(", ")}. Each is verified at its full amount; to cut a part, use the Verify button on that bill.`}
          confirmLabel="Verify"
          loading={verifyMany.isPending}
          onConfirm={doVerifySelected}
        />
        {q.isFetching && !q.isPending && <p className="mt-2 flex items-center gap-1 text-xs text-[#6B7280]"><Clock3 className="size-3" aria-hidden />Refreshing…</p>}
      </div>

      <ConfirmDialog
        open={moving}
        onOpenChange={(o) => !o && !move.isPending && setMoving(false)}
        title="Move the verified bills to the Operation Head?"
        description={`${ready?.count ?? 0} bill(s) · ${inr(ready?.amount ?? 0)}${userId ? " of the selected person" : " of this project"}. After this they cannot be changed here; the Operation Head, then CMD approve them. CMD's approval settles them into the suspense.`}
        confirmLabel="Move to Operation Head"
        loading={move.isPending}
        onConfirm={doMove}
      />

      {verifying && (
        <ApproveAmountModal
          title={`Verify ${verifying.billNo}`}
          description={`${verifying.user.name ?? "In-house staff"} · claimed ${inr(verifying.claimedAmount ?? verifying.amount)}`}
          claimed={verifying.claimedAmount ?? verifying.amount}
          current={verifying.amount}
          confirmLabel="Verify"
          loading={approve.isPending}
          onClose={() => setVerifying(null)}
          onConfirm={(amount, why) => doVerify(verifying, amount, why)}
        />
      )}

      <Modal
        open={!!rejecting}
        onOpenChange={(o) => !o && !reject.isPending && setRejecting(null)}
        title="Reject bill"
        description={rejecting ? `${rejecting.billNo} · ${rejecting.user.name ?? "In-house staff"} · ${inr(rejecting.amount)}` : undefined}
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={reject.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={doReject} loading={reject.isPending} disabled={!reasonOk}>Reject bill</Button>
          </>
        }
      >
        <label htmlFor="bill-reject-reason" className="text-sm font-medium text-[#111827]">Reason <span className="text-[#DC2626]">*</span></label>
        <Textarea
          id="bill-reject-reason"
          value={reason}
          maxLength={REASON_MAX}
          rows={4}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Tell the in-house person what to fix (shown to them in the app)"
          className="mt-1.5"
        />
        <p className={cn("mt-1 text-xs", reason.trim().length > 0 && !reasonOk ? "text-[#B42318]" : "text-[#6B7280]")}>
          {reason.trim().length}/{REASON_MAX} · at least {REASON_MIN} characters
        </p>
      </Modal>

      {viewing && <FileViewer billId={viewing.billId} file={viewing.file} onClose={() => setViewing(null)} />}
    </div>
  );
}

