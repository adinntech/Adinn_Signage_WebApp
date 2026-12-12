"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TrackBills, TrackCounts, TrackDecision, TrackMoney, TrackProgress } from "@/lib/api/approverTracking";
import { formatDateTime } from "@/lib/format";
import { inr } from "@/components/ops/plan/leg-card";

/** Project Tracking (Operation Head / CMD): small shared pieces for the list and the project page. */
const TONE = {
  royal: "bg-royal/10 text-royal",
  navy: "bg-navy/10 text-navy",
  finance: "bg-finance/10 text-finance",
  approval: "bg-approval/10 text-approval",
  loss: "bg-loss/10 text-loss",
  vendor: "bg-vendor/10 text-vendor",
  recce: "bg-recce/10 text-recce",
} as const;
export type TileTone = keyof typeof TONE;

export function Tile({ icon: Icon, tone, label, value, sub }: { icon: LucideIcon; tone: TileTone; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-soft">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", TONE[tone])}><Icon className="size-5" aria-hidden /></span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
        <p className="truncate text-lg font-bold tabular-nums text-navy">{value}</p>
        {sub && <p className="truncate text-[11px] text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

/** Approved / Waiting / Rejected as three small pills (zero is greyed). */
export function CountPills({ c, className }: { c: TrackCounts; className?: string }) {
  const pill = (n: number, on: string, label: string) => (
    <span title={label} className={cn("inline-flex min-w-7 items-center justify-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums", n ? on : "bg-muted text-muted-foreground")}>
      {n}
    </span>
  );
  return (
    <span className={cn("inline-flex items-center gap-1", className)} aria-label={`${c.approved} approved, ${c.waiting} waiting, ${c.rejected} rejected`}>
      {pill(c.approved, "bg-finance/15 text-finance", "Approved")}
      {pill(c.waiting, "bg-approval/15 text-approval", "Waiting")}
      {pill(c.rejected, "bg-loss/15 text-loss", "Rejected")}
    </span>
  );
}
export const addCounts = (a: TrackCounts, b: TrackCounts): TrackCounts => ({ approved: a.approved + b.approved, waiting: a.waiting + b.waiting, rejected: a.rejected + b.rejected, head: a.head + b.head, cmd: a.cmd + b.cmd });

/** Recce progress: done of shops, with a thin bar. */
export function ProgressCell({ p }: { p: TrackProgress }) {
  const pct = p.shops ? Math.min(100, Math.round((p.done / p.shops) * 100)) : 0;
  return (
    <div className="min-w-[96px]">
      <p className="text-xs font-semibold tabular-nums text-navy">{p.done}/{p.shops} done</p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-recce" style={{ width: `${pct}%` }} /></div>
      {(p.rework > 0 || p.approved > 0) && <p className="mt-0.5 text-[10px] text-muted-foreground">{p.approved} approved{p.rework ? ` · ${p.rework} rework` : ""}</p>}
    </div>
  );
}

export function MoneyCell({ m }: { m: TrackMoney | null }) {
  if (!m) return <span className="text-muted-foreground">–</span>;
  return (
    <div className="text-xs leading-snug">
      <p className="font-semibold tabular-nums text-navy">{inr(m.issued)} <span className="font-normal text-muted-foreground">issued</span></p>
      <p className={cn("tabular-nums", m.balance > 0 ? "text-approval" : "text-finance")}>{inr(m.balance)} in hand</p>
    </div>
  );
}

export function BillsCell({ b }: { b: TrackBills | null }) {
  if (!b || !b.count) return <span className="text-xs text-muted-foreground">No bills</span>;
  return (
    <div className="text-xs leading-snug">
      <p className="font-semibold tabular-nums text-navy">{inr(b.submitted)} <span className="font-normal text-muted-foreground">sent</span></p>
      <p className="tabular-nums text-finance">{inr(b.approved)} approved</p>
    </div>
  );
}

export const th = "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-navy";
export const td = "px-3 py-2.5 align-top";

const DEC: Record<TrackDecision["decision"], { label: string; cls: string }> = {
  APPROVED: { label: "Approved", cls: "text-finance" },
  REJECTED: { label: "Rejected", cls: "text-loss" },
  VENDOR_CHANGED: { label: "Vendor changed", cls: "text-royal" },
};
/** One stage's decision (Signage Head or CMD): what, who, when, comment, vendor change or suggestion. */
export function DecisionCell({ list, stage }: { list: TrackDecision[]; stage: "HEAD" | "CMD" }) {
  const d = [...list].reverse().find((x) => x.stage === stage);
  if (!d) return <span className="text-xs text-muted-foreground">–</span>;
  const look = DEC[d.decision];
  return (
    <div className="min-w-[150px] max-w-[260px] text-xs leading-snug">
      <p className={cn("font-semibold", look.cls)}>{look.label}</p>
      <p className="text-muted-foreground">{d.byName ?? "-"} · {formatDateTime(d.at)}</p>
      {d.decision === "VENDOR_CHANGED" && <p className="text-navy">{d.fromVendorName ?? "-"} → {d.toVendorName ?? "-"}</p>}
      {d.comment && <p className={cn("mt-0.5 rounded-md px-1.5 py-0.5", d.decision === "REJECTED" ? "bg-loss/10 text-loss" : "bg-muted text-navy")}>{d.comment}</p>}
      {d.suggestedVendorName && <p className="text-loss">Suggested vendor: {d.suggestedVendorName}</p>}
    </div>
  );
}
