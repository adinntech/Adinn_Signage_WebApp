"use client";
import { showMobile } from "@/lib/input-format";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { LocateShops } from "@/components/allocation/locate-shops";
import { AllocationMap } from "@/components/allocation/map-loader";
import { useSetCoords, useSetOrigin } from "@/lib/api/allocation";
import { ArrowRight, BedDouble, Lock, CalendarDays, CheckCircle2, ChevronDown, Clock, FileDown, History, Info, Loader2, LocateFixed, MapPin, Pencil, Plus, Route, Save, Search, SlidersHorizontal, Sun, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { BudgetStrip, HowItWorks, MapBusy, SkillPicker } from "./pre-setup-parts";
import { PlanHistory, RouteChanges } from "./plan-history";
import { VendorCostDialog, type CostVendor } from "@/components/vendors/vendor-cost-dialog";
import { DragCarousel } from "@/components/ui/drag-carousel";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { findPlace, useAddBase, useBases, useCost, usePlanHistory, usePlanShops, useReadiness, useRoadPath, useSetPlanVendorRate, useSuggestPlan, type Channel, type CostView, type PlanHistoryRow, type PlanLeg, type PlannerMode, type SuggestResult } from "@/lib/api/costing";
import { useRates } from "@/lib/api/recce-cost";
import { useActiveVendors, useRateReport, useVendorSkills, type Vendor } from "@/lib/api/vendors";
import { todayIst } from "@/lib/format";
import { cn } from "@/lib/utils";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const MODES: { key: PlannerMode; label: string; hint: string }[] = [
  { key: "BOTH", label: "Both", hint: "Cheaper one for each area" },
  { key: "VENDOR", label: "Vendors", hint: "Always a vendor where one covers the area" },
  { key: "IN_HOUSE", label: "In-house", hint: "Recce team does every area" },
];

const nightsOf = (start: string, end: string) => (start.length >= 10 && end.length >= 10 ? Math.max(0, Math.round((Date.parse(`${end.slice(0, 10)}T00:00:00Z`) - Date.parse(`${start.slice(0, 10)}T00:00:00Z`)) / 86_400_000)) : 0);
type Sched = { sd: string; st: string; ed: string; et: string };

/** The heading of one setup column: a soft icon tile and the title (as in the plan reference), with an optional note at the right. */
function SetupHead({ icon: Icon, title, right }: { icon: LucideIcon; title: string; right?: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-navy">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-navy"><Icon className="size-4" aria-hidden /></span>
        <span className="truncate">{title}</span>
      </h3>
      {right}
    </div>
  );
}

/**
 * The recce dates. The day's start and end time are set once by Admin (Recce Cost), so only the two dates are asked here.
 * From and To sit side by side when this column is wide enough (container query on the column itself), else one under the other.
 */
function RecceDates({ value, onChange, canEdit, busy, dayText }: { value: Sched; onChange: (v: Sched) => void; canEdit: boolean; busy: boolean; dayText: string | null }) {
  const set = (k: "sd" | "ed", v: string) => onChange({ ...value, [k]: v });
  const filled = !!(value.sd && value.ed);
  const bad = filled && `${value.ed}T${value.et}` <= `${value.sd}T${value.st}`;
  return (
    <div aria-label="Recce dates" className="@container space-y-2.5">
      <SetupHead icon={CalendarDays} title="Recce dates" right={busy ? <span role="status" className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-navy">Recalculating…</span> : undefined} />
      {/* The app's one date box: click opens the calendar, past days are greyed (a date already saved in the past is still shown). */}
      <div className="grid grid-cols-1 gap-2.5 @[15rem]:grid-cols-2">
        <div><label htmlFor="sc-sd" className="mb-1 block text-xs font-medium text-muted-foreground">From</label><DateInput id="sc-sd" className="min-w-0 px-2 text-[0.8rem]" disabled={!canEdit} value={value.sd} allowPast={!!value.sd && value.sd < todayIst()} onChange={(v) => set("sd", v)} /></div>
        <div><label htmlFor="sc-ed" className="mb-1 block text-xs font-medium text-muted-foreground">To</label><DateInput id="sc-ed" className="min-w-0 px-2 text-[0.8rem]" disabled={!canEdit} value={value.ed} {...(value.sd ? { min: value.sd } : {})} allowPast={!!value.ed && value.ed < todayIst()} onChange={(v) => set("ed", v)} aria-invalid={bad || undefined} />{bad && <p role="alert" className="mt-1 text-xs text-danger">End must be after the start</p>}</div>
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {dayText && <span className="flex items-center gap-1.5"><Clock className="size-3.5 shrink-0" aria-hidden /> {dayText} <span className="whitespace-nowrap">(set in Admin)</span></span>}
        {filled && !bad && <span className="rounded-full bg-secondary px-2 py-0.5 font-medium text-navy">{nightsOf(`${value.sd}T${value.st}`, `${value.ed}T${value.et}`) + 1} calendar day(s)</span>}
      </p>
    </div>
  );
}

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
type OrderShop = { name: string; lat: number | null; lng: number | null; location?: string; pincode?: string; address?: string };
const low = (s?: string) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
/**
 * Stops in the order that makes the whole trip shortest: nearest-next first, then 2-opt (reverse any stretch that shortens the trip)
 * until nothing improves. `closed` = the team comes back to the start point (a round trip); otherwise the last stop is free.
 * The backend (`nearestOrder`) runs the same steps, so the list, pins, arrows and km agree.
 */
function tourOrder<T extends { lat: number; lng: number }>(origin: { lat: number; lng: number }, points: T[], closed: boolean): T[] {
  const left = [...points];
  const out: T[] = [];
  let here: { lat: number; lng: number } = origin;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (km(here, left[i]!) < km(here, left[best]!)) best = i;
    const [stop] = left.splice(best, 1);
    out.push(stop!);
    here = stop!;
  }
  const n = out.length;
  if (n < 3) return out;
  for (let pass = 0; pass < 50; pass++) {
    let better = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = i === 0 ? origin : out[i - 1]!;
        const after = j === n - 1 ? (closed ? origin : null) : out[j + 1]!;
        const now = km(before, out[i]!) + (after ? km(out[j]!, after) : 0);
        const swapped = km(before, out[j]!) + (after ? km(out[i]!, after) : 0);
        if (swapped < now - 1e-9) { out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse()); better = true; }
      }
    }
    if (!better) break;
  }
  return out;
}
/**
 * Shop ids in visiting order. Shops at the same map point form one stop (they are the same area), stops are visited in the shortest round trip
 * from the start point (nearest-next improved by 2-opt), and inside a stop shops with the same pincode / street text sit together. A shop without a point
 * is placed next to the shops of its pincode (else its town); the rest go last, grouped the same way.
 */
export function routeOrder(ids: string[], byId: Map<string, OrderShop>, origin: { lat: number; lng: number } | null, closed = true): string[] {
  const get = (id: string) => byId.get(id);
  const sortKey = (id: string) => `${get(id)?.pincode ?? ""}|${low(get(id)?.address)}|${low(get(id)?.name)}`;
  const byKey = (a: string, b: string) => sortKey(a).localeCompare(sortKey(b));
  const stops = new Map<string, { lat: number; lng: number; ids: string[] }>();
  const loose: string[] = [];
  for (const id of ids) {
    const s = get(id);
    if (!s || s.lat == null || s.lng == null) { loose.push(id); continue; }
    const k = `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
    const stop = stops.get(k) ?? { lat: s.lat, lng: s.lng, ids: [] };
    stop.ids.push(id);
    stops.set(k, stop);
  }
  const out: string[] = [];
  const first = origin ?? (stops.size ? { lat: [...stops.values()][0]!.lat, lng: [...stops.values()][0]!.lng } : null);
  if (first) for (const stop of tourOrder(first, [...stops.values()], closed)) out.push(...stop.ids.sort(byKey));
  // Shops with no point: after the last shop with the same pincode, else the same town; otherwise at the end.
  const rest: string[] = [];
  for (const id of loose.sort(byKey)) {
    const s = get(id);
    const same = (o: string) => (!!s?.pincode && get(o)?.pincode === s.pincode) || (!s?.pincode && !!s?.location && low(get(o)?.location) === low(s.location));
    let at = -1;
    out.forEach((o, i) => { if (same(o)) at = i; });
    if (at >= 0) out.splice(at + 1, 0, id); else rest.push(id);
  }
  return [...out, ...rest];
}
/**
 * Short pieces of the road line that carry a direction arrow, so the order the team drives (start point, shop 1, shop 2, ... and back)
 * can be followed on the road itself. Each leg between two stops gets one to three arrows, placed along its own part of the line.
 */
function roadArrows(path: [number, number][], stopRoads: { lat: number; lng: number }[]): [number, number][][] {
  if (path.length < 2) return [];
  const idx: number[] = [];
  let from = 0;
  for (const p of stopRoads) {
    let best = from, bestD = Infinity;
    for (let i = from; i < path.length; i++) { const d = (path[i]![0] - p.lat) ** 2 + (path[i]![1] - p.lng) ** 2; if (d < bestD) { bestD = d; best = i; } }
    idx.push(best);
    from = best;
  }
  const cuts = [0, ...idx, path.length - 1];
  const out: [number, number][][] = [];
  for (let k = 1; k < cuts.length; k++) {
    const a = cuts[k - 1]!, b = cuts[k]!;
    if (b - a < 1) continue;
    const n = Math.max(1, Math.min(3, Math.floor((b - a) / 40)));
    for (let t = 1; t <= n; t++) {
      const m = Math.min(path.length - 2, a + Math.floor(((b - a) * t) / (n + 1)));
      out.push([path[m]!, path[m + 1]!]);
    }
  }
  return out;
}
const PALETTE = ["#1e3a8a", "#b45309", "#047857", "#6d28d9", "#be123c", "#0e7490", "#4d7c0f", "#9a3412", "#4338ca", "#475569"];
const IN_COLOR = "#1e3a8a";
const VENDOR_COLOR = "#0f766e";

type FieldPlan = NonNullable<SuggestResult["proposals"][number]["fieldPlan"]>;
interface Option { total: number; perShop: number; lines: { label: string; amount: number; how?: string; edited?: string }[]; shopCount?: number; note?: string; plan?: FieldPlan | null; firstKm?: number | null; byBus?: boolean; stayForced?: boolean; nights?: number }
/** A shared run as the screen shows it. `areas` are in the order the team visits them; km / total = the area's share of the run, soloKm / soloTotal = on its own round trip (null when not known). */
interface TripArea { key: string; name: string; shops: number; km: number | null; total: number | null; soloKm: number | null; soloTotal: number | null }
interface TripView { number: number | null; areas: TripArea[]; shops: number; km: number; /** The whole run, in-house. */ cost: number | null; /** The same routes done separately (the cheaper of team or vendor for each). */ apart: number | null; saving: number | null }
interface AreaCard {
  key: string; name: string; district: string; shops: string[]; routeKm: number; saved: boolean;
  channel: Channel | null; vendorId: string | null; vendorName: string | null;
  inHouse: Option; vendor: Option | null; reasons: string[]; warnings: string[];
  /** Set when this route is done in ONE run with other routes (start point, route, route, back): its km, days and cost are its share of the run. */
  trip: TripView | null;
  /** The chosen vendor's travelling (far) cost: `available` = the vendor really is far from the shops, `on` = Operations switched it on. */
  far: { on: boolean; available: boolean; normal: number; farRate: number; km: number | null } | null;
  /** The vendors offered for this route (works in the area / nearest / lowest cost), with their saved price. */
  candidates: { vendorId?: string; name: string; rate: number; total: number; km: number | null; tags: string[]; place: string | null; skills: string[]; farAvailable?: boolean; farRate?: number }[];
  /** The small badge on the chosen tile: "Selected" (what the saved plan has), "Not saved" (changed here), "★ Suggested" (the engine's pick, nothing saved yet). */
  mark?: string;
}
const costOf = (c: AreaCard) => (c.channel === "VENDOR" && c.vendor ? c.vendor.total : c.inHouse.total);
/** The district a route is listed under (the district filter above the routes). */
const districtOf = (c: AreaCard) => c.district || "Other";

// Sizes here are plain; the whole app scales with the screen through the root font size (globals.css).
const F = {
  body: "text-sm",
  small: "text-xs",
  title: "text-base",
  big: "text-xl",
};

/**
 * A gradient border that runs round the edge and blinks on and off (a hard blink, not a fade), so the cheaper way is seen at once.
 * Only the border blinks: the tile and its text stay fully visible. Still when the user prefers less motion.
 */
function Glow({ on, children }: { on: boolean; children: React.ReactNode }) {
  if (!on) return <div className="h-full min-w-0 rounded-xl">{children}</div>;
  return (
    <div className="relative h-full min-w-0 overflow-hidden rounded-xl bg-border p-[2px]">
      <span aria-hidden className="hard-blink absolute inset-0">
        <span className="absolute -inset-[60%] animate-[spin_2.6s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_200deg,#0f766e_290deg,#2563eb_330deg,#f59e0b_352deg,transparent_360deg)] motion-reduce:animate-none" />
      </span>
      <div className="relative h-full rounded-[10px] bg-surface">{children}</div>
    </div>
  );
}

/** One way of doing the route as a tile to pick: who, the price, and a short badge. The picked tile is outlined. */
function ChoiceTile({ title, sub, total, perShop, color, active, cheapest, badge, onPick, empty, onEditRate, onExport, exporting }: { title: string; sub?: string | undefined; total?: number; perShop?: number; color: string; active: boolean; cheapest?: boolean; badge?: string | undefined; onPick?: (() => void) | undefined; empty?: string; /** Changes the price per shop (vendor tile). */ onEditRate?: (() => void) | undefined; /** Downloads the vendor's rate history PDF for this route (vendor tile). */ onExport?: (() => void) | undefined; exporting?: boolean | undefined }) {
  const body = empty ? <p className="mt-1 text-xs text-muted-foreground">{empty}</p> : (
    <>
      <span className="truncate text-xs text-muted-foreground" title={sub}>{sub}</span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-lg font-semibold tabular-nums text-navy">{inr(total ?? 0)}</span>
        <span className="text-xs text-muted-foreground">{inr(perShop ?? 0)} / shop</span>
        {onEditRate && (
          <button type="button" data-no-open onClick={(e) => { e.stopPropagation(); onEditRate(); }} aria-label={`Edit price per shop of ${title}`}
            className="inline-flex cursor-pointer items-center gap-1 self-center rounded-md border border-royal/30 px-1.5 py-0.5 text-[11px] font-semibold text-royal hover:bg-royal hover:text-white">
            <Pencil className="size-3" aria-hidden /> Edit rate
          </button>
        )}
        {onExport && (
          <button type="button" data-no-open disabled={exporting} onClick={(e) => { e.stopPropagation(); onExport(); }} aria-label={`Download rate history PDF of ${title}`} title="Cost history, approvals and this route with map links"
            className="inline-flex cursor-pointer items-center gap-1 self-center rounded-md border border-royal/30 px-1.5 py-0.5 text-[11px] font-semibold text-royal hover:bg-royal hover:text-white disabled:cursor-wait disabled:opacity-60">
            {exporting ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <FileDown className="size-3" aria-hidden />} PDF
          </button>
        )}
        {cheapest && <span className="ml-auto rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Cheapest</span>}
      </span>
    </>
  );
  return (
    <Glow on={!!cheapest}><div data-tile onClick={onPick}
      className={cn("flex h-full w-full min-w-0 flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors", cheapest && "border-transparent", onPick && "cursor-pointer", active ? "border-navy bg-muted/50 ring-2 ring-navy/15" : "border-border hover:bg-muted/30", !onPick && "cursor-default hover:bg-transparent")}>
      {/* The radio is the way in for the keyboard; a click anywhere on the tile does the same. */}
      <button type="button" role="radio" aria-checked={active} disabled={!onPick} className="flex w-full min-w-0 items-center gap-1.5 text-left text-sm font-semibold text-navy enabled:cursor-pointer">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        <span className="truncate">{title}</span>
        {badge && <span className="ml-auto shrink-0 rounded-full bg-navy px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">{badge}</span>}
      </button>
      {body}
    </div></Glow>
  );
}

/** The rows that make up the price of the picked way, each with how it was worked out, then the total and the price per shop. */
function CostTable({ opt, title }: { opt: Option; title: string }) {
  const lines = opt.lines.length ? opt.lines : [{ label: "Recce charge", how: opt.note, amount: opt.total } as Option["lines"][number]];
  const sum = lines.reduce((a, l) => a + l.amount, 0);
  return (
    <details open className={cn("text-muted-foreground", F.small)}>
      <summary className="cursor-pointer select-none font-medium text-navy">How {inr(opt.total)} is worked out · {title}</summary>
      <div className="mt-2 overflow-hidden rounded-lg border border-border">
        {lines.map((l) => (
          <div key={l.label} className="flex items-start justify-between gap-3 border-b border-border/70 px-3 py-2 last:border-b-0">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-1.5 font-medium text-navy">{l.label}{l.edited && <span className="rounded bg-[#fff7ed] px-1.5 text-[10px] font-semibold uppercase text-approval" title={l.edited}>edited</span>}</p>
              {l.how && <p className="mt-0.5 break-words text-xs leading-snug">{l.how}</p>}
            </div>
            <span className="shrink-0 font-semibold tabular-nums text-navy">{inr(l.amount)}</span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 bg-muted/60 px-3 py-2 font-semibold text-navy"><span>{Math.abs(sum - opt.total) > 0.5 ? "Total (shared with other clients)" : "Total"}</span><span className="tabular-nums">{inr(opt.total)}</span></div>
        {opt.shopCount ? <div className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs"><span>Per shop: {inr(opt.total)} ÷ {opt.shopCount} shop{opt.shopCount === 1 ? "" : "s"}</span><span className="tabular-nums">{inr(opt.perShop)}</span></div> : null}
      </div>
    </details>
  );
}

type Candidate = AreaCard["candidates"][number];
/**
 * "Vendors with cost" of one route: the vendors offered for it (nearest first) and a search box that filters that list by vendor name, vendor ID,
 * mobile number or cost. The offered list is capped, so while something is typed it also looks through every vendor with a cost in Vendor master.
 */
function VendorsWithCost({ c, vendors, canEdit, busy, onPick }: { c: AreaCard; vendors: Vendor[]; canEdit: boolean; busy: boolean; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const master = useMemo(() => new Map(vendors.map((v) => [v._id, v])), [vendors]);
  // The number on a row is the vendor's place in the full nearest-first list, so it stays the same while the list is filtered.
  const ranked = useMemo(
    () => c.candidates.filter((v) => v.name !== c.vendorName).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.total - b.total).map((v, i) => ({ v, rank: i + 1 })),
    [c.candidates, c.vendorName],
  );
  const shown = useMemo(() => !t ? ranked : ranked.filter(({ v }) => {
    const m = v.vendorId ? master.get(v.vendorId) : undefined;
    return [v.name, m?.code, m?.mobile, v.place, String(v.rate), String(v.total)].some((x) => (x ?? "").toLowerCase().includes(t));
  }), [ranked, master, t]);
  const others = useMemo(() => {
    if (!t) return [];
    const offered = new Set(c.candidates.map((v) => v.vendorId));
    return vendors
      .filter((v) => v.ratePerShop != null && !!v.zohoContactId && !offered.has(v._id) && v._id !== c.vendorId && v.name !== c.vendorName)
      .filter((v) => [v.name, v.code, v.mobile, String(v.ratePerShop)].some((x) => (x ?? "").toLowerCase().includes(t)))
      .sort((x, y) => x.ratePerShop! - y.ratePerShop!)
      .slice(0, 30);
  }, [vendors, c.candidates, c.vendorId, c.vendorName, t]);
  if (!canEdit && ranked.length === 0) return null;
  const can = canEdit && !busy;
  const row = (v: Candidate, rank: number) => (
    <li key={v.vendorId ?? v.name} {...(can && v.vendorId ? { role: "button" as const, tabIndex: 0, title: "Use this vendor for this route", onClick: () => onPick(v.vendorId!), onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && onPick(v.vendorId!) } : {})} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2", can && v.vendorId && "cursor-pointer hover:bg-muted/60")}>
      <span className={cn("flex min-w-32 flex-1 items-center gap-2 font-medium text-navy", F.body)}><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-bold text-white" title={`Number ${rank} nearest`}>{rank}</span>{v.name}</span>
      <span className="tabular-nums text-navy">₹{v.rate}/shop <span className="text-muted-foreground">· {inr(v.total)}</span>{v.farAvailable && v.farRate != null && v.farRate !== v.rate && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800" title="Added only when Travelling cost is switched on for this route">far · travelling ₹{v.farRate}/shop</span>}</span>
      <span className="text-muted-foreground">{[v.place, v.km != null ? `${v.km} km` : "distance unknown", v.skills.length ? v.skills.join(", ") : "no skills saved"].filter(Boolean).join(" · ")}</span>
      <span className="flex gap-1">{v.tags.filter((g) => g !== "Lowest cost").map((g) => <span key={g} className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", g === "Not registered" || g.startsWith("Waiting") ? "bg-amber-100 text-amber-800" : g.startsWith("Rejected") ? "bg-red-100 text-red-800" : g === "Approved" ? "bg-emerald-100 text-emerald-800" : "bg-muted text-navy")}>{g === "Not registered" ? "Zoho vendor, not onboarded in CRM" : g}</span>)}</span>
    </li>
  );
  return (
    <details open className={cn("rounded-xl border border-border", F.small)}>
      <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-navy">Vendors with cost ({ranked.length}), nearest first{canEdit && <span className="ml-2 font-normal text-muted-foreground">· click one to use it for this route</span>}</summary>
      {canEdit && (
        <div className="border-t border-border p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label={`Search vendors for ${c.name}`} disabled={busy} value={q} placeholder="Search vendor by name, ID, number or cost…" autoComplete="off" className="pl-9" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} />
          </div>
        </div>
      )}
      <ul className="max-h-72 divide-y divide-border overflow-y-auto border-t border-border">
        {shown.map(({ v, rank }) => row(v, rank))}
        {others.length > 0 && <li className="bg-muted/40 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Other vendors with a cost in Vendor master</li>}
        {others.map((v) => (
          <li key={v._id}>
            <button type="button" disabled={!can} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/60 disabled:opacity-60" onClick={() => onPick(v._id)}>
              <span className="min-w-0"><span className="block truncate font-medium text-navy">{v.name}</span><span className="block truncate text-xs text-muted-foreground">{v.code} · {showMobile(v.mobile)}</span></span>
              <span className="shrink-0 font-semibold tabular-nums text-navy">₹{v.ratePerShop}/shop</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && others.length === 0 && <li className="px-3 py-2 text-muted-foreground">{t ? "No vendor with a cost matches." : "No other vendor with a cost for this route."}</li>}
      </ul>
    </details>
  );
}

/** The in-house trip at a glance: the days and shops of each day, and the accommodation switch (the night away and its cost). */
function TripPlan({ c, canEdit, busy, onStay }: { c: AreaCard; canEdit: boolean; busy: boolean; onStay: (on: boolean) => void }) {
  const p = c.inHouse.plan;
  const nights = c.saved ? (c.inHouse.nights ?? 0) : (p?.nights ?? c.inHouse.nights ?? 0);
  const on = nights > 0;
  const needed = !c.saved && !!p?.stayNeeded;
  const why = needed
    ? (c.inHouse.byBus && c.inHouse.firstKm ? `Needed: the first shop is ${c.inHouse.firstKm} km away, so the day goes in travel` : `Needed: ${c.shops.length} shops do not fit one day`)
    : on ? (c.saved ? `${nights} night${nights > 1 ? "s" : ""} away` : "One night away, food for each day")
    : p?.dayTrip ? `Not needed: a bus day trip, leaves ${p.startTime}, back the same day by ${p.endTime}`
    : p ? `Not needed: the shops fit one day, back the same evening` : "Switch on if the team must stay overnight";
  const canToggle = canEdit && !busy && !needed;
  const toggle = () => onStay(!on);
  return (
    <div className={cn("rounded-xl border border-border bg-muted/30 p-3", F.small)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("font-semibold text-navy", F.body)}>Trip plan</p>
        {p && <p className="text-muted-foreground">{p.dayTrip ? `Day trip ${p.startTime}–${p.endTime}` : `${p.workStart}–${p.workEnd} a day`} · {p.minutesPerShop} min a shop · {p.shopsPerFullDay} shops fit a full day</p>}
      </div>
      {p && (
        // One line however many days there are: drag it, or use the arrows that appear when some days are hidden.
        <DragCarousel compact label="Shops each day" className="mt-2">
          <ol className="flex shrink-0 items-center gap-1.5">
            {p.perDay.map((n, i) => (
              <li key={i} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <span className="rounded-lg bg-white px-2.5 py-1 font-medium text-navy shadow-soft"><Sun className="mr-1 inline size-3.5 text-planning" aria-hidden />Day {i + 1} · {n} shop{n === 1 ? "" : "s"}</span>
                {i < p.perDay.length - 1 && <span className="flex items-center gap-1 text-muted-foreground"><BedDouble className="size-3.5" aria-hidden />night</span>}
              </li>
            ))}
          </ol>
        </DragCarousel>
      )}
      {c.channel !== "VENDOR" && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-border bg-white px-3 py-2">
          <BedDouble className="size-5 shrink-0 text-navy" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className={cn("font-semibold text-navy", F.body)}>Accommodation</p>
            <p className="text-muted-foreground">{why}</p>
          </div>
          <button type="button" role="switch" aria-checked={on} aria-label="Accommodation needed" disabled={!canToggle} onClick={toggle}
            className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60", on ? "bg-navy" : "bg-border")}>
            <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The vendor's travelling cost (far price). Off by default and never added by distance alone: shown only when the chosen vendor really is
 * far from the shops, and added only when Operations switches it on. On a saved plan the change needs a reason and goes to the history.
 */
function FarPriceRow({ c, canEdit, busy, onFar }: { c: AreaCard; canEdit: boolean; busy: boolean; onFar: (on: boolean, reason?: string) => void }) {
  const f = c.far;
  const [ask, setAsk] = useState<boolean | null>(null);
  const [why, setWhy] = useState("");
  if (!f || !f.available) return null;
  const toggle = () => (c.saved ? setAsk(!f.on) : onFar(!f.on));
  const done = () => { onFar(ask!, why.trim()); setAsk(null); setWhy(""); };
  return (
    <div className={cn("rounded-xl border border-border bg-muted/30 p-3", F.small)}>
      <div className="flex items-center gap-3">
        <MapPin className="size-5 shrink-0 text-navy" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className={cn("font-semibold text-navy", F.body)}>Travelling cost</p>
          <p className="text-muted-foreground">{c.vendorName} is {f.km != null ? `${f.km} km` : "far"} from these shops. {f.on ? `Travelling price ${inr(f.farRate)} a shop is added.` : `Normal ${inr(f.normal)} a shop. Switch on to use ${inr(f.farRate)} a shop.`}</p>
        </div>
        <button type="button" role="switch" aria-checked={f.on} aria-label="Add the vendor's travelling cost" disabled={!canEdit || busy} onClick={toggle}
          className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60", f.on ? "bg-navy" : "bg-border")}>
          <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", f.on ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>
      {ask !== null && (
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
          <div className="min-w-48 flex-1"><label htmlFor={`far-why-${c.key}`} className="mb-1 block text-xs font-medium text-muted-foreground">Why {ask ? "add" : "remove"} the travelling cost? <span className="text-danger">*</span></label>
            <Input id={`far-why-${c.key}`} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Vendor must travel from Chennai" /></div>
          <Button size="sm" disabled={why.trim().length < 3 || busy} onClick={done}>Save</Button>
          <Button size="sm" variant="outline" onClick={() => { setAsk(null); setWhy(""); }}>Cancel</Button>
        </div>
      )}
    </div>
  );
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The two ways to do a route that could share a run: join the run, or go alone from the start point and back. Two big buttons with what each means in km and rupees. */
function RunChoice({ shared, sharedSub, aloneSub, disabled, onPick }: { shared: boolean; sharedSub: string; aloneSub: string; disabled: boolean; onPick: (shared: boolean) => void }) {
  const tile = (on: boolean, title: string, sub: string, pick: boolean) => (
    <button type="button" role="radio" aria-checked={on} disabled={disabled || on} onClick={() => onPick(pick)}
      className={cn("flex min-w-0 flex-col items-start rounded-lg border px-3 py-1.5 text-left transition-colors", on ? "border-navy bg-white shadow-soft ring-1 ring-navy/30" : "border-border bg-white/60 hover:border-navy/40 disabled:opacity-60")}>
      <span className="flex items-center gap-1.5 font-semibold text-navy"><span className={cn("grid size-3.5 place-items-center rounded-full border", on ? "border-navy" : "border-muted-foreground/50")} aria-hidden>{on && <span className="size-2 rounded-full bg-navy" />}</span>{title}</span>
      <span className="mt-0.5 w-full truncate text-muted-foreground" title={sub}>{sub}</span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label="How is this route done" className="grid grid-cols-1 gap-1.5 @md:grid-cols-2">
      {tile(shared, "One shared trip", sharedSub, true)}
      {tile(!shared, "Its own round trip", aloneSub, false)}
    </div>
  );
}

/**
 * A route that is one stop of a shared run, in plain words: where the team goes (start point, route, route, start point), what the whole run
 * costs against doing the routes separately, this route's part of it, and the choice between the shared trip and an own round trip.
 */
function TripPanel({ c, start, canEdit, busy, onSeparate }: { c: AreaCard; start: string; canEdit: boolean; busy: boolean; onSeparate: (on: boolean) => void }) {
  const t = c.trip!;
  const me = t.areas.find((a) => a.key === c.key);
  const others = t.areas.filter((a) => a.key !== c.key).map((a) => a.name).join(" + ");
  const part = me?.km ?? c.routeKm;
  return (
    <div className="space-y-2 rounded-lg border border-navy/15 bg-navy/5 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="flex items-center gap-1.5 font-semibold text-navy"><Route className="size-4 shrink-0" aria-hidden />{t.number ? `Trip ${t.number}: ` : ""}one trip for {t.areas.length} routes</p>
        <p className="font-medium text-navy">{t.shops} shops · about {Math.round(t.km)} km in all</p>
      </div>
      {/* Where the team goes. One line however many routes there are (drag it, or use the arrows). */}
      <div data-no-open><DragCarousel compact label="Where the team goes in this trip">
        <ol className="flex shrink-0 items-center gap-1 whitespace-nowrap">
          {[{ key: "start", name: start, sub: "start" }, ...t.areas.map((a) => ({ key: a.key, name: a.name, sub: `${a.shops} shop${a.shops > 1 ? "s" : ""}` })), { key: "back", name: start, sub: "back" }].map((s, i, all) => (
            <li key={`${s.key}-${i}`} className="flex shrink-0 items-center gap-1">
              <span className={cn("rounded-md px-2 py-0.5 font-medium", s.key === c.key ? "bg-navy text-white" : s.key === "start" || s.key === "back" ? "bg-muted text-muted-foreground" : "bg-white text-navy shadow-soft")}>{s.name}<span className={cn("ml-1 font-normal", s.key === c.key ? "text-white/80" : "text-muted-foreground")}>{s.sub}</span></span>
              {i < all.length - 1 && <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />}
            </li>
          ))}
        </ol>
      </DragCarousel></div>
      <p className="text-muted-foreground">
        {t.cost != null && t.apart != null
          ? <>Together this trip costs <b className="text-navy">{inr(t.cost)}</b>. Done separately the same routes would cost {inr(t.apart)} (the cheaper of team or vendor for each){t.saving ? <>, so it saves <b className="text-navy">{inr(t.saving)}</b></> : null}. </>
          : t.cost != null ? <>Together this trip costs <b className="text-navy">{inr(t.cost)}</b>. </> : null}
        This route has {c.shops.length} of the {t.shops} shops, so it pays {r1(part)} of the {Math.round(t.km)} km. The In-house price below is that part only, not the whole trip.
      </p>
      <RunChoice shared sharedSub={`with ${others || "another route"} · ${Math.round(t.km)} km together`} aloneSub={me?.soloKm != null ? `${r1(me.soloKm)} km${me.soloTotal != null ? ` · ${inr(me.soloTotal)} for this route alone` : " on its own"}` : "from the start point and back, alone"}
        disabled={!canEdit || busy || c.saved} onPick={(shared) => { if (!shared) onSeparate(true); }} />
    </div>
  );
}

function Card({ c, start, color, hot, onHot, selected, onSelect, shopNames, shopList, focusId, placingId, onFocusShop, onMap, canEdit, vendors, onPreview, onStay, onFar, onSeparate, separated, stayBusy, edits, busy, onEditRate, onExportPdf, exporting }: {
  c: AreaCard; start: string; color: string; hot: boolean; onHot: (on: boolean) => void; selected: boolean; onSelect: () => void; shopNames: string[]; shopList: { id: string; name: string; pinned: boolean }[]; focusId: string | null; placingId: string | null; onFocusShop: (id: string) => void; onMap: number; canEdit: boolean; vendors: Vendor[];
  onPreview: (channel: Channel, vendorId?: string) => void; onStay: (on: boolean) => void; onFar: (on: boolean, reason?: string) => void; onSeparate: (on: boolean) => void; separated: boolean; stayBusy: boolean; edits: PlanHistoryRow[]; busy: boolean; onEditRate?: (() => void) | undefined; onExportPdf?: (() => void) | undefined; exporting: boolean;
}) {
  /** A pick is only held on this page; it is saved (and written to the planning history) when "Save & Allocate" is pressed. */
  const pick = (channel: Channel, vendorId?: string) => onPreview(channel, vendorId);
  /** Click on the card body: a tile opens the details (never closes them); a control (button, input, switch) does only its own job; anything else shows / hides the details. */
  const cardClick = (e: React.MouseEvent<HTMLElement>) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-no-open]")) return;
    if (t.closest("[data-tile]")) { if (!selected) onSelect(); return; }
    if (t.closest("button, a, input, select, textarea, label, summary, [role=switch], [role=radio], [role=button]")) return;
    onSelect();
  };
  const inCheaper = !c.vendor || c.inHouse.total <= c.vendor.total;
  const useVendor = c.channel === "VENDOR" && !!c.vendor;
  const gap = c.vendor ? Math.abs(c.inHouse.total - c.vendor.total) : 0;
  const warn = c.warnings.length;
  const meta = [`${c.shops.length} shop${c.shops.length > 1 ? "s" : ""}${onMap < c.shops.length ? ` (${onMap} on map)` : ""}`, c.trip ? `this route's part: ${r1(c.routeKm)} of the ${Math.round(c.trip.km)} km trip` : c.routeKm > 0 ? `${Math.round(c.routeKm * 100) / 100} km round trip` : "", c.vendor && gap > 0 ? `${inCheaper ? "in-house" : "vendor"} saves ${inr(gap)}` : ""].filter(Boolean).join(" · ");
  return (
    <article data-area={c.key} onMouseEnter={() => onHot(true)} onMouseLeave={() => onHot(false)} style={{ borderLeftColor: color }}
      className={cn("@container min-w-0 rounded-xl border border-l-4 bg-surface shadow-soft transition-shadow", selected ? "border-navy ring-2 ring-navy/20" : hot ? "border-navy/50 shadow-card" : "border-border")}>
      {/* The title row: the route, its shops and km. Click it to show the route on the map and open the details (trip plan, cost table, vendors). */}
      <button type="button" aria-expanded={selected} aria-controls={`area-body-${c.key}`} onClick={onSelect} className="flex w-full items-center gap-3 rounded-t-xl px-3 py-2.5 text-left hover:bg-muted/30">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn("truncate font-semibold text-navy", F.title)}>{c.name}</span>
            {c.trip && <span title={`Done in one trip with ${c.trip.areas.filter((a) => a.key !== c.key).map((a) => a.name).join(", ")}`} className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-navy/10 px-1.5 py-0.5 text-[10px] font-semibold text-navy"><Route className="size-3" aria-hidden />Trip{c.trip.number ? ` ${c.trip.number}` : ""}</span>}
            {warn > 0 && <span title={c.warnings.join("\n")} className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fff7ed] px-1.5 py-0.5 text-[10px] font-semibold text-approval"><TriangleAlert className="size-3" aria-hidden />{warn}</span>}
          </span>
          <span className={cn("block truncate text-muted-foreground", F.small)} title={meta}>{meta}</span>
        </span>
        <span className={cn("flex shrink-0 items-center gap-1 text-muted-foreground", F.small)}>{selected ? "Less" : "Details"}<ChevronDown className={cn("size-4 transition-transform", selected && "rotate-180")} aria-hidden /></span>
      </button>
      {/* In-house against vendor: always in view, so the choice is made without opening anything. A click anywhere on this part of the card shows / hides the details;
          picking a tile also opens them; switches, inputs and buttons only do their own job. */}
      <div className="cursor-pointer space-y-2 px-3 pb-3" onClick={cardClick}>
        {c.trip && <TripPanel c={c} start={start} canEdit={canEdit} busy={busy || stayBusy} onSeparate={onSeparate} />}
        {!c.trip && separated && !c.saved && (
          <div className={cn("space-y-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2", F.small)}>
            <p className="flex items-center gap-1.5 font-semibold text-navy"><Route className="size-4 shrink-0" aria-hidden />You kept this route on its own round trip</p>
            <RunChoice shared={false} sharedSub="joins a route beside it when that costs less" aloneSub={c.routeKm > 0 ? `${r1(c.routeKm)} km from the start point and back, alone` : "from the start point and back, alone"}
              disabled={!canEdit || busy || stayBusy} onPick={(shared) => { if (shared) onSeparate(false); }} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2" role="radiogroup" aria-label="Who does this route">
          <ChoiceTile title="In-house team" sub={c.inHouse.note} total={c.inHouse.total} perShop={c.inHouse.perShop} color={IN_COLOR} active={c.channel === "IN_HOUSE"} cheapest={inCheaper && !!c.vendor} badge={c.channel === "IN_HOUSE" ? c.mark : undefined} onPick={canEdit && !busy ? () => pick("IN_HOUSE") : undefined} />
          <ChoiceTile title={c.vendorName ?? "Vendor"} sub={c.vendor?.note} {...(c.vendor ? { total: c.vendor.total, perShop: c.vendor.perShop } : { empty: "No vendor with a cost in Vendor master for this route. Add costs in Vendors → Vendor master" })} color={VENDOR_COLOR} active={c.channel === "VENDOR"} cheapest={!!c.vendor && !inCheaper} badge={c.channel === "VENDOR" ? c.mark : undefined} onPick={canEdit && !busy && c.vendorId ? () => pick("VENDOR", c.vendorId!) : undefined} onEditRate={c.vendor && !busy ? onEditRate : undefined} onExport={c.vendor && !busy ? onExportPdf : undefined} exporting={exporting} />
        </div>
        {c.channel === "VENDOR" && <FarPriceRow key={`${c.key}-${c.vendorId}`} c={c} canEdit={canEdit} busy={busy || stayBusy} onFar={onFar} />}
      </div>
      {selected && (
      <div id={`area-body-${c.key}`} className="space-y-3 border-t border-border p-3">
      <details open={shopNames.length <= 6} data-shop-list className={cn("text-muted-foreground", F.small)}>
        <summary className="cursor-pointer select-none font-medium text-navy">Shops in visiting order ({shopNames.length})</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          {shopList.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => onFocusShop(s.id)} aria-pressed={focusId === s.id || placingId === s.id} title={s.pinned ? "Show on the map" : "Not on the map yet. Click to place it"}
                className={cn("rounded px-1 text-left hover:bg-muted", (focusId === s.id || placingId === s.id) && "bg-navy font-medium text-white hover:bg-navy")}>
                {s.name}
              </button>
              {!s.pinned && <span className="ml-1.5 rounded bg-[#fff7ed] px-1.5 text-[10px] font-semibold text-approval">{placingId === s.id && canEdit ? "Click the map to place" : "no pin"}</span>}
            </li>
          ))}
        </ol>
      </details>

      {(c.inHouse.plan || !c.saved || c.channel === "IN_HOUSE") && <TripPlan c={c} canEdit={canEdit} busy={busy || stayBusy} onStay={onStay} />}
      <CostTable opt={useVendor ? c.vendor! : c.inHouse} title={useVendor ? (c.vendorName ?? "Vendor") : "In-house team"} />
      {edits.length > 0 && (
        <details className={cn("rounded-xl border border-border", F.small)}>
          <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-navy">Changes to this route ({edits.length})</summary>
          <div className="border-t border-border"><RouteChanges rows={edits} area={c.name} /></div>
        </details>
      )}

      <VendorsWithCost c={c} vendors={vendors} canEdit={canEdit} busy={busy} onPick={(id) => pick("VENDOR", id)} />

      {(c.reasons.length > 0 || c.warnings.length > 0) && (
        <details className={cn("text-muted-foreground", F.small)}>
          <summary className="cursor-pointer select-none text-navy">Why this suggestion</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{[...c.reasons, ...c.warnings].map((r, i) => <li key={i}>{r}</li>)}</ul>
        </details>
      )}
      </div>
      )}
    </article>
  );
}

const vendorNote = (shops: number, rate: number, source: "VENDOR" | "COMPANY" | undefined, extra: string[]) =>
  [`${shops} shop${shops > 1 ? "s" : ""} × ₹${rate}`, source === "VENDOR" ? "vendor's own rate" : "company rate (no rate saved for this vendor)", ...extra].join(" · ");

type Proposal = SuggestResult["proposals"][number];
type ProposalVendor = Proposal["vendors"][number];
/** The vendor the engine shows for a route when nobody picked one: the one it recommends, else the lowest cost (nearest on a tie). */
const bestVendor = (p: Proposal): ProposalVendor | undefined =>
  p.vendors.find((x) => x.vendorId === p.recommended.vendorId) ?? [...p.vendors].sort((a, b) => a.total - b.total || (a.nearKm ?? 1e9) - (b.nearKm ?? 1e9))[0];
/** One vendor of a route as the Vendor tile shows it: price, price per shop and how it was worked out. */
const vendorOption = (p: Proposal, v: ProposalVendor): Option => ({
  total: v.total, perShop: v.perShop, lines: [],
  note: vendorNote(p.shops, v.perShopRate, v.rateSource, [...(v.far ? [`travelling cost on: ${v.awayKm ?? ""} km from the shops`] : v.farAvailable ? [`${v.awayKm ?? ""} km from the shops, travelling cost off`] : []), ...(v.nearKm != null ? [`nearest, about ${v.nearKm} km away`] : []), ...(v.pendingRate != null ? [`₹${v.pendingRate} waiting for approval`] : []), ...(v.days ? [`about ${v.days} day${v.days > 1 ? "s" : ""}`] : []), ...(v.skills.length ? [v.skills.join(", ")] : [])]),
});
/** Every vendor offered for a route, for the "Vendors with cost" list. */
const candidatesOf = (p: Proposal): AreaCard["candidates"] =>
  p.vendors.map((x) => ({ vendorId: x.vendorId, name: x.name, rate: x.perShopRate, total: x.total, km: x.nearKm ?? null, tags: x.tags ?? [], place: x.place ?? null, skills: x.skills, farAvailable: !!x.farAvailable, farRate: x.farRate ?? x.perShopRate }));

/** What a saved plan says about each route, in the shape the engine takes: who does it, accommodation switched on, the vendor's travelling cost switched on. */
const seedOf = (legs: PlanLeg[]) => ({
  overrides: Object.fromEntries(legs.flatMap((l): [string, string][] => (l.channel === "IN_HOUSE" ? [[l.key, "IN_HOUSE"]] : l.channel === "VENDOR" && l.vendor ? [[l.key, l.vendor]] : []))),
  stays: Object.fromEntries(legs.filter((l) => l.stayOverride === true).map((l) => [l.key, true])) as Record<string, boolean>,
  fars: Object.fromEntries(legs.filter((l) => !!l.farPrice).map((l) => [l.key, true])) as Record<string, boolean>,
});

interface RateTarget { vendorId: string; areaName: string; vendor: CostVendor }

/** The Vendor master cost popup opened from a route: saving goes through the plan, so the change is written to the planning history. */
function RouteRateDialog({ projectId, target, onClose, onSaved }: { projectId: string; target: RateTarget; onClose: () => void; onSaved: (waiting: boolean) => void }) {
  const save = useSetPlanVendorRate(projectId, target.vendorId, target.areaName);
  const watched = { ...save, mutate: ((v, o) => save.mutate(v, { ...o, onSuccess: (p, ...rest) => { o?.onSuccess?.(p, ...rest); onSaved(!!p.pending); } })) as typeof save.mutate };
  return <VendorCostDialog vendor={target.vendor} save={watched} onClose={onClose} note="This is the vendor's cost in Vendor master, used by every project. Your name, the date and time, and the old and new price are saved in the planning history." />;
}

/**
 * Pre-setup (like the Smart Recce Planner): the verified shops are grouped into routes on a map; every route shows the
 * in-house team against the vendor with the cost lines and the gap between them, the budget is shown as a ring chart, and
 * Operations can use the suggestion, then change who does a route or add / remove shops. Changes go to the history.
 */
export function PreSetup({ projectId, canEdit: canEditIn, actionSlot, onProceed }: { projectId: string; canEdit: boolean; /** Where the plan summary and the plan button are drawn (the step footer bar). */ actionSlot: HTMLElement | null; /** Opens the next step (Allocate shops). */ onProceed: () => void }) {
  const toast = useToast();
  const suggest = useSuggestPlan(projectId);
  const ready = useReadiness(projectId).data;
  const cost = useCost(projectId);
  const shops = usePlanShops(projectId);
  const vendors = useActiveVendors(canEditIn);
  const { can } = useAuth();
  /** The route whose vendor price is being changed (the Vendor master cost popup). */
  const [rateFor, setRateFor] = useState<RateTarget | null>(null);
  const report = useRateReport();
  const skillList = useVendorSkills();
  const qc = useQueryClient();
  const setOrigin = useSetOrigin(projectId);
  const setCoords = useSetCoords(projectId);
  const [focusShop, setFocusShop] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["cost", projectId] });
  const [mode, setMode] = useState<PlannerMode>("BOTH");
  const [picked, setPicked] = useState<string[]>([]);
  const [require, setRequire] = useState(false);
  const [result, setResult] = useState<SuggestResult | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const [moving, setMoving] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<{ lat: number; lng: number } | null>(null);
  const [placeName, setPlaceName] = useState("");
  const bases = useBases();
  const [addr, setAddr] = useState("");
  const [finding, setFinding] = useState(false);
  const [locating, setLocating] = useState(false);
  const addBase = useAddBase();
  const saved = useMemo(() => (cost.data?.saved ? cost.data.plan.legs : []), [cost.data]);
  const first = useRef(false);
  /**
   * True once Operations changes the SETUP on this page (who does the recce, skills, start point, recce dates, accommodation, travelling cost, a shop
   * placed on the map). A different team / vendor for a route is not a flag: it is compared with what the saved plan has (see "dirty" below), so
   * choosing the saved one again takes the change back. While a plan is saved and nothing differs, "Save & Allocate" stays off.
   */
  const [changed, setChanged] = useState(false);
  const userDates = useRef(false);
  /** Operations' own pick per route on the unsaved suggestion (area key -> vendor id or IN_HOUSE); sent with "Save & Allocate". */
  const [picks, setPicks] = useState<Record<string, string>>({});
  /** Routes where Operations switched accommodation on (area key -> true); sent with every analysis so the plan adds the night and the stay cost. */
  const [stays, setStays] = useState<Record<string, boolean>>({});
  /** Routes where Operations switched the vendor's travelling (far) cost on (area key -> true); sent with every analysis. Off unless switched on. */
  const [fars, setFars] = useState<Record<string, boolean>>({});
  /** Routes Operations wants on their own round trip, never in a run shared with another route (area key -> true); sent with every analysis. */
  const [separate, setSeparate] = useState<Record<string, boolean>>({});
  const [sch, setSch] = useState<Sched>({ sd: "", st: "07:00", ed: "", et: "18:00" });
  // 2026-12-20: the engine works on one shop Slot at a time; the areas of the other slots stay in the plan.
  const [slot, setSlot] = useState(1);
  const slotList = useMemo(() => [...new Set((shops.data ?? []).map((s) => s.slot ?? 1))].sort((a, b) => a - b), [shops.data]);
  // 2026-12-22: a slot sent for approval (or approved) is read only: its saved plan is shown, nothing can change it (the backend refuses too).
  const lockOf = (n: number) => cost.data?.lockedSlots?.find((x) => x.slot === n) ?? null;
  const lock = lockOf(slot);
  const canEdit = canEditIn && !lock;
  const hist = usePlanHistory(projectId);
  const rateInfo = useRates();
  const dayText = rateInfo.data ? `Each day ${rateInfo.data.rates.workStart} – ${rateInfo.data.rates.workEnd}` : null;
  const [loc, setLoc] = useState({ busy: false, n: 0 });
  const onLocating = useCallback((busy: boolean, n: number) => setLoc((p) => (p.busy === busy && p.n === n ? p : { busy, n })), []);
  const schedule = sch.sd && sch.st && sch.ed && sch.et && `${sch.ed}T${sch.et}` > `${sch.sd}T${sch.st}` ? { start: `${sch.sd}T${sch.st}`, end: `${sch.ed}T${sch.et}` } : undefined;
  const scheduleKey = schedule ? `${schedule.start}|${schedule.end}` : "";
  const savedSchedule = cost.data?.plan.schedule ?? null;
  const loadedSchedule = useRef(false);
  const seededTimes = useRef(false);
  // Before a schedule is saved, the boxes start with the Recce day set by Admin (for example 06:00 to 18:00).
  useEffect(() => {
    if (seededTimes.current || !rateInfo.data || savedSchedule) return;
    seededTimes.current = true;
    setSch((s) => ({ ...s, st: rateInfo.data!.rates.workStart, et: rateInfo.data!.rates.workEnd }));
  }, [rateInfo.data, savedSchedule]);
  // The recce window already saved with the plan fills the boxes once.
  useEffect(() => {
    if (loadedSchedule.current || !savedSchedule) return;
    loadedSchedule.current = true;
    setSch({ sd: savedSchedule.start.slice(0, 10), st: savedSchedule.start.slice(11, 16), ed: savedSchedule.end.slice(0, 10), et: savedSchedule.end.slice(11, 16) });
  }, [savedSchedule]);
  const byId = useMemo(() => new Map((shops.data ?? []).map((s) => [s.id, s])), [shops.data]);

  type RunOver = { slot?: number; mode?: PlannerMode; skills?: string[]; require?: boolean; stays?: Record<string, boolean>; fars?: Record<string, boolean>; separate?: Record<string, boolean>; picks?: Record<string, string>; /** The first run on a saved plan: its accommodation / travelling-cost switches become the page's own once the answer is in. */ seed?: boolean };
  /**
   * Who does each route as far as this page knows: the person's own picks, and (until the setup is changed) what the saved plan has for the routes
   * not picked again. The saved choice is matched to the engine's offered vendor by id or name, because a saved route stores only its own vendor.
   */
  const savedPick = useMemo(() => {
    const m: Record<string, string> = {};
    for (const l of saved) {
      const p = result?.proposals.find((x) => x.key === l.key);
      if (!p) continue;
      const v = l.channel === "IN_HOUSE" ? "IN_HOUSE" : l.channel === "VENDOR" ? p.vendors.find((x) => (!!l.vendor && x.vendorId === l.vendor) || (!!l.vendorName && x.name === l.vendorName))?.vendorId : undefined;
      if (v) m[l.key] = v;
    }
    return m;
  }, [saved, result]);
  const effective = useMemo(() => (changed ? picks : { ...savedPick, ...picks }), [changed, picks, savedPick]);
  const payload = (apply: boolean, over?: RunOver) =>
    ({ skills: over?.skills ?? picked, requireSkills: over?.require ?? require, apply, groupBy: "area" as const, mode: over?.mode ?? mode, slot: over?.slot ?? slot, ...(schedule ? { schedule } : {}), ...(Object.keys(over?.stays ?? stays).length ? { stayAreas: over?.stays ?? stays } : {}), ...(Object.keys(over?.fars ?? fars).length ? { farAreas: over?.fars ?? fars } : {}), ...(Object.keys(over?.separate ?? separate).length ? { separateAreas: over?.separate ?? separate } : {}), ...(Object.keys(over?.picks ?? effective).length ? { overrides: over?.picks ?? effective } : {}) });
  const run = (apply: boolean, over?: RunOver, then?: () => void) =>
    suggest.mutate(payload(apply, over), {
      // Picks are sent with every analysis (a route given to a vendor is not put in a shared run); the ones that still make sense stay.
      onSuccess: (r) => {
        setPicks((cur) => (apply ? {} : Object.fromEntries(Object.entries(cur).filter(([k, v]) => r.proposals.some((p) => p.key === k && (v === "IN_HOUSE" || p.vendors.some((x) => x.vendorId === v)))))));
        if (over?.seed) { setStays(over.stays ?? {}); setFars(over.fars ?? {}); }
        if (apply) {
          // The saved plan is now what was just analysed: the saved legs are refreshed at once (so nothing flashes), and the page goes back to "nothing changed".
          const view = (r as SuggestResult & { plan?: CostView }).plan;
          if (view) qc.setQueryData(["cost", projectId], view);
          setChanged(false);
          toast("Plan saved. The changes are in the planning history");
        }
        setResult(r);
        then?.();
      },
      onError: (e) => toast(errorMessage(e), "error"),
    });
  // The comparison (in-house against the cheapest vendor of each route) appears by itself as soon as verified shops exist. On a saved plan it starts from
  // what the plan has (who does each route, accommodation, travelling cost), so the page shows the saved plan and "Save & Allocate" stays off until something changes.
  useEffect(() => {
    if (first.current || !ready?.verified || !cost.data || !canEdit) return;
    // The dates of the saved plan fill the boxes first, so the analysis uses them.
    if (saved.length && savedSchedule && !scheduleKey) return;
    first.current = true;
    if (!saved.length) { run(false); return; }
    const seed = seedOf(saved);
    run(false, { picks: seed.overrides, stays: seed.stays, fars: seed.fars, seed: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.verified, cost.data, scheduleKey, canEdit]);
  // Changing the schedule works the plan out again (a moment after the last key press). The dates loaded from the saved plan do not count as a change.
  const lastSchedule = useRef("");
  useEffect(() => {
    if (!first.current || !userDates.current || scheduleKey === lastSchedule.current) return;
    lastSchedule.current = scheduleKey;
    if (!scheduleKey) return;
    const t = setTimeout(() => run(false), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleKey]);
  /**
   * The first change of anything except the mode / skills keeps what the saved plan has for each route as the person's own picks, so a new date,
   * a switch or a start point never flips who does a route. (A new mode or skill set starts over: it is a new rule for every route.)
   */
  const freeze = () => {
    if (!changed) { setPicks(effective); setChanged(true); }
    return effective;
  };
  const change = (o: { mode?: PlannerMode; skills?: string[]; require?: boolean }) => {
    // Clicking what is already chosen changes nothing, so it does not turn "Save & Allocate" on.
    if ((!o.mode || o.mode === mode) && (!o.skills || o.skills.join("|") === picked.join("|")) && (o.require === undefined || o.require === require)) return;
    setChanged(true);
    if (o.mode) setMode(o.mode);
    if (o.skills) setPicked(o.skills);
    if (o.require !== undefined) setRequire(o.require);
    if (ready?.verified) run(false, { ...o, picks });
  };

  const rates = cost.data?.rates;
  const inHouseLines = (days: number, nights: number, km: number, travel: number, food: number, stay: number, local = 0, byBus = false, stayAuto?: number) => [
    ...(local > 0 ? [{ label: byBus ? `Public transport & local travel (${days} day${days > 1 ? "s" : ""} × ₹${rates?.localBusPerDay ?? 250} local travel in the shop city + bus stand ↔ office ₹${rates?.busHomeLocalPerTrip ?? 150} + route km × ₹${rates?.busLocalPerKm ?? 1} public transport charges)` : `Local travel in the shop city (${days} day${days > 1 ? "s" : ""}${rates ? ` × ₹${rates.localPerDay}` : ""})`, amount: local }] : []),
    { label: `Food (${days} day${days > 1 ? "s" : ""}${rates ? ` × ₹${rates.foodPerDay}` : ""})`, amount: food },
    ...(nights > 0 ? [{ label: stayAuto != null && Math.abs(stayAuto - stay) > 0.005 ? `Stay (${nights} night${nights > 1 ? "s" : ""}) · edited, rule amount ${inr(stayAuto)}` : `Stay (${nights} night${nights > 1 ? "s" : ""}${rates ? ` × ₹${rates.stayPerNight}` : ""})`, amount: stay }] : []),
    ...(byBus ? [] : [{ label: `Travel (${Math.round(km * 100) / 100} km${rates ? ` × ₹${rates.fuelRatePerKm}` : ""})`, amount: travel }]),
  ];
  /**
   * The cards are always the engine's comparison (in-house against the cheapest vendor, with the vendor list), started from what the saved plan has.
   * Only when the engine cannot be asked (read-only person, no verified shops, or an error) the saved plan itself is shown, read-only.
   */
  const engineExpected = canEdit && (ready === undefined || ready.verified > 0) && !suggest.isError;
  const cardsBase: AreaCard[] = useMemo(() => {
    if (result) {
      return result.proposals.map((p) => {
        // The vendor shown is the one chosen by the suggestion, else the lowest cost (a vendor only in Vendor master counts, to compare with the team).
        const pick = effective[p.key];
        const v = (pick && pick !== "IN_HOUSE" ? p.vendors.find((x) => x.vendorId === pick) : undefined) ?? bestVendor(p);
        const channel = pick ? (pick === "IN_HOUSE" ? "IN_HOUSE" as const : "VENDOR" as const) : p.recommended.channel;
        const now = channel === "IN_HOUSE" ? "IN_HOUSE" : v?.vendorId;
        const mark = saved.length ? (now && now === savedPick[p.key] ? "Selected" : "Not saved") : pick ? "Chosen" : "★ Suggested";
        return {
          key: p.key, name: p.name, district: p.district, shops: p.siteIds, routeKm: p.routeKm, saved: false, mark,
          channel, vendorId: v?.vendorId ?? null, vendorName: v?.name ?? null,
          inHouse: { total: p.inHouse.total, perShop: p.inHouse.perShop, note: `${p.inHouse.days} day${p.inHouse.days > 1 ? "s" : ""}, ${p.inHouse.nights} night${p.inHouse.nights === 1 ? "" : "s"}`, shopCount: p.siteIds.length, lines: p.inHouse.lines ?? inHouseLines(p.inHouse.days, p.inHouse.nights, p.routeKm, p.inHouse.travel, p.inHouse.food, p.inHouse.stay, p.inHouse.local, p.inHouse.transport === "BUS"), plan: p.fieldPlan ?? null, stayForced: p.stayForced ?? false, nights: p.inHouse.nights, firstKm: p.firstKm ?? null, byBus: p.inHouse.transport === "BUS" },
          vendor: v ? vendorOption(p, v) : null,
          reasons: p.reasons, warnings: p.warnings,
          trip: p.trip ? { number: p.trip.number, areas: p.trip.areas.map((a) => { const q = result.proposals.find((x) => x.key === a.key); return { key: a.key, name: a.name, shops: a.shops, km: q?.routeKm ?? null, total: q?.inHouse.total ?? null, soloKm: a.soloKm, soloTotal: a.soloTotal }; }), shops: p.trip.shops, km: p.trip.routeKm, cost: p.trip.tripCost, apart: p.trip.separateCost, saving: p.trip.saving } : null,
          far: v ? { on: !!p.farOn, available: !!v.farAvailable, normal: v.normalRate ?? v.perShopRate, farRate: v.farRate ?? v.perShopRate, km: v.awayKm ?? null } : null,
          candidates: candidatesOf(p),
        };
      });
    }
    // The engine is on its way (or failed): nothing is drawn yet while it is expected, so no half-informed card flashes.
    if (engineExpected) return [];
    // 2026-12-21: only the areas of the chosen slot (the other slots' areas are never shown under this slot).
    return saved.filter((l) => (l.slot ?? 1) === slot).map((l): AreaCard => {
      // Read-only view of the saved plan, used only while the engine cannot be asked (no verified shops yet, or a read-only person).
      const shopIds = (shops.data ?? []).filter((s) => s.planArea === l.key).map((s) => s.id);
      const card: AreaCard = {
        key: l.key, name: l.name, district: l.district ?? "", shops: shopIds, routeKm: l.routeKm ?? 0, saved: true,
        channel: l.channel ?? null, vendorId: l.vendor ?? null, vendorName: l.vendorName ?? null,
        inHouse: { nights: l.calc.inHouse.nights, total: l.calc.inHouse.total, perShop: l.calc.inHouse.perShop, note: `${l.calc.inHouse.days} day${l.calc.inHouse.days > 1 ? "s" : ""}, ${l.calc.inHouse.nights} night${l.calc.inHouse.nights === 1 ? "" : "s"}`, shopCount: l.shops, lines: l.calc.inHouse.lines ?? inHouseLines(l.calc.inHouse.days, l.calc.inHouse.nights, l.calc.inHouse.routeKm, l.calc.inHouse.fuel, l.calc.inHouse.food, l.calc.inHouse.stay, l.calc.inHouse.local, l.calc.inHouse.transport === "BUS", l.calc.inHouse.stayAuto) },
        vendor: l.vendorName ? { total: l.calc.vendor.total, perShop: l.calc.vendor.perShop, note: vendorNote(l.shops, l.calc.vendor.perShopRate, l.cardRate != null ? "VENDOR" : "COMPANY", l.calc.vendor.far ? ["travelling cost on (vendor is far from the shops)"] : l.calc.vendor.farAvailable ? ["vendor is far from the shops, travelling cost off"] : []), lines: [] } : null,
        reasons: l.calc.reasons, warnings: [], candidates: [],
        trip: l.trip ? (() => { const i = (cost.data?.trips ?? []).findIndex((t) => t.key === l.trip!.key); const t = i >= 0 ? cost.data!.trips![i]! : null; return { number: i >= 0 ? i + 1 : null, areas: t ? t.areas.map((a) => ({ key: a.key, name: a.name, shops: a.shops, km: a.km, total: a.total, soloKm: a.soloKm, soloTotal: null })) : [{ key: l.key, name: l.name, shops: l.shops, km: l.routeKm ?? null, total: l.calc.inHouse.total, soloKm: l.trip!.solo?.routeKm ?? null, soloTotal: null }], shops: l.trip!.shops, km: l.trip!.km, cost: t?.total ?? null, apart: null, saving: null }; })() : null,
        far: l.channel === "VENDOR" && l.vendorName ? { on: !!l.farPrice, available: !!l.calc.vendor.farAvailable, normal: l.calc.vendor.normalRate ?? l.calc.vendor.perShopRate, farRate: l.calc.vendor.farRate ?? l.calc.vendor.perShopRate, km: l.vendorKm ?? null } : null,
      };
      return card;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, saved, shops.data, rates, effective, savedPick, cost.data?.trips, engineExpected, slot]);
  // Routes of one shared trip sit next to each other (in the order the team visits them); the colours follow the list.
  const cards: AreaCard[] = useMemo(() => {
    const byKey = new Map(cardsBase.map((c) => [c.key, c]));
    const out: AreaCard[] = [];
    const done = new Set<string>();
    for (const c of cardsBase) {
      if (done.has(c.key)) continue;
      const members = c.trip ? c.trip.areas.map((a) => byKey.get(a.key)).filter((x): x is AreaCard => !!x && !done.has(x.key)) : [];
      for (const m of members.length ? members : [c]) { done.add(m.key); out.push(m); }
    }
    return out;
  }, [cardsBase]);

  /** What the price popup needs for a route's chosen vendor; null when the person may not change vendor prices or the vendor has no cost record. */
  const rateTargetOf = (c: AreaCard): RateTarget | null => {
    if (!canEdit || !can("vendors:manage") || !c.vendorId) return null;
    const offered = result?.proposals.find((p) => p.key === c.key)?.vendors.find((v) => v.vendorId === c.vendorId);
    const record = vendors.data?.find((v) => v._id === c.vendorId);
    const contactId = c.vendorId.startsWith("zoho:") ? c.vendorId.slice(5) : record?.zohoContactId;
    if (!offered || !contactId) return null;
    return { vendorId: c.vendorId, areaName: c.name, vendor: { zohoContactId: contactId, vendorNo: record?.code ?? null, name: offered.name, price: { ratePerShop: offered.cardRate ?? null, farRatePerShop: offered.cardFarRate ?? null, skills: offered.skills } } };
  };

  const chosen = cards.reduce((a, c) => a + costOf(c), 0);
  const allIn = cards.reduce((a, c) => a + c.inHouse.total, 0);
  const allVendor = cards.reduce((a, c) => a + (c.vendor?.total ?? c.inHouse.total), 0);
  const total = cards.reduce((a, c) => a + c.shops.length, 0);
  const inShops = cards.filter((c) => c.channel === "IN_HOUSE").reduce((a, c) => a + c.shops.length, 0);
  // "Save & Allocate" is on when there is no saved plan yet, or when Operations changed something since the plan was saved (or since this page was opened):
  // the setup (who does the recce, skills, start point, dates) or the team / vendor of a route. The new plan then goes to the history.
  const applying = suggest.isPending && !!suggest.variables?.apply;
  const dirty = !!result && (!saved.length || changed || Object.entries(picks).some(([k, v]) => savedPick[k] !== v));

  const ownOrigin = cost.data?.project.origin;
  const base = result?.base;
  const origin = useMemo(() => ownOrigin ?? (base ? { name: base.name, lat: base.lat, lng: base.lng } : null), [ownOrigin, base]);
  // Each route's shops in visiting order (nearest next), so shops close to each other sit together in the list and on the map.
  const orderOf = useMemo(() => new Map(cards.map((c) => [c.key, routeOrder(c.shops, byId, origin)])), [cards, byId, origin]);
  // A shared trip is looked at as a whole: the team's way through ALL its shops (start point, route, route, back), each route starting where the one before ended.
  const cardOf = useMemo(() => new Map(cards.map((c) => [c.key, c])), [cards]);
  /** Route key -> the keys of every route in the same trip, in the order they are visited (just itself when it is not in a trip). */
  const runKeys = useMemo(() => new Map(cards.map((c) => [c.key, c.trip ? c.trip.areas.map((a) => a.key).filter((k) => cardOf.has(k)) : [c.key]])), [cards, cardOf]);
  /** Route key -> the shops of its whole trip in visiting order (its own shops when it is not in a trip). */
  const runIds = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const c of cards) {
      const keys = runKeys.get(c.key) ?? [c.key];
      if (!c.trip || keys.length < 2) { m.set(c.key, orderOf.get(c.key) ?? c.shops); continue; }
      if (m.has(c.key)) continue;
      let at: { lat: number; lng: number } | null = origin;
      const ids: string[] = [];
      for (const k of keys) {
        const part = routeOrder(cardOf.get(k)!.shops, byId, at, false);
        ids.push(...part);
        const last = [...part].reverse().map((id) => byId.get(id)).find((s) => s?.lat != null && s.lng != null);
        if (last) at = { lat: last.lat as number, lng: last.lng as number };
      }
      for (const k of keys) m.set(k, ids);
      m.set(c.key, ids);
    }
    return m;
  }, [cards, runKeys, cardOf, orderOf, byId, origin]);
  /** Two routes are "the same run" when they are the same route or stops of one shared trip: the road of one is the road of the other. */
  const sameRun = useCallback((a: string | null, b: string | null) => !!a && !!b && (a === b || (runKeys.get(a) ?? []).includes(b)), [runKeys]);
  /** The district the list and the map are narrowed to (null = all); a shared trip that reaches into another district stays whole. */
  const [district, setDistrict] = useState<string | null>(null);
  /** The districts of the routes with their shops and routes, for the filter above the list (shown only when there are two or more). */
  const districts = useMemo(() => {
    const m = new Map<string, { name: string; shops: number; routes: number }>();
    for (const c of cards) { const name = districtOf(c); const d = m.get(name) ?? { name, shops: 0, routes: 0 }; d.shops += c.shops.length; d.routes += 1; m.set(name, d); }
    return [...m.values()];
  }, [cards]);
  // A district that is no longer in the plan (a new analysis) is let go.
  const activeDistrict = district && districts.some((d) => d.name === district) ? district : null;
  // The visiting order of the route being looked at (hovered, selected, the one of the shop clicked, or the only route): start point, then each shop with an arrow.
  const watched = selected ?? hover ?? cards.find((c) => focusShop && c.shops.includes(focusShop))?.key ?? (cards.length === 1 ? cards[0]!.key : null);
  const watchedCard = cards.find((c) => c.key === watched);
  // The route list scrolls inside the workspace; a route chosen on the map (pin click) or in the list is brought to the top of that list.
  const wsRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = listRef.current;
    const row = selected && box ? Array.from(box.querySelectorAll<HTMLElement>("[data-area]")).find((el) => el.dataset.area === selected) : null;
    if (box && row) box.scrollTo({ top: Math.max(0, row.offsetTop - 36), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selected]);
  // The scrollbar of the route list is hidden, so remember whether more routes are below (drawn as a soft fade). The observer also fires once when it starts.
  const innerRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measureMore = useCallback(() => { const el = listRef.current; if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 8); }, []);
  useEffect(() => {
    const box = listRef.current;
    const inner = innerRef.current;
    if (!box || !inner || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measureMore);
    ro.observe(box);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [measureMore, cards.length]);
  // The real road route (Google) of that route; asked only after the pointer rests on a route for a moment, so passing over cards costs nothing.
  const [roadFor, setRoadFor] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setRoadFor(watched), 400); return () => clearTimeout(t); }, [watched]);
  // For a shared trip it is the road of the whole trip (all its shops), so the km Google gives are the km of the trip.
  const roadIds = useMemo(() => (roadFor ? (runIds.get(roadFor) ?? []).filter((id) => { const s = byId.get(id); return s?.lat != null && s.lng != null; }) : []), [roadFor, runIds, byId]);
  const road = useRoadPath(projectId, roadIds, origin);
  const roadOk = road.data?.ok ? road.data : null;
  // Where Google placed each shop of the route on the road line (a shop given by its address is put where Google finds that address).
  const placedAt = useMemo(() => (roadOk && sameRun(watched, roadFor) ? new Map(roadOk.stopsAt.map((p) => [p.siteId, p])) : null), [roadOk, watched, roadFor, sameRun]);
  const { pins, at } = useMemo(() => {
    const seen = new Map<string, number>();
    const lit = selected ?? hover;
    const litRun = new Set(lit ? (runKeys.get(lit) ?? [lit]) : []); // every route of the trip being looked at stays lit, the others fade
    const mine = new Set(watched ? (runKeys.get(watched) ?? [watched]) : []);
    const roadRun = new Set(roadFor ? (runKeys.get(roadFor) ?? [roadFor]) : []);
    /** Shop id -> where its pin is drawn (also the points the straight visiting line goes through). */
    const at = new Map<string, [number, number]>();
    const pins = cards.flatMap((c, i) => (activeDistrict && districtOf(c) !== activeDistrict && !mine.has(c.key) ? [] : (orderOf.get(c.key) ?? c.shops)).flatMap((id) => {
      const s = byId.get(id);
      if (s?.lat == null || s.lng == null) return [];
      const pos = Math.max(0, (runIds.get(c.key) ?? []).indexOf(id)); // the number on the pin counts through the whole trip
      const google = roadRun.has(c.key) ? placedAt?.get(id) : undefined;
      // Shops with exactly the same position (found only down to the area) are spread a little so each can be seen and clicked.
      const k = `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
      const n = google ? 0 : (seen.get(k) ?? 0); if (!google) seen.set(k, n + 1);
      const a = n * 2.1; const r = 0.0007 * Math.sqrt(n);
      const lat = google ? google.pin.lat : s.lat + (n ? r * Math.sin(a) : 0), lng = google ? google.pin.lng : s.lng + (n ? r * Math.cos(a) : 0);
      at.set(id, [lat, lng]);
      const where = google ? (google.exact ? "Exact spot of this address (Google)" : "Nearest spot Google found for this address") : "";
      const trip = c.trip ? `${c.trip.number ? `Trip ${c.trip.number}` : "Shared trip"} · stop ${pos + 1} of ${c.trip.shops}` : "";
      return [{ id, name: `${pos + 1}. ${s.name}`, sub: [c.name, trip, s.location, s.address, where].filter(Boolean).join(" · "), lat, lng, color: lit && !litRun.has(c.key) ? "#cbd5e1" : PALETTE[i % PALETTE.length]! }];
    }));
    return { pins, at };
  }, [cards, byId, selected, hover, orderOf, runIds, runKeys, roadFor, placedAt, watched, activeDistrict]);
  const routes = useMemo(() => {
    const path = (watched ? (runIds.get(watched) ?? []) : []).flatMap((id) => { const p = at.get(id); return p ? [p] : []; });
    const i = cards.findIndex((c) => c.key === watched);
    const color = PALETTE[Math.max(0, i) % PALETTE.length]!;
    // Road line when Google answered for this very route (or its whole trip); until then (or if it fails) the straight visiting order, which the note under the map says.
    if (roadOk && sameRun(watched, roadFor)) {
      // The road line, plus a short dashed line from where the road ends to the exact pin (as in Google Maps).
      const gap = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) > 0.00004;
      const links = [...roadOk.stopsAt.filter((p) => gap(p.road, p.pin)).map((p) => ({ from: p.road, to: p.pin })), ...(origin && roadOk.originRoad && gap(roadOk.originRoad, origin) ? [{ from: roadOk.originRoad, to: origin }] : [])];
      return [{ color, coords: roadOk.path }, ...roadArrows(roadOk.path, roadOk.stopsAt.map((p) => p.road)).map((coords) => ({ color, arrows: true, coords })), ...links.map((l) => ({ color, dashed: true, coords: [[l.from.lat, l.from.lng], [l.to.lat, l.to.lng]] as [number, number][] }))];
    }
    if (!path.length) return [];
    const home: [number, number] | null = origin ? [origin.lat, origin.lng] : null;
    // Out through every shop of the trip with arrows, and the way back to the start point as a dashed line.
    return [{ color, coords: [...(home ? [home] : []), ...path], arrows: true }, ...(home ? [{ color, dashed: true, coords: [path[path.length - 1]!, home] as [number, number][] }] : [])];
  }, [watched, runIds, at, cards, origin, roadOk, roadFor, sameRun]);
  const roadNote = !watched ? null : road.isFetching || !sameRun(watched, roadFor) ? "Finding the road route…" : roadOk && sameRun(watched, roadFor) ? `Road route${watchedCard?.trip ? " of the whole trip" : ""} (Google, two-wheeler): ${roadOk.km} km, about ${Math.floor(roadOk.minutes / 60)} h ${roadOk.minutes % 60} min, round trip` : road.data && !road.data.ok ? `Road route not found: ${road.data.issue}. The line shown is only the visiting order, not roads.` : road.isError ? "Road route could not be loaded. The line shown is only the visiting order, not roads." : null;
  // The start point pin, with the address Google gives for that spot (so a wrongly pinned start point is easy to see).
  const mapOrigin = useMemo(() => (pinned ? { name: "New place", ...pinned } : origin ? { ...origin, address: roadOk?.originAddress ?? null } : null), [pinned, origin, roadOk]);
  // A selected shop is let go when the person clicks anywhere outside the shop list (the list box keeps its own clicks).
  useEffect(() => {
    if (!focusShop) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.("[data-shop-list]")) setFocusShop(null); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [focusShop]);
  // Clicking a shop in a route zooms the map to its point; a shop without a point can be placed by clicking the map.
  const onShopClick = (id: string) => {
    const s = byId.get(id);
    if (s?.lat != null && s.lng != null) { setPlacing(null); setFocusShop(focusShop === id ? null : id); return; }
    setFocusShop(null);
    if (canEdit) { setPlacing(placing === id ? null : id); toast("This shop has no point yet. Click its place on the map"); }
    else toast("This shop has no point on the map yet", "error");
  };
  const placeShop = (lat: number, lng: number) => {
    if (!placing) return;
    setCoords.mutate({ id: placing, lat, lng }, { onSuccess: () => { toast("Shop placed on the map"); setFocusShop(placing); setPlacing(null); const keep = freeze(); refresh(); run(false, { picks: keep }); }, onError: (e) => toast(errorMessage(e), "error") });
  };
  /** The PDF of a route's vendor: cost history up to the latest edit, approvals, and this route with its map links. */
  const exportPdfOf = (c: AreaCard) => {
    if (!can("vendors:manage") || !c.vendorId) return undefined;
    const record = vendors.data?.find((v) => v._id === c.vendorId);
    const contactId = c.vendorId.startsWith("zoho:") ? c.vendorId.slice(5) : record?.zohoContactId;
    if (!contactId) return undefined;
    return () => report.mutate(
      { contactId, name: c.vendorName ?? "Vendor", project: { id: projectId, areaName: c.name, siteIds: c.shops, routeSiteIds: runIds.get(c.key) ?? c.shops, ...(origin ? { origin: { lat: origin.lat, lng: origin.lng, name: origin.name } } : {}), far: !!c.far?.on } },
      { onSuccess: () => toast("PDF downloaded"), onError: (e) => toast(errorMessage(e), "error") },
    );
  };

  const onMapOf = (c: AreaCard) => c.shops.filter((id) => byId.get(id)?.lat != null).length;
  const unlocated = (shops.data ?? []).filter((s) => s.lat == null || s.lng == null).length;
  const setStart = (name: string, lat: number, lng: number) => setOrigin.mutate({ name, lat, lng }, { onSuccess: () => { toast(`Start point: ${name}`); setMoving(false); setPinned(null); setPlaceName(""); const keep = freeze(); refresh(); run(false, { picks: keep }); }, onError: (e) => toast(errorMessage(e), "error") });
  const findAddress = async () => {
    // "address - Name": the last part after " - " names the place.
    const m = /^(.*\S)\s+[-–]\s+([^,-]{2,60})$/.exec(addr.trim());
    const text = m ? m[1]! : addr.trim();
    if (m && !placeName.trim()) setPlaceName(m[2]!.trim());
    setFinding(true);
    try {
      const r = await findPlace(text);
      setPinned({ lat: r.lat, lng: r.lng });
      if (!r.exact) toast("Found the area, not the exact door. Click the map to adjust the pin");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setFinding(false);
    }
  };
  // The device's own position becomes the pin (then named and saved like any pinned place). Browsers give the position only on https or localhost.
  const pinMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) {
      toast("The browser gives your location only on https or localhost. Use Find on map, or click the place on the map", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setPinned({ lat: p.coords.latitude, lng: p.coords.longitude });
        toast(p.coords.accuracy > 150 ? `Your location is found, but only to about ${Math.round(p.coords.accuracy)} m. Click the map to adjust the pin` : "Your current location is pinned. Name it and save");
      },
      (e) => {
        setLocating(false);
        toast(e.code === 1 ? "Location permission denied. Allow it in the browser settings and try again" : "Could not get your location. Try again, or click the place on the map", "error");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const savePlace = () => pinned && addBase.mutate({ name: placeName.trim(), ...pinned }, { onSuccess: (b) => setStart(b.name, b.lat, b.lng), onError: (e) => toast(errorMessage(e), "error") });
  const stopMoving = () => { setMoving(false); setPinned(null); setPlaceName(""); };
  // The form to pin a new start point. It sits right above the map when the map is shown (so the address, the pin and Save are in one view), else in the setup card.
  const placeForm = moving ? (
    <div className="space-y-2 rounded-lg border border-dashed border-border bg-surface p-2.5">
      <div className="flex items-start gap-2">
        <textarea aria-label="Address" rows={2} maxLength={300} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Paste the address. Add ' - Adinn Factory' at the end to name it" className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-sm" />
        <div className="flex shrink-0 flex-col gap-1.5">
          <Button size="sm" variant="outline" disabled={addr.trim().length < 6} loading={finding} onClick={findAddress}>Find on map</Button>
          <Button size="sm" variant="outline" title="Pin the place where you are now" loading={locating} onClick={pinMyLocation}><LocateFixed className="size-3.5" aria-hidden /> My location</Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{pinned ? "Position found. Check the pin on the map (click the map to move it), name it and save." : "Or use My location, or click the place on the map."}</p>
      <div className="flex items-center gap-2">
        <Input aria-label="Place name" maxLength={80} value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="e.g. Adinn Factory" />
        <Button size="sm" disabled={!pinned || placeName.trim().length < 2} loading={addBase.isPending} onClick={savePlace}>Save and use</Button>
        <Button size="sm" variant="ghost" onClick={stopMoving}>Cancel</Button>
      </div>
    </div>
  ) : null;
  // Opening the pin form (or choosing a shop to place) brings the map into view.
  useEffect(() => {
    if ((moving || placing) && cards.length) wsRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving, placing]);
  const skills = (skillList.data ?? []).map((s) => s.name);

  const mapBusyText = suggest.isPending ? "Working out the plan…" : loc.busy && unlocated > 0 ? `Placing shops on the map… ${loc.n} done` : sameRun(watched, roadFor) && road.isFetching ? "Finding the road route…" : null;

  /** 2026-12-20: another slot starts a fresh analysis of its own shops (no picks carried over). */
  const pickSlot = (n: number) => {
    if (n === slot) return;
    setSlot(n); setPicks({}); setStays({}); setFars({}); setSeparate({}); setResult(null); setSelected(null); setChanged(true);
    if (ready?.verified && !lockOf(n)) run(false, { slot: n, picks: {}, stays: {}, fars: {}, separate: {} });
  };

  return (
    <div className="space-y-4">
      {slotList.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 shadow-soft">
          <span className="text-sm font-semibold text-navy">Shop slot</span>
          <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Shop slot">
            {slotList.map((n) => (
              <button key={n} type="button" role="tab" aria-selected={slot === n} onClick={() => pickSlot(n)}
                className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", slot === n ? "bg-navy text-white" : "text-muted-foreground hover:bg-background")}>
                {lockOf(n) && <Lock className="mr-1 inline size-3.5" aria-label="Locked" />}Slot {n} ({(shops.data ?? []).filter((s) => (s.slot ?? 1) === n).length})
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">The engine and &quot;Save &amp; Allocate&quot; work on this slot only; the areas of the other slots are kept.</span>
        </div>
      )}
      {lock && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F59E0B] text-white"><Lock className="size-4" aria-hidden /></span>
          <div className="min-w-0">
            <p className="font-semibold text-[#92400E]">{lock.status === "APPROVED" ? "Plan approved. Editing is locked." : "Plan submitted for approval. Editing is locked."}</p>
            <p className="text-xs text-[#92400E]/80">{slotList.length > 1 ? `Slot ${slot}: ` : ""}the saved plan is shown read only. Maps, routes, costs and history stay open; change a rejected area with Reassign in step 4.</p>
          </div>
        </div>
      )}
      {/*
        One setup card with four columns, each a soft icon + title (as in the plan reference): who does the recce, skills, start point, dates.
        The columns follow the CARD width (container query), not the window, because the sidebar takes room: one under another when narrow,
        2 x 2 on a narrow card, one row of four from 50rem of card width (a 1280 px window with the sidebar open gives about 910 px, so a
        small desktop also gets the one row). Each column has a minimum width (they add up to about 49rem). Dividers move with the layout.
      */}
      <section className="@container rounded-xl border border-border bg-surface p-4 shadow-soft" aria-label="Plan setup">
        <div className="grid gap-y-4 @xl:grid-cols-2 @[50rem]:grid-cols-[minmax(13.5rem,1.1fr)_minmax(8.5rem,0.75fr)_minmax(10rem,1.05fr)_minmax(17.5rem,1.6fr)]">
          <div className="min-w-0 space-y-2.5 @xl:pr-5 @[50rem]:pr-4">
            <SetupHead icon={Users} title="Who does the recce?" />
            <div className="flex h-10 w-full rounded-lg border border-border bg-surface p-0.5 shadow-soft" role="radiogroup" aria-label="Planner mode">
              {MODES.map((m) => (
                <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} title={m.hint} onClick={() => change({ mode: m.key })} className={cn("min-w-0 flex-1 truncate rounded-md px-1.5 text-[0.8rem] font-medium transition-colors @6xl:px-2 @6xl:text-sm", mode === m.key ? "bg-navy text-white shadow-soft" : "text-navy hover:bg-muted")}>{m.label}</button>
              ))}
            </div>
            <p className="truncate text-xs text-muted-foreground">{MODES.find((m) => m.key === mode)?.hint}</p>
          </div>

          <div className="min-w-0 space-y-2.5 border-t border-border pt-4 @xl:border-l @xl:border-t-0 @xl:pl-5 @xl:pt-0 @[50rem]:px-4">
            <SetupHead icon={SlidersHorizontal} title="Skills" />
            {skills.length > 0 ? (
              <>
                <SkillPicker skills={skills} picked={picked} onChange={(next) => change({ skills: next })} />
                {picked.length > 0
                  ? <label className="flex items-center gap-1.5 text-xs text-navy"><input type="checkbox" className="size-3.5" checked={require} onChange={(e) => change({ require: e.target.checked })} /> Only vendors with these skills</label>
                  : <p className="truncate text-xs text-muted-foreground">Match by skill</p>}
              </>
            ) : <p className="text-xs text-muted-foreground">No skills added in Admin yet.</p>}
          </div>

          <div className="min-w-0 space-y-2.5 border-t border-border pt-4 @xl:pr-5 @[50rem]:border-l @[50rem]:border-t-0 @[50rem]:px-4 @[50rem]:pt-0">
            <SetupHead icon={MapPin} title="Start point" />
            {canEdit ? (
              <div className="space-y-2">
                <Select aria-label="Saved start points" value="" onChange={(e) => { const b = bases.data?.find((x) => x._id === e.target.value); if (b) setStart(b.name, b.lat, b.lng); }}>
                  <option value="">{origin ? origin.name : "Choose a saved place…"}</option>
                  {(bases.data ?? []).map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
                </Select>
                {!moving ? <button type="button" title="Pin a new place on the map" className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-royal hover:underline" onClick={() => setMoving(true)}><Plus className="size-3.5 shrink-0" aria-hidden /> Pin a new place<span className="hidden @6xl:inline">&nbsp;on the map</span></button>
                  : cards.length === 0 ? placeForm
                  : <p className="text-xs font-medium text-navy">Fill in the box above the map. <button type="button" className="font-medium text-royal hover:underline" onClick={stopMoving}>Cancel</button></p>}
              </div>
            ) : <p className="flex h-10 items-center rounded-lg border border-border bg-muted/40 px-3 text-sm text-navy">{origin?.name ?? "Default base"}</p>}
            {unlocated > 0 && canEdit
              ? <LocateShops auto projectId={projectId} missing={unlocated} onBusy={onLocating} onDone={() => { refresh(); run(false); }} />
              : <p className={cn("flex items-center gap-1.5 text-xs", unlocated > 0 ? "text-approval" : "text-muted-foreground")}>{unlocated > 0 ? `${unlocated} shop(s) have no position yet.` : <><CheckCircle2 className="size-4 shrink-0 text-finance" aria-hidden /> All shops are on the map.</>}</p>}
          </div>

          <div className="min-w-0 border-t border-border pt-4 @xl:border-l @xl:pl-5 @[50rem]:border-t-0 @[50rem]:pl-4 @[50rem]:pt-0">
            {ready && ready.verified > 0
              ? <RecceDates value={sch} onChange={(v) => { userDates.current = true; freeze(); setSch(v); }} canEdit={canEdit} busy={suggest.isPending} dayText={dayText} />
              : <div className="space-y-2.5"><SetupHead icon={CalendarDays} title="Recce dates" /><p className="text-sm text-muted-foreground">No verified shops yet. Verify shops in step 2.</p></div>}
          </div>
        </div>
        {ready && ready.verified > 0 && ready.unverified > 0 && <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">{ready.unverified} shop(s) are not verified and are left out of the plan.</p>}
      </section>

      {suggest.isError && <ErrorState error={suggest.error} onRetry={() => run(false)} />}
      {suggest.isPending && !cards.length && <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Reading the shops, finding vendors and working out the cost…</p>}

      {cards.length > 0 && (
        <>
          <BudgetStrip title={dirty ? "Suggested budget" : "Chosen budget"} total={chosen} hint={`${total} shops · ${inShops} in-house, ${total - inShops} vendor`} allIn={allIn} allVendor={allVendor} hover={hover} onHover={setHover}
            parts={cards.map((c, i) => ({ key: c.key, label: c.name, sub: c.channel === "VENDOR" ? c.vendorName ?? "Vendor" : "In-house", value: costOf(c), color: PALETTE[i % PALETTE.length]! }))} />
          {/*
            Map on the left, the routes with In-house / Vendor on the right. The map is STICKY under the project header and is as tall as
            the free part of the window (--ws-h: window minus app header, project header, step footer bar). The route list has NO fixed
            height: it is as tall as its routes and only when it gets taller than --ws-h does it scroll on its own. This block is the last
            thing on the page (How it works and History are buttons that open a panel), so scrolling to the end pins it exactly in the free
            area. Width decides the layout (container query), not the window, because the sidebar takes room. Narrow: map on top, sticky.
          */}
          <section ref={wsRef} aria-label="Routes and map" className="@container" style={{ "--ws-h": "max(12rem, calc(100dvh - 10.75rem - var(--ops-head-end, 6rem)))" } as React.CSSProperties}>
            <div className="grid gap-3 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl:items-start">
            <div className="sticky top-[calc(var(--ops-head-end,5rem)+0.25rem)] z-10 flex min-h-0 min-w-0 flex-col gap-1.5 bg-background pb-1 @3xl:top-[calc(var(--ops-head-end,5rem)+0.5rem)] @3xl:h-(--ws-h) @3xl:bg-transparent @3xl:pb-0">
              {placeForm}
              <div className="relative h-64 min-h-0 overflow-hidden rounded-xl @3xl:h-auto @3xl:flex-1">
                <AllocationMap pins={pins} routes={routes} origin={mapOrigin} height="100%" focusId={focusShop} fitIds={selected ? (runIds.get(selected) ?? null) : null}
                  onPinClick={(id) => { const hit = cards.find((x) => x.shops.includes(id)); if (hit) setSelected(hit.key); }}
                  onPick={canEdit && moving ? (lat, lng) => setPinned({ lat, lng }) : canEdit && placing ? placeShop : undefined} />
                <MapBusy text={mapBusyText} />
              </div>
              <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground", F.small)}>
                {watchedCard && (watchedCard.trip
                  // A shared trip: the whole way, so it is clear why the km and the pins are more than this one route.
                  ? (() => { const way = [origin?.name ?? "Start point", ...watchedCard.trip.areas.map((a) => a.name), origin?.name ?? "Start point"].join(" → "); return <span className="flex min-w-0 items-center gap-1.5 font-semibold text-navy" title={way}><Route className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{watchedCard.trip.number ? `Trip ${watchedCard.trip.number}: ` : "Shared trip: "}{way}</span></span>; })()
                  : <span className="flex min-w-0 items-center gap-1.5 font-semibold text-navy"><span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[cards.indexOf(watchedCard) % PALETTE.length] }} aria-hidden /><span className="truncate">{watchedCard.name}</span></span>)}
                {roadNote && <span className="font-medium text-navy">{roadNote}</span>}
                <span>{activeDistrict ? `${pins.length} shop${pins.length === 1 ? "" : "s"} on the map · ${activeDistrict} only` : `${pins.length} of ${total} shops on the map${pins.length < total ? ", the others are still counted in the cost" : ""}`}</span>
              </p>
            </div>

            <div ref={listRef} onScroll={measureMore} className="no-scrollbar relative min-h-0 min-w-0 @3xl:h-(--ws-h) @3xl:overflow-y-auto">
              <div ref={innerRef} className="space-y-2">
                <div className="sticky top-0 z-10 space-y-1.5 bg-background/95 pb-1 backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-navy">Routes <span className="font-normal text-muted-foreground">· {activeDistrict ? cards.filter((c) => districtOf(c) === activeDistrict).length : cards.length}</span>{!!result?.totals.trips && <span className="inline-flex items-center gap-1 rounded-full bg-navy/10 px-2 py-0.5 text-[11px] font-semibold text-navy" title="Routes on the same road are done in one run, which costs less than a round trip each"><Route className="size-3" aria-hidden />{result.totals.trips} shared trip{result.totals.trips > 1 ? "s" : ""}{result.totals.tripSaving ? ` · saves ${inr(result.totals.tripSaving)}` : ""}</span>}</h3>
                  <div className="flex items-center gap-1">
                    {selected && <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Show all routes</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setShowHow(true)}><Info className="size-4" aria-hidden /> How it works</Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowHistory(true)}><History className="size-4" aria-hidden /> History</Button>
                  </div>
                </div>
                {/* Each district on its own (for example Ariyalur 3 shops, Perambalur 2 shops): the list and the map show only that district. */}
                {districts.length > 1 && (
                  <DragCarousel compact label="Show one district">
                    <div role="radiogroup" aria-label="District" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                      {[{ name: null as string | null, label: `All · ${total} shops`, title: "Every route" }, ...districts.map((d) => ({ name: d.name as string | null, label: `${d.name} · ${d.shops} shop${d.shops === 1 ? "" : "s"}`, title: `${d.routes} route${d.routes === 1 ? "" : "s"} in ${d.name}` }))].map((d) => (
                        <button key={d.name ?? "all"} type="button" role="radio" aria-checked={activeDistrict === d.name} title={d.title} onClick={() => { setDistrict(d.name); setSelected(null); }}
                          className={cn("shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors", activeDistrict === d.name ? "border-navy bg-navy text-white" : "border-border bg-surface text-navy hover:bg-muted")}>{d.label}</button>
                      ))}
                    </div>
                  </DragCarousel>
                )}
                </div>
                {cards.map((c, i) => (activeDistrict && districtOf(c) !== activeDistrict ? null : (
                  <Fragment key={c.key}>
                  {c.trip && cards[i - 1]?.trip?.areas.map((a) => a.key).join("|") !== c.trip.areas.map((a) => a.key).join("|") && (() => {
                    // First route of a shared trip: a strip naming the whole trip, with the colour of each of its routes (= its pins on the map).
                    const members = c.trip!.areas.map((a) => cards.findIndex((x) => x.key === a.key)).filter((x) => x >= 0);
                    return (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-navy/15 bg-navy/5 px-3 py-1.5 text-xs font-semibold text-navy">
                        <Route className="size-3.5 shrink-0" aria-hidden />
                        <span>{c.trip!.number ? `Trip ${c.trip!.number}` : "Shared trip"}: the next {members.length} routes go together</span>
                        <span className="flex items-center gap-1" aria-hidden>
                          {members.map((m) => <span key={m} className="size-2.5 rounded-full" style={{ backgroundColor: PALETTE[m % PALETTE.length] }} />)}
                        </span>
                      </div>
                    );
                  })()}
                  <Card c={c} start={origin?.name ?? "Start point"} color={PALETTE[i % PALETTE.length]!} hot={hover === c.key} onHot={(on) => setHover(on ? c.key : null)} selected={selected === c.key} onSelect={() => setSelected(selected === c.key ? null : c.key)} canEdit={canEdit} vendors={vendors.data ?? []} busy={applying} onMap={onMapOf(c)}
                    shopNames={(orderOf.get(c.key) ?? c.shops).map((id) => byId.get(id)?.name ?? "").filter(Boolean)}
                    shopList={(orderOf.get(c.key) ?? c.shops).flatMap((id) => { const s = byId.get(id); return s ? [{ id, name: s.name, pinned: s.lat != null && s.lng != null }] : []; })}
                    focusId={focusShop} placingId={placing} onFocusShop={onShopClick}
                    onEditRate={rateTargetOf(c) ? () => setRateFor(rateTargetOf(c)) : undefined}
                    onExportPdf={exportPdfOf(c)} exporting={report.isPending && report.variables?.project?.areaName === c.name}
                    onPreview={(channel, vendorId) => { const next = { ...effective, [c.key]: channel === "IN_HOUSE" ? "IN_HOUSE" : vendorId! }; setPicks(next); run(false, { picks: next }); }}
                    separated={!!separate[c.key]} onSeparate={(on) => { const keep = freeze(); const next = { ...separate }; if (on) next[c.key] = true; else delete next[c.key]; setSeparate(next); run(false, { separate: next, picks: keep }); }}
                    onStay={(on) => { const keep = freeze(); const next = { ...stays, ...(on ? { [c.key]: true } : {}) }; if (!on) delete next[c.key]; setStays(next); run(false, { stays: next, picks: keep }); }} stayBusy={suggest.isPending}
                    onFar={(on) => { const keep = freeze(); const next = { ...fars }; if (on) next[c.key] = true; else delete next[c.key]; setFars(next); run(false, { fars: next, picks: keep }); }}
                    edits={(hist.data ?? []).filter((r) => (r.action === "PLAN_TRIP_EDIT" || r.action === "PLAN_FAR_PRICE" || r.action === "PLAN_CHOOSE" || r.action === "COST_SUGGEST_APPLY" || r.action === "PLAN_VENDOR_RATE") && r.changes.some((x) => String(x.field).startsWith(`${c.name}: `)))} />
                  </Fragment>
                )))}
                {/* No scrollbar is drawn, so a soft fade at the bottom shows there is more to scroll to. */}
                <div aria-hidden className={cn("pointer-events-none sticky bottom-0 -mt-8 h-8 bg-linear-to-t from-background to-transparent transition-opacity", more ? "opacity-100" : "opacity-0")} />
              </div>
            </div>
            </div>
          </section>
        </>
      )}

      {rateFor && (
        <RouteRateDialog
          key={`${rateFor.areaName}-${rateFor.vendorId}`}
          projectId={projectId}
          target={rateFor}
          onClose={() => setRateFor(null)}
          // The new price shows at once; the saved plan keeps its old price until "Save & Allocate". A price waiting for approval changes nothing yet.
          onSaved={(waiting) => { const keep = waiting ? effective : freeze(); run(false, { picks: keep }); }}
        />
      )}

      {/* Two panels instead of two blocks under the map, so the routes and the map are the last thing on the page. */}
      <Modal open={showHow} onOpenChange={setShowHow} title="How it works" description="How the numbers on this page come about" className="max-w-4xl">
        {rates ? <HowItWorks bare r={rateInfo.data?.rates ?? null} companyRate={rates.vendorRatePerShop} /> : <p className="text-sm text-muted-foreground">Loading the rates…</p>}
      </Modal>
      <Modal open={showHistory} onOpenChange={setShowHistory} variant="drawer" title="Planning history" description="Who changed what, and when. Admin sees the same.">
        <PlanHistory projectId={projectId} />
      </Modal>

      {/* The plan summary and "Save & Allocate" live in the step footer bar (between Back and Next), so there is one bar, not two. Disabled while the saved plan is unchanged; the first change turns it on. */}
      {canEditIn && actionSlot && createPortal(
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-5 gap-y-1" role="region" aria-label="Plan action">
          <p className="text-sm font-semibold text-navy" title={dirty ? "The plan is saved when you go on to Allocate shops." : undefined}>{lock ? "Plan locked" : dirty ? (saved.length ? "Changed, not saved yet" : "Suggested plan, not saved yet") : saved.length ? "Plan saved" : "Working out the plan…"}</p>
          <dl className="flex gap-5 text-sm">
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Shops</dt><dd className="font-semibold tabular-nums text-navy">{total}</dd></div>
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Cost</dt><dd className="font-semibold tabular-nums text-navy">{inr(chosen)}</dd></div>
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Per shop</dt><dd className="font-semibold tabular-nums text-navy">{inr(total ? chosen / total : 0)}</dd></div>
          </dl>
          <Button className="ml-auto bg-navy hover:bg-navy/90" disabled={!cards.length || suggest.isPending} title={lock ? "This slot was sent for approval: editing is locked" : dirty ? "Saves this plan (what changed goes to the history) and opens Allocate shops" : "The plan is saved: opens Allocate shops"} loading={applying} onClick={() => (dirty && !lock ? run(true, undefined, onProceed) : onProceed())}>{dirty && !lock ? <><Save className="size-4" aria-hidden /> Save &amp; Allocate</> : "Allocate Shops"} <ArrowRight className="size-4" aria-hidden /></Button>
        </div>,
        actionSlot,
      )}
    </div>
  );
}
