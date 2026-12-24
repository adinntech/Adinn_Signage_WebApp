"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronsDownUp, ChevronsUpDown, PiggyBank, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Amount as sent by the backend (rupees); never recalculated here. */
const inr = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "-" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface MoneyLeaf {
  key: string;
  label: string;
  amount: number | null | undefined;
  sub?: string;
  /** Red amount (money above the allocation / rejected). */
  alert?: boolean;
  onClick?: () => void;
}

export interface MoneyBranch {
  key: string;
  title: string;
  color: string;
  icon: LucideIcon;
  /** Headline of the branch (shown in its circle). */
  total: number | null | undefined;
  totalLabel?: string;
  side: "left" | "right";
  leaves: MoneyLeaf[];
}

const CHIP = 44;
const GAP = 10;
const NAVY = "#102449";

/** Curved connectors from every chip to the middle of the branch circle (same drawing as the Recce Mind Map). */
function Connectors({ count, side, color }: { count: number; side: "left" | "right"; color: string }) {
  const h = count * CHIP + (count - 1) * GAP;
  const mid = h / 2;
  const w = 36;
  return (
    <svg width={w} height={h} className="hidden shrink-0 @min-[1100px]:block" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const y = i * (CHIP + GAP) + CHIP / 2;
        const d = side === "left" ? `M0,${y} C${w / 2},${y} ${w / 2},${mid} ${w},${mid}` : `M${w},${y} C${w / 2},${y} ${w / 2},${mid} 0,${mid}`;
        return <path key={i} d={d} fill="none" stroke={color} strokeOpacity={0.55} strokeWidth={1.5} />;
      })}
    </svg>
  );
}

/** One figure as a pill: label (and its note on hover) with the amount; opens its tab / details when it can. */
function LeafChip({ l, color }: { l: MoneyLeaf; color: string }) {
  const body = (
    <>
      <span className="size-2 shrink-0 rounded-full" style={{ background: l.alert ? "#DC2626" : color }} aria-hidden />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate font-semibold text-[#1F2937]">{l.label}</span>
        {l.sub && <span className="block truncate text-[10px] font-normal text-[#6B7280]">{l.sub}</span>}
      </span>
      <span className={cn("shrink-0 text-xs font-bold tabular-nums", l.alert && (l.amount ?? 0) > 0 ? "text-[#B91C1C]" : "text-[#111827]")}>{inr(l.amount)}</span>
    </>
  );
  const cls = "flex w-full items-center gap-2 rounded-full border border-[#E5E7EB] bg-white px-3.5 text-left text-[12.5px] shadow-sm";
  return l.onClick ? (
    <button type="button" onClick={l.onClick} title={l.sub} style={{ height: CHIP, outlineColor: color }}
      className={cn(cls, "transition-all hover:-translate-y-px hover:shadow focus-visible:outline-2 focus-visible:outline-offset-2")}
      aria-label={`${l.label}: ${inr(l.amount)}. Open`}>
      {body}
    </button>
  ) : (
    <div className={cls} style={{ height: CHIP }} title={l.sub}>{body}</div>
  );
}

function BranchCircle({ b, open, onToggle }: { b: MoneyBranch; open: boolean; onToggle: () => void }) {
  const Icon = b.icon;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={b.totalLabel}
      className="relative grid size-32 shrink-0 place-items-center rounded-full border-2 bg-white text-center shadow-[0_8px_24px_-12px_rgba(15,23,42,0.35)] transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 @min-[1280px]:size-36"
      style={{ borderColor: `${b.color}66`, background: `radial-gradient(circle at 50% 35%, ${b.color}14, #fff 70%)`, outlineColor: b.color }}
    >
      <span className="flex flex-col items-center px-2">
        <Icon className="size-5" style={{ color: b.color }} aria-hidden />
        <span className="mt-0.5 text-[12px] font-semibold leading-tight text-[#1F2937]">{b.title}</span>
        <span className="text-[15px] font-bold leading-tight tabular-nums text-[#111827]">{inr(b.total)}</span>
        {b.totalLabel && <span className="max-w-[7rem] truncate text-[10px] text-[#6B7280]">{b.totalLabel}</span>}
      </span>
      <span className="absolute -bottom-2 rounded-full bg-white px-2 text-[10px] font-semibold shadow" style={{ color: b.color }}>{open ? "Hide" : "Show"} list</span>
    </button>
  );
}

/** One branch row: chips + curves + circle (mirrored on the right), with a stub toward the side's connector line. */
function BranchRow({ b, side, open, onToggle }: { b: MoneyBranch; side: "left" | "right"; open: boolean; onToggle: () => void }) {
  const reduce = useReducedMotion();
  return (
    <div className={cn("flex w-full flex-col items-center gap-3 @min-[1100px]:flex-row @min-[1100px]:gap-0", side === "left" ? "@min-[1100px]:justify-end" : "@min-[1100px]:flex-row-reverse @min-[1100px]:justify-end")}>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="chips"
            initial={reduce ? false : { opacity: 0, x: side === "left" ? 16 : -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: side === "left" ? 16 : -16 }}
            transition={{ duration: 0.22 }}
            className={cn("order-2 flex w-full min-w-0 items-center @min-[1100px]:order-none @min-[1100px]:w-auto", side === "right" && "flex-row-reverse")}
          >
            <ul className="grid w-full gap-[10px] @min-[520px]:grid-cols-2 @min-[1100px]:w-[230px] @min-[1100px]:grid-cols-1">
              {b.leaves.map((l) => <li key={l.key}><LeafChip l={l} color={b.color} /></li>)}
            </ul>
            <Connectors count={b.leaves.length} side={side} color={b.color} />
          </motion.div>
        )}
      </AnimatePresence>
      <BranchCircle b={b} open={open} onToggle={onToggle} />
      <span className="hidden h-0.5 w-6 shrink-0 @min-[1100px]:block" style={{ background: `${b.color}88` }} aria-hidden />
    </div>
  );
}

/** The branches of one side, joined by a vertical line that meets the centre circle (wide layout). */
function Side({ list, side, open, toggle }: { list: MoneyBranch[]; side: "left" | "right"; open: Record<string, boolean>; toggle: (k: string) => void }) {
  if (!list.length) return <div className="hidden @min-[1100px]:block @min-[1100px]:flex-1" />;
  return (
    <div className={cn("flex w-full min-w-0 items-center @min-[1100px]:flex-1", side === "left" ? "@min-[1100px]:justify-end" : "flex-row-reverse @min-[1100px]:justify-end")}>
      <ul className="w-full space-y-6 @min-[1100px]:w-auto @min-[1100px]:space-y-0">
        {list.map((b, i) => {
          const first = i === 0, last = i === list.length - 1;
          return (
            <li key={b.key} className={cn("relative @min-[1100px]:py-3", first && "@min-[1100px]:pt-0", last && "@min-[1100px]:pb-0")}>
              <BranchRow b={b} side={side} open={open[b.key] !== false} onToggle={() => toggle(b.key)} />
              {list.length > 1 && (
                <span className={cn("absolute hidden w-0.5 bg-[#CBD5E1] @min-[1100px]:block", side === "left" ? "right-0" : "left-0")}
                  style={first ? { top: "50%", bottom: 0 } : last ? { top: 0, height: "50%" } : { top: 0, bottom: 0 }} aria-hidden />
              )}
            </li>
          );
        })}
      </ul>
      <span className="hidden h-0.5 w-6 shrink-0 bg-[#CBD5E1] @min-[1100px]:block" aria-hidden />
    </div>
  );
}

/**
 * 2026-12-23 (Stage B, mind map look): Total Allocation in the centre; each branch (Release, Bills, Petrol, Return, Overflow)
 * is a circle with its figures as pills joined by curves, like the Recce Mind Map. Click a circle to show / hide its list, a
 * pill to open its tab / details. Backend figures only.
 */
export function MoneyMap({ allocation, scope, badge, branches }: { allocation: number | null | undefined; scope: string; badge?: ReactNode; branches: MoneyBranch[] }) {
  // Branches start open (also ones that appear later, e.g. once petrol / returns load); false = collapsed.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: o[k] === false }));
  const all = (v: boolean) => setOpen(Object.fromEntries(branches.map((b) => [b.key, v])));
  const anyOpen = branches.some((b) => open[b.key] !== false);
  const left = branches.filter((b) => b.side === "left");
  const right = branches.filter((b) => b.side === "right");
  return (
    <div className="@container relative overflow-hidden rounded-2xl border border-[#EEF0F3] bg-[#FAFBFC] p-4 sm:p-6">
      <div className="absolute right-3 top-3 z-10 flex gap-1.5">
        <button type="button" onClick={() => all(true)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#374151] hover:bg-[#F9FAFB]">
          <ChevronsUpDown className="size-3.5" aria-hidden /> Expand all
        </button>
        <button type="button" onClick={() => all(false)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#374151] hover:bg-[#F9FAFB]">
          <ChevronsDownUp className="size-3.5" aria-hidden /> Collapse all
        </button>
      </div>

      <div className="mt-10 flex flex-col items-center gap-8 @min-[1100px]:mt-8 @min-[1100px]:min-h-[340px] @min-[1100px]:flex-row @min-[1100px]:gap-0">
        <div className="order-2 w-full @min-[1100px]:order-none @min-[1100px]:flex @min-[1100px]:flex-1">
          <Side list={left} side="left" open={open} toggle={toggle} />
        </div>
        <button
          type="button"
          onClick={() => all(!anyOpen)}
          aria-expanded={anyOpen}
          className="order-1 grid size-40 shrink-0 place-items-center rounded-full border-[3px] bg-white text-center shadow-[0_0_0_12px_rgba(16,36,73,0.06),0_0_0_26px_rgba(16,36,73,0.03)] transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 @min-[1100px]:order-none @min-[1280px]:size-48"
          style={{ borderColor: NAVY, outlineColor: NAVY }}
        >
          <span className="flex flex-col items-center px-3">
            <PiggyBank className="size-7" style={{ color: NAVY }} aria-hidden />
            <span className="mt-1 text-xs font-semibold text-[#1F2937]">Total Allocation</span>
            <span className="text-xl font-bold tabular-nums text-[#111827] @min-[1280px]:text-2xl">{inr(allocation)}</span>
            <span className="max-w-[9rem] truncate text-[11px] text-[#6B7280]" title={scope}>{scope}</span>
            {badge}
          </span>
        </button>
        <div className="order-3 w-full @min-[1100px]:flex @min-[1100px]:flex-1">
          <Side list={right} side="right" open={open} toggle={toggle} />
        </div>
      </div>

      {!anyOpen && <p className="mt-4 text-center text-xs text-[#6B7280]">Click Total Allocation to open every branch, or a branch to see its figures.</p>}
    </div>
  );
}
