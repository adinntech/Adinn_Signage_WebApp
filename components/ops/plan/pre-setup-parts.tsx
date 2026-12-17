"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Clock, Loader2, MapPin, Users, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Skills as a dropdown with tick boxes (one small button instead of a long row of chips). */
export function SkillPicker({ skills, picked, onChange, disabled }: { skills: string[]; picked: string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const label = picked.length === 0 ? "Any skill" : picked.length <= 2 ? picked.join(", ") : `${picked.slice(0, 2).join(", ")} +${picked.length - 2}`;
  return (
    <div ref={box} className="relative">
      <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-sm text-foreground shadow-soft hover:bg-muted/40 disabled:opacity-60">
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-multiselectable aria-label="Skills needed" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-card">
          {skills.map((s) => {
            const on = picked.includes(s);
            return (
              <li key={s} role="option" aria-selected={on}>
                <button type="button" onClick={() => onChange(on ? picked.filter((x) => x !== s) : [...picked, s])} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60">
                  <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-navy bg-navy text-white" : "border-border")}>{on && <Check className="size-3" aria-hidden />}</span>
                  <span className="truncate text-navy">{s}</span>
                </button>
              </li>
            );
          })}
          {picked.length > 0 && <li className="border-t border-border"><button type="button" onClick={() => onChange([])} className="w-full px-3 py-2 text-left text-xs font-medium text-royal hover:bg-muted/60">Clear all</button></li>}
        </ul>
      )}
    </div>
  );
}

export interface BudgetPart { key: string; label: string; sub: string; value: number; color: string }

/**
 * The whole plan's cost in one slim card: the budget, how it splits between the areas (one bar, hover a part to light up its route),
 * and the two other ways to do it for comparison.
 */
export function BudgetStrip({ title, total, hint, parts, allIn, allVendor, hover, onHover }: { title: string; total: number; hint: string; parts: BudgetPart[]; allIn: number; allVendor: number; hover: string | null; onHover: (k: string | null) => void }) {
  const saved = Math.max(allIn, allVendor) - total;
  const sum = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <section className="grid items-center gap-x-6 gap-y-3 rounded-xl border border-border bg-surface p-4 shadow-soft lg:grid-cols-[auto_minmax(0,1fr)_auto]" aria-label="Budget">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
        <p className="text-2xl font-semibold tabular-nums text-navy">{inr(total)}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="min-w-0">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`Budget ${inr(total)} split by area`}>
          {parts.map((p) => (
            <span key={p.key} title={`${p.label}: ${inr(p.value)}`} onMouseEnter={() => onHover(p.key)} onMouseLeave={() => onHover(null)}
              className="h-full cursor-pointer transition-opacity" style={{ width: `${(p.value / sum) * 100}%`, background: p.color, opacity: hover && hover !== p.key ? 0.35 : 1 }} />
          ))}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {parts.map((p) => (
            <li key={p.key} className={cn("flex min-w-0 items-center gap-1.5", hover === p.key && "font-semibold text-navy")} onMouseEnter={() => onHover(p.key)} onMouseLeave={() => onHover(null)}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
              <span className="max-w-48 truncate">{p.label}</span>
              <span className="tabular-nums text-navy">{inr(p.value)}</span>
              <span className="hidden sm:inline">· {p.sub}</span>
            </li>
          ))}
        </ul>
      </div>
      <dl className="grid grid-cols-3 gap-4 text-xs lg:text-right">
        <div><dt className="text-muted-foreground">All in-house</dt><dd className="text-sm font-semibold tabular-nums text-navy">{inr(allIn)}</dd></div>
        <div><dt className="text-muted-foreground">All vendor</dt><dd className="text-sm font-semibold tabular-nums text-navy">{inr(allVendor)}</dd></div>
        <div><dt className="text-muted-foreground">Plan saves</dt><dd className="text-sm font-semibold tabular-nums text-finance">{inr(saved)}</dd></div>
      </dl>
    </section>
  );
}

/** Shown over the map while it is being worked on, so it never looks frozen. */
export function MapBusy({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center bg-white/35 pt-4 backdrop-blur-[1px]" role="status" aria-live="polite">
      <span className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium text-navy shadow-card">
        <span className="relative flex size-3"><span className="absolute inline-flex size-full animate-ping rounded-full bg-royal/60 motion-reduce:animate-none" /><span className="relative inline-flex size-3 rounded-full bg-royal" /></span>
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        {text}
      </span>
    </div>
  );
}

export interface HowRates { workStart: string; workEnd: string; minutesPerShop: number; avgSpeedKmph: number; foodMode: string; foodFlatPerDay: number; dailyFoodMax: number; stayPerNight: number; stayMaxAmount: number; kmRate: number; localBusPerDay: number; busHomeLocalPerTrip: number }

/** Four short cards: how the numbers on this page come about. Values are the ones Admin set in Recce Cost. */
export function HowItWorks({ r, companyRate, bare }: { r: HowRates | null; companyRate: number; /** Inside a panel that already has the title: no frame and no heading. */ bare?: boolean }) {
  const shopsADay = r ? Math.floor((Number(r.workEnd.slice(0, 2)) * 60 + Number(r.workEnd.slice(3)) - Number(r.workStart.slice(0, 2)) * 60 - Number(r.workStart.slice(3))) / Math.max(15, r.minutesPerShop)) : null;
  const items = [
    { icon: MapPin, title: "Road km", text: "Real two-wheeler road route from Google: start point, the shops nearest first, and back." },
    { icon: Clock, title: "Shops a day", text: r ? `${r.workStart}–${r.workEnd}, ${r.minutesPerShop} min a shop: up to ${shopsADay} shops a day. A far area by bus can still be one day (leave early, back late) when it fits the duty hours; otherwise it takes a night away.` : "Set in Admin → Recce Cost (day timing and minutes a shop)." },
    { icon: Wallet, title: "In-house cost", text: r ? `Food ${r.foodMode === "DAILY_FLAT" ? `${inr(r.foodFlatPerDay)} a day` : `by meal times (up to ${inr(r.dailyFoodMax)} a day)`}, stay ${inr(r.stayPerNight)} a night, bike ${inr(r.kmRate)}/km. A bus trip with a night away adds local travel ${inr(r.localBusPerDay)} a day + ${inr(r.busHomeLocalPerTrip)}; a bus day trip does not. No salary.` : "Food, stay, bike or bus and local travel, from Admin → Recce Cost. No salary." },
    { icon: Users, title: "Vendors", text: `Only vendors with a saved cost are offered. A price above the company rate (${inr(companyRate)}) counts once approved.` },
  ];
  return (
    <section aria-label="How it works" className={bare ? undefined : "rounded-xl border border-border bg-surface p-4"}>
      {!bare && <h4 className="mb-3 text-sm font-semibold text-navy">How it works</h4>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 rounded-lg bg-muted/40 p-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-royal shadow-soft"><Icon className="size-4" aria-hidden /></span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-navy">{title}</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
