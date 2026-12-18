"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Bus, CarFront, Clock, Coffee, Moon, Sun, FileText, Gauge, History as HistoryIcon, Lock, ReceiptText, ShieldCheck, Utensils, Wallet, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DragCarousel } from "@/components/ui/drag-carousel";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { TimeInput } from "@/components/ui/time-input";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { label, previewRates, useRateHistory, useRates, useSaveRates, type RateImpact, type RatePolicy, type Rates } from "@/lib/api/recce-cost";
import { cn } from "@/lib/utils";
import { SIM_MODES, SIM_TRAVEL_NAME, simulateTrip, type SimMode } from "@/lib/recce-sim";
import { BusFareTab } from "./bus-fare-tab";

/**
 * Admin rate settings: ONE draft of the whole configuration, saved as a new immutable version (effective date and time,
 * mandatory reason, impact preview first). Claims already submitted keep the rates they were submitted with.
 */
type Draft = Record<string, string | boolean | string[]>;
/**
 * Side columns follow the page like the centre column. When one is taller than the visible area it scrolls with the page
 * until its bottom shows (just above the save bar), then stays; a short one stays at the top. No inner scrolling.
 */
function useStickyTop() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [top, setTop] = useState(-24);
  useEffect(() => {
    if (!el) return;
    const main = el.closest("main");
    const bar = document.getElementById("rate-publish-bar");
    const calc = () => { if (!main) return; const cs = getComputedStyle(main); const avail = main.clientHeight - parseFloat(cs.paddingTop) - (bar?.offsetHeight ?? 0) - 12; setTop(Math.min(-24, Math.round(avail - el.offsetHeight))); };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el); if (main) ro.observe(main); if (bar) ro.observe(bar);
    return () => ro.disconnect();
  }, [el]);
  return { ref: setEl, style: { top } };
}
const D = (v: string) => v.replace(/[^\d.]/g, "").slice(0, 9);
const INT = (v: string) => v.replace(/\D/g, "").slice(0, 4);
const MEALS = ["breakfast", "lunch", "dinner"] as const;
const MODES: [string, string][] = [["OWN_VEHICLE", "Own vehicle"], ["BUS", "Bus"], ["TRAIN", "Train"], ["AUTO", "Auto"], ["CAB", "Cab"], ["RAPIDO", "Rapido"], ["METRO", "Metro"], ["BIKE", "Bike"], ["OTHER", "Other"]];
const FIELD_LABEL: Record<string, string> = {
  workStart: "Recce day starts", workEnd: "Recce day ends", minutesPerShop: "Minutes per shop", avgSpeedKmph: "Average speed (km/h)", localBusPerDay: "Local travel in the shop city (per field day)", busHomeLocalPerTrip: "Bus stand ↔ office travel (per trip)", busLocalPerKm: "Public transport charges (per km)",
  travelStart: "Bus day trip: earliest start", travelEnd: "Bus day trip: latest return", maxDutyHours: "Bus day trip: longest day on duty (hours)", suspenseBufferPercent: "Suspense margin on travel (%)", maxTripDays: "Longest shared run (field days)", localReturnKm: "Local area: go home every night up to (km)",
  bikeMaxKm: "Bike allowed up to (km)", bikeKmBasis: "Bike limit counted", bikeCheckShops: "Bike limit checked on the nearest shop(s)", foodMode: "Food is worked out", foodFlatPerDay: "Flat food per day", receiptRequiredModes: "Always needs a bill",
  kmRate: "Own vehicle rate per km", maxTripKm: "Flag trips above (km)", longDistanceWarnKm: "Long-distance warning (km)", transportModes: "Transport modes",
  "localAllowance.amount": "Local travel allowance", "localAllowance.unit": "Local allowance unit", dailyFoodMax: "Daily food maximum", mealMinOverlapMinutes: "Minimum overlap (min)",
  "breakfast.from": "Breakfast start", "breakfast.to": "Breakfast end", "breakfast.amount": "Breakfast allowance", "lunch.from": "Lunch start", "lunch.to": "Lunch end", "lunch.amount": "Lunch allowance",
  "dinner.from": "Dinner start", "dinner.to": "Dinner end", "dinner.amount": "Dinner allowance", stayDistanceKm: "Stay: distance from (km)", stayDurationHours: "Stay: travel time from (h)",
  stayPerNight: "Allowance per night", stayMaxAmount: "Maximum stay amount", stayOrigin: "Distance counted from", stayRule: "Stay eligibility rule",
  "stayManualOverride.allowed": "Manual night override allowed", "stayManualOverride.reasonRequired": "Override needs a reason",
  receiptRequiredAbove: "Bill required above (₹)", adminApprovalAbove: "Additional approval above (₹)",
  "additional.tollAllowed": "Toll allowed", "additional.parkingAllowed": "Parking allowed", "additional.otherAllowed": "Other approved charges allowed", "additional.exceptionReasonRequired": "Reason required for exceptions",
};
const UNIT_LABEL: Record<string, string> = { PER_DAY: "per day", PER_TRIP: "per trip", PER_PERSON: "per person" };
const RULE_LABEL: Record<string, string> = {
  DISTANCE_OR_DURATION: "Distance OR travel time reaches its limit", DISTANCE_AND_DURATION: "Distance AND travel time both reach their limits", DISTANCE_ONLY: "Distance only", DURATION_ONLY: "Travel time only",
};
const show = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : v === undefined || v === null || v === "" ? "–" : typeof v === "string" && (UNIT_LABEL[v] || RULE_LABEL[v]) ? UNIT_LABEL[v] ?? RULE_LABEL[v]! : String(v));
const nowIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const inr = (n: number) => `₹${(Math.round(n * 100) / 100).toLocaleString("en-IN")}`;

function toDraft(r: Rates, p: RatePolicy): Draft {
  const d: Draft = {
    workStart: r.workStart, workEnd: r.workEnd, minutesPerShop: String(r.minutesPerShop), avgSpeedKmph: String(r.avgSpeedKmph), localBusPerDay: String(r.localBusPerDay), busHomeLocalPerTrip: String(r.busHomeLocalPerTrip), busLocalPerKm: String(r.busLocalPerKm ?? 1),
    travelStart: r.travelStart ?? "05:00", travelEnd: r.travelEnd ?? "22:00", maxDutyHours: String(r.maxDutyHours ?? 16), suspenseBufferPercent: String(r.suspenseBufferPercent ?? 7), maxTripDays: String(r.maxTripDays ?? 2), localReturnKm: String(r.localReturnKm ?? 50),
    bikeMaxKm: String(r.bikeMaxKm), bikeKmBasis: r.bikeKmBasis, bikeCheckShops: String(r.bikeCheckShops ?? 1), foodMode: "MEAL_WINDOWS", foodFlatPerDay: String(r.foodFlatPerDay), receiptRequiredModes: [...p.receiptRequiredModes].sort(),
    kmRate: String(r.kmRate), maxTripKm: String(r.maxTripKm), longDistanceWarnKm: String(p.longDistanceWarnKm), transportModes: [...p.transportModes].sort(),
    "localAllowance.amount": String(p.localAllowance.amount), "localAllowance.unit": p.localAllowance.unit, dailyFoodMax: String(r.dailyFoodMax), mealMinOverlapMinutes: String(r.mealMinOverlapMinutes),
    stayDistanceKm: String(r.stayDistanceKm), stayDurationHours: String(r.stayDurationHours), stayPerNight: String(r.stayPerNight), stayMaxAmount: String(r.stayMaxAmount), stayOrigin: r.stayOrigin, stayRule: r.stayRule ?? "DISTANCE_OR_DURATION",
    "stayManualOverride.allowed": p.stayManualOverride.allowed, "stayManualOverride.reasonRequired": p.stayManualOverride.reasonRequired,
    receiptRequiredAbove: String(r.receiptRequiredAbove), adminApprovalAbove: String(r.adminApprovalAbove),
    "additional.tollAllowed": p.additional.tollAllowed, "additional.parkingAllowed": p.additional.parkingAllowed, "additional.otherAllowed": p.additional.otherAllowed, "additional.exceptionReasonRequired": p.additional.exceptionReasonRequired,
  };
  for (const m of MEALS) { d[`${m}.from`] = r[m].from; d[`${m}.to`] = r[m].to; d[`${m}.amount`] = String(r[m].amount); }
  return d;
}
function toBody(d: Draft, effectiveFrom: string, reason: string) {
  const n = (k: string) => Number(d[k]);
  const meal = (m: string) => ({ from: d[`${m}.from`], to: d[`${m}.to`], amount: n(`${m}.amount`) });
  return {
    effectiveFrom: `${effectiveFrom}:00+05:30`, reason: reason.trim(),
    workStart: d.workStart, workEnd: d.workEnd, minutesPerShop: n("minutesPerShop"), avgSpeedKmph: n("avgSpeedKmph"), localBusPerDay: n("localBusPerDay"), busHomeLocalPerTrip: n("busHomeLocalPerTrip"), busLocalPerKm: n("busLocalPerKm"),
    travelStart: d.travelStart, travelEnd: d.travelEnd, maxDutyHours: n("maxDutyHours"), suspenseBufferPercent: n("suspenseBufferPercent"), maxTripDays: n("maxTripDays"), localReturnKm: n("localReturnKm"),
    bikeMaxKm: n("bikeMaxKm"), bikeKmBasis: d.bikeKmBasis, bikeCheckShops: n("bikeCheckShops"), foodMode: "MEAL_WINDOWS", foodFlatPerDay: n("foodFlatPerDay"), receiptRequiredModes: d.receiptRequiredModes,
    kmRate: n("kmRate"), maxTripKm: n("maxTripKm"), longDistanceWarnKm: n("longDistanceWarnKm"), transportModes: d.transportModes,
    localAllowance: { amount: n("localAllowance.amount"), unit: d["localAllowance.unit"] },
    breakfast: meal("breakfast"), lunch: meal("lunch"), dinner: meal("dinner"), dailyFoodMax: n("dailyFoodMax"), mealMinOverlapMinutes: n("mealMinOverlapMinutes"),
    stayDistanceKm: n("stayDistanceKm"), stayDurationHours: n("stayDurationHours"), stayPerNight: n("stayPerNight"), stayMaxAmount: n("stayMaxAmount"), stayOrigin: d.stayOrigin, stayRule: d.stayRule,
    stayManualOverride: { allowed: d["stayManualOverride.allowed"], reasonRequired: d["stayManualOverride.reasonRequired"] },
    receiptRequiredAbove: n("receiptRequiredAbove"), adminApprovalAbove: n("adminApprovalAbove"),
    additional: { tollAllowed: d["additional.tollAllowed"], parkingAllowed: d["additional.parkingAllowed"], otherAllowed: d["additional.otherAllowed"], exceptionReasonRequired: d["additional.exceptionReasonRequired"] },
  };
}

/** Left menu. Food and Accommodation share one section because the same trip decides both. */
const SECTIONS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "transport", label: "Transport & Fleet", icon: CarFront },
  { key: "food", label: "Food & Accommodation", icon: Utensils },
  { key: "bus", label: "City Bus Fares", icon: Bus },
  { key: "bills", label: "Expense & Bills Policy", icon: ReceiptText },
  { key: "history", label: "Audit & Version Log", icon: HistoryIcon },
];
const TRANSPORT_KEYS = new Set(["workStart", "workEnd", "minutesPerShop", "avgSpeedKmph", "localBusPerDay", "busHomeLocalPerTrip", "busLocalPerKm", "travelStart", "travelEnd", "maxDutyHours", "suspenseBufferPercent", "maxTripDays", "localReturnKm", "bikeMaxKm", "bikeKmBasis", "bikeCheckShops", "kmRate", "maxTripKm", "longDistanceWarnKm", "transportModes", "localAllowance.amount", "localAllowance.unit"]);
const FOOD_KEYS = /^(foodMode|foodFlatPerDay|dailyFoodMax|mealMinOverlapMinutes|stay|breakfast|lunch|dinner)/;
const sectionOf = (k: string) => (TRANSPORT_KEYS.has(k) ? "transport" : FOOD_KEYS.test(k) ? "food" : "bills");
const MEAL_STYLE: Record<string, { icon: LucideIcon; tone: string }> = { breakfast: { icon: Coffee, tone: "bg-amber-100 text-amber-700" }, lunch: { icon: Sun, tone: "bg-orange-100 text-orange-600" }, dinner: { icon: Moon, tone: "bg-indigo-100 text-indigo-700" } };
const stateTone = (s: string) => (s === "CURRENT" ? "success" : s === "SCHEDULED" ? "warning" : "neutral") as "success" | "warning" | "neutral";

function Panel({ title, hint, icon: Icon, badge, cols = 2, className, children }: { title: string; hint?: string; icon?: LucideIcon; badge?: React.ReactNode; cols?: 1 | 2 | 3; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("@container rounded-xl border border-border bg-surface p-4 shadow-soft", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-40 items-start gap-2">
          {Icon && <Icon className="mt-0.5 size-4 shrink-0 text-royal" aria-hidden />}
          <div><p className="font-semibold text-navy">{title}</p>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>
        </div>
        {badge}
      </div>
      <div className={cn("grid gap-3", cols === 1 ? "grid-cols-1" : cols === 2 ? "@sm:grid-cols-2" : "@sm:grid-cols-3")}>{children}</div>
    </section>
  );
}

/**
 * Version strip for the page heading: the live version (with the date it took effect) and the version the next save
 * will create. Reads the same cached history as the Rate settings tab, so it costs no extra request.
 */
export function RateVersionStrip() {
  const hist = useRateHistory(true);
  if (hist.isPending) return <span className="h-12 w-72 animate-pulse rounded-xl bg-muted" aria-hidden />;
  const history = hist.data ?? [];
  const cur = history.find((h) => h.state === "CURRENT");
  const live = cur ? history.length - history.indexOf(cur) : 0;
  const scheduled = history.filter((h) => h.state === "SCHEDULED").length;
  return (
    <div className="flex items-stretch overflow-hidden rounded-xl border border-border bg-surface shadow-soft" role="group" aria-label="Rate versions">
      <div className="flex items-center gap-2.5 border-r border-border px-3 py-1.5">
        <span className="relative flex size-2.5" aria-hidden><span className="absolute inline-flex size-full animate-ping rounded-full bg-finance/50" /><span className="relative inline-flex size-2.5 rounded-full bg-finance" /></span>
        <div className="leading-tight">
          <p className="text-[10px] font-bold uppercase tracking-wide text-finance">{live ? "Live now" : "In use"}</p>
          <p className="text-sm font-bold text-navy">{live ? `Version ${live}` : "Company defaults"}</p>
        </div>
        {cur && <p className="hidden text-[11px] text-muted-foreground lg:block">since<br />{when(cur.effectiveFrom)}</p>}
      </div>
      <div className="flex items-center gap-2.5 bg-[#eef4ff] px-3 py-1.5">
        <ArrowRight className="size-4 text-royal" aria-hidden />
        <div className="leading-tight">
          <p className="text-[10px] font-bold uppercase tracking-wide text-royal">Next save</p>
          <p className="text-sm font-bold text-navy">Version {history.length + 1}</p>
        </div>
        {scheduled > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800" title="Saved with a future effective date">{scheduled} scheduled</span>}
      </div>
    </div>
  );
}

export function RateSettings() {
  const toast = useToast();
  const cur = useRates();
  const hist = useRateHistory(true);
  const save = useSaveRates();
  const [tab, setTab] = useState("transport");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [eff, setEff] = useState(nowIst);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [impact, setImpact] = useState<RateImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const [simMode, setSimMode] = useState<SimMode>("BUS_LOCAL");
  const [sim, setSim] = useState({ km: "120", meals: "3", nights: "1", localKm: "40" });
  const stickyNav = useStickyTop();
  const stickyAside = useStickyTop();

  if (cur.isPending) return <RowsSkeleton rows={6} />;
  if (cur.isError) return <ErrorState error={cur.error} onRetry={() => cur.refetch()} title="Could not load the rates" />;
  const base = toDraft(cur.data.rates, cur.data.policy);
  const d = draft ?? base;
  const set = (k: string, v: string | boolean | string[]) => setDraft({ ...d, [k]: v });
  const changed = Object.keys(base).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(d[k]));
  const err = (e: unknown) => { const fe = fieldErrorsOf(e); setErrors(fe); toast(Object.values(fe)[0] ?? errorMessage(e), "error"); };
  const ready = changed.length > 0 && !!eff;


  const num = (k: string, l: string, hint: string | undefined, int = false, pre?: string, suf?: string) => (
    <Field label={l} htmlFor={`rt-${k}`} hint={hint} error={errors[k]}>
      <div className="relative max-w-[16rem]">
        {pre && <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{pre}</span>}
        <Input id={`rt-${k}`} inputMode="decimal" className={cn("tabular-nums", pre && "pl-7", suf && "pr-14", changed.includes(k) && "border-approval bg-[#fff9f0]")} value={String(d[k])} onChange={(e) => set(k, int ? INT(e.target.value) : D(e.target.value))} />
        {suf && <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suf}</span>}
      </div>
    </Field>
  );
  const toggle = (k: string, l: string, hint?: string) => (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
      <div><p className="text-sm font-medium text-navy">{l}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
      <Switch checked={d[k] === true} onChange={(on) => set(k, on)} label={l} />
    </div>
  );
  // One line of chips: drag it or use the arrows when some are hidden (never wraps onto a second line).
  const chips = (k: string, options: [string, string][], what: string) => {
    const cur2 = d[k] as string[];
    return (
      <DragCarousel compact label={what} className="sm:col-span-full">
        {options.map(([key, l]) => {
          const on = cur2.includes(key);
          return (
            <button key={key} type="button" aria-pressed={on} onClick={() => set(k, (on ? cur2.filter((m) => m !== key) : [...cur2, key]).sort())}
              className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors", on ? "border-navy bg-navy text-white" : "border-border bg-surface text-muted-foreground hover:bg-muted")}>
              <span aria-hidden className={cn("size-1.5 rounded-full", on ? "bg-emerald-400" : "bg-muted-foreground/40")} />{l}
            </button>
          );
        })}
      </DragCarousel>
    );
  };

  async function preview() {
    if (reason.trim().length === 0) {
      setErrors({ reason: "Please enter a reason for this change" });
      toast("Please enter a reason for this change before saving.", "error");
      document.getElementById("rt-reason")?.focus();
      return;
    }
    setBusy(true);
    try { setErrors({}); setImpact(await previewRates(toBody(d, eff, reason))); } catch (e) { err(e); } finally { setBusy(false); }
  }
  function confirm() {
    save.mutate(toBody(d, eff, reason), {
      onSuccess: () => { toast("New rate version saved"); setImpact(null); setDraft(null); setReason(""); setEff(nowIst()); setErrors({}); },
      onError: (e) => { setImpact(null); err(e); },
    });
  }

  const history = hist.data ?? [];
  const curIdx = history.findIndex((h) => h.state === "CURRENT");
  const vNo = curIdx >= 0 ? history.length - curIdx : 0;
  const modesOn = (d.transportModes as string[]).length;
  const dirty = (key: string) => changed.filter((k) => sectionOf(k) === key).length;
  const workMinutes = (() => { const t = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)); return Math.max(0, t(String(d.workEnd)) - t(String(d.workStart))); })();
  const shopsPerDay = Math.floor(workMinutes / Math.max(15, Number(d.minutesPerShop) || 90));

  // Trip cost simulator: a preview from the values on screen (saved or not). The server prices real claims.
  const nn = (k: string) => Number(d[k]) || 0;
  const simKm = Number(sim.km) || 0;
  const simNights = Number(sim.nights) || 0;
  const sim2 = simulateTrip(
    { kmRate: nn("kmRate"), breakfast: nn("breakfast.amount"), lunch: nn("lunch.amount"), dinner: nn("dinner.amount"), dailyFoodMax: nn("dailyFoodMax"), stayPerNight: nn("stayPerNight"), stayMaxAmount: nn("stayMaxAmount"), foodMode: String(d.foodMode), foodFlatPerDay: nn("foodFlatPerDay"), localBusPerDay: nn("localBusPerDay"), busHomeLocalPerTrip: nn("busHomeLocalPerTrip"), busLocalPerKm: nn("busLocalPerKm"), bikeMaxKm: nn("bikeMaxKm"), bikeKmBasis: String(d.bikeKmBasis) },
    { km: simKm, meals: Number(sim.meals) || 0, nights: simNights, mode: simMode, localKm: Number(sim.localKm) || 0 },
  );
  const { travel, food, stay, total: simTotal } = sim2;
  const simMeals = sim2.meals;
  const simInput = (k: "km" | "meals" | "nights" | "localKm", l: string, max: number) => (
    <label className="block rounded-lg bg-white/10 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-white/70">
      {l}
      <input aria-label={l} inputMode="numeric" value={sim[k]} onChange={(e) => setSim({ ...sim, [k]: e.target.value.replace(/\D/g, "").slice(0, max) })} className="mt-0.5 block w-full bg-transparent text-lg font-bold normal-case text-white outline-none focus-visible:underline" />
    </label>
  );

  const hint = changed.length === 0 ? "Change a value on the left to enable saving." : reason.trim().length === 0 ? "Write the reason for this change, then press Save New Version." : "You will see the impact before it is saved.";

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px] 2xl:grid-cols-[200px_minmax(0,1fr)_300px]">
      {/* Left: policy sections */}
      <div className="lg:col-span-2 2xl:col-span-1">
      <nav aria-label="Policy sections" ref={stickyNav.ref} style={stickyNav.style} className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-2 shadow-soft 2xl:sticky 2xl:flex-col 2xl:flex-nowrap 2xl:p-3">
        <p className="hidden px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:block">Policy sections</p>
        {SECTIONS.map((s) => {
          const on = tab === s.key;
          const n = s.key === "history" ? 0 : dirty(s.key);
          return (
            <button key={s.key} type="button" aria-current={on ? "page" : undefined} onClick={() => setTab(s.key)}
              className={cn("flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors", on ? "bg-[#eaf1ff] text-royal" : "text-navy hover:bg-muted")}>
              <s.icon className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">{s.label}</span>
              {n > 0 && <span title={`${n} unsaved change(s)`} className="rounded-full bg-approval px-1.5 text-[10px] font-bold text-white">{n}</span>}
              {s.key === "history" && vNo > 0 && <span className="rounded bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">v{vNo}</span>}
            </button>
          );
        })}
        <div className="mt-2 hidden rounded-lg bg-muted/60 p-2.5 text-xs text-muted-foreground xl:block">
          <p className="mb-1 flex items-center gap-1.5 font-semibold text-navy"><Lock className="size-3.5" aria-hidden /> Version isolation</p>
          Each save creates a new version. Claims already submitted keep the rates they were submitted with.
        </div>
      </nav>
      </div>

      {/* Centre: the section being edited */}
      <div className="@container min-w-0 space-y-3">
        {tab === "transport" && (
          <div className="space-y-3">
            <div className="grid gap-3 @xl:grid-cols-2">
              <Panel title="Own vehicle fuel rate" icon={Gauge} hint="Own bike / car: distance × this rate, plus food and stay. Bus and local-travel charges are not added." badge={<Badge tone="info">Odometer × rate</Badge>} cols={1}>
                {num("kmRate", "Rate per km", `100 km = ${inr(nn("kmRate") * 100)}`, false, "₹", "/ km")}
              </Panel>
              <Panel title="Recce day & shop timing" icon={Clock} hint="Shops are fitted into this working day." badge={<Badge tone="success">{shopsPerDay} shops / full day</Badge>} cols={1}>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Day starts" htmlFor="rt-ws" error={errors.workStart}><TimeInput id="rt-ws" value={String(d.workStart)} onChange={(v) => set("workStart", v)} /></Field>
                  <Field label="Day ends" htmlFor="rt-we" error={errors.workEnd}><TimeInput id="rt-we" value={String(d.workEnd)} onChange={(v) => set("workEnd", v)} /></Field>
                  <div className="col-span-2">{num("minutesPerShop", "Minutes per shop", undefined, true, undefined, "min")}</div>
                </div>
              </Panel>
            </div>
            <div className="grid gap-3 @3xl:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-3">
              <Panel title="Bus trip: public transport & local travel" icon={Bus} hint="Charged only when a route goes by bus (the first shop is beyond the bike limit, or bus is chosen in the plan). Bike trips use the fuel rate instead." cols={2}>
                {num("busLocalPerKm", "Public transport charges", "per km of the route (buses, shared rides on the way)", false, "₹", "/ km")}
                {num("busHomeLocalPerTrip", "Bus stand ↔ office travel", "going and returning, once per trip with a night away", false, "₹", "/ trip")}
                <div className="col-span-2">{num("localBusPerDay", "Local travel in the shop city", "auto / bike taxi / city bus, for every field day of a trip with a night away", false, "₹", "/ day")}</div>
                <p className="col-span-2 rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground"><b className="font-semibold text-navy">How a bus trip is priced:</b> public transport charges (route km × ₹/km) + food. A trip with a night away also adds bus stand ↔ office (once), local travel in the shop city (field days × ₹/day) and the stay. A bus day trip (back home the same day) has none of those add-ons. There is no separate bus ticket fare.</p>
              </Panel>
              <Panel title="Bus day trip, shared runs & cash advance" icon={Clock} hint="A far area by bus is one day, with no stay, when the shops fit between the leave and return times and the duty hours. Bike trips never use this." cols={2}>
                <Field label="Earliest start" htmlFor="rt-ts" error={errors.travelStart}><TimeInput id="rt-ts" value={String(d.travelStart)} onChange={(v) => set("travelStart", v)} /></Field>
                <Field label="Latest return" htmlFor="rt-te" error={errors.travelEnd}><TimeInput id="rt-te" value={String(d.travelEnd)} onChange={(v) => set("travelEnd", v)} /></Field>
                {num("maxDutyHours", "Longest day on duty", "leaving to returning; longer trips become a night away", true, undefined, "hours")}
                {num("maxTripDays", "Longest shared run", "areas on the same road are done in one run when that costs less than a round trip each; a run lasts at most this long", true, undefined, "days")}
                {num("localReturnKm", "Local area: home every night", "shops within this many km of the start point are a local area: many shops take several days, the team goes home each night, no stay (0 = off)", true, undefined, "km")}
                {num("suspenseBufferPercent", "Suspense margin on travel", `the advance is the plan cost + this % of the travel part (a ₹150 fare becomes ₹${(150 * (1 + nn("suspenseBufferPercent") / 100)).toFixed(2).replace(/\.00$/, "")}); the bill settles it`, false, undefined, "%")}
              </Panel>
              </div>
              <div className="flex min-w-0 flex-col gap-3">
              <Panel title="Bike distance limit" icon={CarFront} hint="A bike claim above this cannot be submitted. Cars are not limited." cols={2}>
                {num("bikeMaxKm", "Allowed up to", d.bikeKmBasis === "ONE_WAY" ? `One way, so ${Number(d.bikeMaxKm || 0) * 2} km round trip` : "Whole distance of the claim", false, undefined, "km")}
                <Field label="Counted as" htmlFor="rt-bkb">
                  <Select id="rt-bkb" value={String(d.bikeKmBasis)} onChange={(e) => set("bikeKmBasis", e.target.value)}><option value="ONE_WAY">One way (home to area)</option><option value="DAY_TOTAL">Whole claim distance</option></Select>
                </Field>
                {d.bikeKmBasis === "ONE_WAY" && (
                  <div className="col-span-2">
                    <Field label="Checked on" htmlFor="rt-bcs" hint={Number(d.bikeCheckShops) > 1 ? `Bike is not allowed if the ${Number(d.bikeCheckShops) === 2 ? "2nd" : `${d.bikeCheckShops}th`} nearest shop of a route is beyond the limit` : "Bike is not allowed if the nearest shop of a route is beyond the limit"}>
                      <Select id="rt-bcs" value={String(d.bikeCheckShops)} onChange={(e) => set("bikeCheckShops", e.target.value)}>
                        <option value="1">The nearest shop</option><option value="2">The 2nd nearest shop</option><option value="3">The 3rd nearest shop</option>
                      </Select>
                    </Field>
                  </div>
                )}
              </Panel>
              <Panel title="Enabled transport modes" className="flex flex-1 flex-col [&>div:last-child]:my-auto" hint="Click a chip to allow or hide that mode in employee trip forms. Drag the row or use the arrows to see them all." badge={<Badge tone="info">{modesOn} / {MODES.length} active</Badge>} cols={1}>
              {chips("transportModes", MODES, "Enabled transport modes")}
              {errors.transportModes && <p className="text-xs text-danger">{errors.transportModes}</p>}
            </Panel>
              </div>
            </div>
          </div>
        )}

        {tab === "food" && (
          <div className="space-y-3">
            <div className="grid gap-3">
              <Panel title="Food allowance" icon={Utensils} hint="Food is worked out by meal windows for each calendar day of the trip." badge={<Badge tone="success">By meal window</Badge>} cols={1}>
                  <div className="space-y-2">
                    <div className="hidden grid-cols-[7rem_1fr_1fr_1fr] gap-2 px-1 text-xs font-medium text-muted-foreground @md:grid"><span>Meal</span><span>Starts</span><span>Ends</span><span>Allowance</span></div>
                    {MEALS.map((m) => {
                      const { icon: Icon, tone } = MEAL_STYLE[m]!;
                      return (
                        <div key={m} className="grid grid-cols-2 items-center gap-2 rounded-lg border border-border bg-muted/30 p-2 @md:grid-cols-[7rem_1fr_1fr_1fr]">
                          <p className="col-span-2 flex items-center gap-2 text-sm font-semibold capitalize text-navy @md:col-span-1"><span className={cn("flex size-7 items-center justify-center rounded-full", tone)}><Icon className="size-4" aria-hidden /></span>{m}</p>
                          <TimeInput aria-label={`${m} starts`} value={String(d[`${m}.from`])} onChange={(v) => set(`${m}.from`, v)} />
                          <TimeInput aria-label={`${m} ends`} value={String(d[`${m}.to`])} onChange={(v) => set(`${m}.to`, v)} />
                          <div className="relative col-span-2 @md:col-span-1"><span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span><Input aria-label={`${m} allowance`} inputMode="decimal" className={cn("pl-7 tabular-nums", changed.includes(`${m}.amount`) && "border-approval bg-[#fff9f0]")} value={String(d[`${m}.amount`])} onChange={(e) => set(`${m}.amount`, D(e.target.value))} /></div>
                        </div>
                      );
                    })}
                  </div>
                {num("dailyFoodMax", "Daily food maximum", "Most that is paid for food on one calendar day, even when the meals add up to more", false, "₹", "/ day")}
                {[...MEALS].some((m) => errors[`${m}.from`] || errors[`${m}.to`] || errors[`${m}.amount`]) && <p className="text-xs text-danger">{MEALS.map((m) => errors[`${m}.from`] ?? errors[`${m}.to`] ?? errors[`${m}.amount`]).find(Boolean)}</p>}
              </Panel>
              <Panel title="Accommodation & stay" icon={FileText} hint="When a night away is allowed, and how much it pays." cols={1}>
                <div className="grid gap-3 @2xl:grid-cols-2">
                  <Field label="Eligibility rule" htmlFor="rt-rule" error={errors.stayRule}>
                    <Select id="rt-rule" value={String(d.stayRule)} onChange={(e) => set("stayRule", e.target.value)}>{Object.entries(RULE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                  </Field>
                  <Field label="Distance counted from" htmlFor="rt-or"><Select id="rt-or" value={String(d.stayOrigin)} onChange={(e) => set("stayOrigin", e.target.value)}><option value="OFFICE">Company office</option><option value="CURRENT_LOCATION">Authorised current location</option></Select></Field>
                </div>
                <div className="grid gap-3 @sm:grid-cols-2">
                  {num("stayDistanceKm", "Distance from", undefined, false, undefined, "km")}
                  {num("stayDurationHours", "Travel time from", undefined, false, undefined, "hrs")}
                  {num("stayPerNight", "Allowance per night", undefined, false, "₹", "/ night")}
                  {num("stayMaxAmount", "Max stay amount", undefined, false, "₹", "/ trip")}
                </div>
                <div className="grid gap-3 @2xl:grid-cols-2">
                  {toggle("stayManualOverride.allowed", "Allow manual change of nights", "Off: only the nights suggested from trip dates apply")}
                  {toggle("stayManualOverride.reasonRequired", "Reason required for night change", "The person must say why the nights differ")}
                </div>
              </Panel>
            </div>
          </div>
        )}

        {tab === "bus" && (
          <div className="space-y-2">
            <div><p className="text-lg font-semibold text-navy">City-to-city bus fares</p><p className="text-xs text-muted-foreground">Fares are never guessed: a missing route shows “Fare not configured”. Fares are saved on their own, not with the rate version.</p></div>
            <BusFareTab />
          </div>
        )}

        {tab === "bills" && (
          <div className="space-y-3">
            <div className="grid gap-3 @xl:grid-cols-2">
              <Panel title="Bills and approval" icon={ReceiptText} hint="When a bill is needed and when one more approval is needed." cols={1}>
                {num("receiptRequiredAbove", "Bill required above", "For any single expense", false, "₹")}
                {num("adminApprovalAbove", "Extra approval above", "Claim total", false, "₹")}
              </Panel>
              <Panel title="Approved additional expenses" icon={Wallet} hint="Switch on what an employee may add to a claim." cols={1}>
                {toggle("additional.tollAllowed", "Toll")}
                {toggle("additional.parkingAllowed", "Parking")}
                {toggle("additional.otherAllowed", "Other approved charges")}
                {toggle("additional.exceptionReasonRequired", "Reason required for exceptions", "Needed when an amount goes beyond a limit set here")}
              </Panel>
            </div>
            <Panel title="Bill always needed for" hint="Bus ticket, auto receipt and similar: the bill is mandatory even for a small amount. Other modes need one only above the amount set here." cols={1}>
              {chips("receiptRequiredModes", MODES.filter(([k]) => k !== "OWN_VEHICLE"), "Modes that always need a bill")}
            </Panel>
          </div>
        )}

        {tab === "history" && (
          <section className="space-y-2">
            <div><p className="text-lg font-semibold text-navy">Rate version history</p><p className="text-xs text-muted-foreground">Every published recce rate configuration, newest first. Entries are never edited or deleted.</p></div>
            {hist.isPending ? <RowsSkeleton rows={3} /> : history.length === 0 ? <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted-foreground">Company defaults are in use. Publish once to start the history.</p> : (
              <div className="max-h-[70vh] overflow-auto rounded-xl border border-border bg-surface shadow-soft">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-[11px] uppercase text-muted-foreground"><tr><th className="p-3">Version</th><th>Effective from</th><th>Change summary &amp; reason</th><th>Author</th><th className="pr-3 text-right">Status</th></tr></thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={h._id} className="border-t border-border align-top">
                        <td className="p-3 font-semibold text-navy">v{history.length - i}</td>
                        <td className="whitespace-nowrap py-3">{when(h.effectiveFrom)}</td>
                        <td className="py-3 pr-3">
                          {h.changes && h.changes.length > 0 ? h.changes.map((c) => <p key={c.field}>{FIELD_LABEL[c.field] ?? label(c.field.replace(/\./g, " "))}: <span className="text-muted-foreground">{show(c.oldValue)}</span> → <b>{show(c.newValue)}</b></p>) : <p>First saved version</p>}
                          {(h.reason ?? h.note) && <p className="text-xs italic text-muted-foreground">Reason: {h.reason ?? h.note}</p>}
                        </td>
                        <td className="py-3">{h.createdBy?.name ?? "system"}<p className="text-xs text-muted-foreground">{when(h.createdAt)}</p></td>
                        <td className="py-3 pr-3 text-right"><Badge tone={stateTone(h.state)}>{h.state === "CURRENT" ? "Current" : h.state === "SCHEDULED" ? "Scheduled" : "Historical"}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right: simulator, publish, recent versions */}
      <aside aria-label="Simulator and versions">
      <div ref={stickyAside.ref} style={stickyAside.style} className="space-y-3 lg:sticky">


        <section className="rounded-xl bg-navy p-4 text-white shadow-soft" aria-label="Trip cost simulator">
          <p className="mb-2.5 flex items-center justify-between text-sm font-bold text-sky-300">TRIP COST SIMULATOR <span className="text-[11px] font-normal text-white/60">{changed.length ? "With your changes" : "Live preview"}</span></p>
          <div className="grid grid-cols-3 gap-2">{simInput("km", "Dist (km)", 4)}{simInput("meals", "Meals", 1)}{simInput("nights", "Nights", 2)}</div>
          <div className="mt-2 flex gap-1" role="group" aria-label="Travel mode">
            {SIM_MODES.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={simMode === k} onClick={() => setSimMode(k)} className={cn("flex-1 rounded-md px-1 py-1 text-[11px] font-semibold", simMode === k ? "bg-sky-300 text-navy" : "bg-white/10 text-white/70 hover:bg-white/20")}>{l}</button>
            ))}
          </div>
          {sim2.bikeBlocked && <p role="alert" className="mt-2 rounded-md bg-amber-400/20 px-2 py-1 text-[11px] leading-snug text-amber-200">Own bike is not allowed above {sim2.bikeLimit} km. In the plan the bus is suggested; the bike needs a reason there. Switch to By bus to see the cost.</p>}
          {sim2.mode === "HYBRID" && <div className="mt-2 grid grid-cols-2 gap-2">{simInput("localKm", "Local bike km", 4)}</div>}
          <dl className="mt-3 space-y-1.5 border-t border-white/15 pt-3 text-sm">
            <div className="flex justify-between"><dt className="text-white/80">Travel ({SIM_TRAVEL_NAME[sim2.mode]})</dt><dd className="tabular-nums">{inr(travel)}</dd></div>
            <p className="-mt-1 text-[11px] leading-snug text-white/55">{sim2.travelParts.map((p) => `${p.label} ${inr(p.amount)}`).join(" + ")}</p>
            <div className="flex justify-between"><dt className="text-white/80">{d.foodMode === "DAILY_FLAT" ? "Food (flat day)" : `Food (${simMeals} meal${simMeals === 1 ? "" : "s"})`}</dt><dd className="tabular-nums">{inr(food)}</dd></div>
            {sim2.mealParts.length > 0 && <p className="-mt-1 text-[11px] leading-snug text-white/55">{sim2.mealParts.map((p) => `${p.meal[0]!.toUpperCase()}${p.meal.slice(1, 3)} ${inr(p.amount)}`).join(" + ")}{sim2.foodCapped ? <> = {inr(sim2.foodRaw)}, <b className="font-semibold text-amber-300">daily maximum {inr(nn("dailyFoodMax"))} applies</b></> : null}</p>}
            <div className="flex justify-between"><dt className="text-white/80">Stay ({simNights} night{simNights === 1 ? "" : "s"})</dt><dd className="tabular-nums">{inr(stay)}</dd></div>
            {sim2.stayCapped && <p className="-mt-1 text-[11px] leading-snug text-white/55">{inr(sim2.stayRaw)}, <b className="font-semibold text-amber-300">stay maximum {inr(nn("stayMaxAmount"))} applies</b></p>}
            <div className="flex justify-between border-t border-white/15 pt-2 font-bold"><dt>Estimated total</dt><dd className="text-lg tabular-nums text-emerald-300">{inr(simTotal)}</dd></div>
          </dl>
        </section>


        <section aria-label="Recent rate versions">
          <p className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent versions <button type="button" className="text-xs font-medium normal-case text-royal hover:underline" onClick={() => setTab("history")}>Full log</button></p>
          {history.length === 0 ? <p className="rounded-xl border border-border bg-surface p-3 text-xs text-muted-foreground">No version saved yet.</p> : (
            <ul className="space-y-2">
              {history.slice(0, 3).map((h, i) => {
                const cur2 = h.state === "CURRENT";
                const c0 = h.changes?.[0];
                const more = (h.changes?.length ?? 0) - 1;
                return (
                  <li key={h._id} className={cn("rounded-xl border px-3 py-2 text-sm shadow-soft", cur2 ? "border-emerald-300 bg-emerald-50" : "border-border bg-surface")}>
                    <div className="flex items-center justify-between"><span className="font-bold text-navy">v{history.length - i}</span>
                      <span className={cn("rounded px-2 py-0.5 text-[10px] font-bold uppercase", cur2 ? "bg-emerald-200 text-emerald-800" : h.state === "SCHEDULED" ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground")}>{cur2 ? "Current" : h.state === "SCHEDULED" ? "Scheduled" : "Past"}</span></div>
                    <p className="text-navy">{c0 ? <>{FIELD_LABEL[c0.field] ?? label(c0.field.replace(/\./g, " "))}: {show(c0.oldValue)} → {show(c0.newValue)}{more > 0 && <span className="text-muted-foreground"> +{more} more</span>}</> : "First saved version"}</p>
                    <p className="text-xs text-muted-foreground">{h.createdBy?.name ?? "system"} · {when(h.createdAt)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      </aside>

      <section id="rate-publish-bar" className="sticky bottom-[-1.75rem] z-30 rounded-t-xl border border-border bg-surface py-3 pl-4 pr-24 shadow-[0_-6px_24px_rgba(16,36,73,0.14)] lg:col-span-2 2xl:col-span-3" aria-label="Publish rate version">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Effective from (India time)" htmlFor="rt-eff" error={errors.effectiveFrom}><DateTimeInput id="rt-eff" value={eff} onChange={setEff} /></Field>
          <div className="min-w-[14rem] flex-1"><Field label="Reason for change" required htmlFor="rt-reason" error={errors.reason}><Input id="rt-reason" maxLength={300} placeholder="e.g. Fuel price revision" value={reason} onChange={(e) => { setReason(e.target.value); if (errors.reason) setErrors({ ...errors, reason: "" }); }} /></Field></div>
          <Button variant="outline" disabled={!draft && !reason} onClick={() => { setDraft(null); setReason(""); setErrors({}); }}>Reset</Button>
          <Button onClick={preview} disabled={!ready || busy || save.isPending}>{busy ? "Checking…" : "Save New Version"}</Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{hint}{changed.length > 0 && <> <b className="text-navy">Changing:</b> {changed.map((k) => FIELD_LABEL[k] ?? k).join(" · ")}</>}</p>
      </section>

      {impact && (
        <Modal open onOpenChange={(o) => !o && setImpact(null)} persistent locked={save.isPending} title="Preview impact" description={`Effective ${when(impact.effectiveFrom)} · nothing is saved yet`}
          footer={<div className="flex justify-end gap-2"><Button variant="outline" disabled={save.isPending} onClick={() => setImpact(null)}>Back</Button><Button onClick={confirm} loading={save.isPending}>{save.isPending ? "Saving…" : "Confirm and save"}</Button></div>}>
          <div className="space-y-3 text-sm">
            {save.isPending && <p role="status" className="rounded-lg bg-[#eef4ff] px-3 py-2 text-xs font-medium text-royal">Saving the new version. Please wait, this window closes by itself when it is done.</p>}
            <table className="w-full text-xs"><thead className="text-left text-muted-foreground"><tr><th className="py-1">Field</th><th>Previous</th><th>New</th></tr></thead>
              <tbody>{impact.changes.map((c) => <tr key={c.field} className="border-t border-border"><td className="py-1">{FIELD_LABEL[c.field] ?? c.field}</td><td>{show(c.oldValue)}</td><td className="font-medium">{show(c.newValue)}</td></tr>)}</tbody></table>
            <ul className="space-y-1 rounded-lg bg-muted/60 p-3">
              <li><b>{impact.claims.openAffected}</b> draft / rejected claim(s) from that date will be priced with the new rates{impact.claims.openAffected > 0 && <> (total change <b>{inr(impact.claims.totalChange)}</b>)</>}.</li>
              <li><b>{impact.claims.keepSnapshot}</b> submitted / approved claim(s) keep their original rates.</li>
              {impact.claims.limited && <li className="text-muted-foreground">Only the first 1000 claims were checked.</li>}
            </ul>
          </div>
        </Modal>
      )}
    </div>
  );
}
