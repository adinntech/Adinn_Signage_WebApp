"use client";
import { showMobile } from "@/lib/input-format";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { LocateShops } from "@/components/allocation/locate-shops";
import { AllocationMap } from "@/components/allocation/map-loader";
import { useSetCoords, useSetOrigin } from "@/lib/api/allocation";
import { BedDouble, CalendarDays, CheckCircle2, ChevronDown, Clock, History, Info, Loader2, MapPin, Pencil, Plus, Save, SlidersHorizontal, Sun, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { BudgetStrip, HowItWorks, MapBusy, SkillPicker } from "./pre-setup-parts";
import { Badge } from "@/components/ui/badge";
import { DragCarousel } from "@/components/ui/drag-carousel";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput } from "@/components/ui/date-input";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { findPlace, useAddBase, useBases, useChoosePlan, useCost, useEditLegTrip, useEditPlanShops, usePlanHistory, usePlanShops, useReadiness, useRoadPath, useSetFarPrice, useSuggestPlan, type Channel, type PlanLeg, type PlannerMode, type SuggestResult } from "@/lib/api/costing";
import { useRates } from "@/lib/api/recce-cost";
import { useActiveVendors, useVendorSkills, type Vendor } from "@/lib/api/vendors";
import { formatDateTime, todayIst } from "@/lib/format";
import { cn } from "@/lib/utils";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const MODES: { key: PlannerMode; label: string; hint: string }[] = [
  { key: "BOTH", label: "Both", hint: "Cheaper one for each area" },
  { key: "VENDOR", label: "Vendors", hint: "Always a vendor where one covers the area" },
  { key: "IN_HOUSE", label: "In-house", hint: "Recce team does every area" },
];

/** What changed, as readable lines (used here and in the admin project view). */
export function PlanHistory({ projectId }: { projectId: string }) {
  const h = usePlanHistory(projectId);
  if (h.isPending) return <p className="p-4 text-sm text-muted-foreground">Loading history…</p>;
  if (h.isError) return <ErrorState error={h.error} onRetry={() => h.refetch()} />;
  if (!h.data.length) return <EmptyState title="No planning changes yet" description="Suggestions, shop changes and vendor choices are listed here." />;
  return (
    <ol className="max-h-96 divide-y divide-border overflow-y-auto">
      {h.data.map((r) => (
        <li key={r._id} className="px-4 py-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-navy">{r.user?.name ?? "User"}</span>
            {r.user?.role && <span className="text-xs text-muted-foreground">{r.user.role.replace(/_/g, " ").toLowerCase()}</span>}
            <span className="text-xs text-muted-foreground">{formatDateTime(r.at)}</span>
            <Badge>{r.action === "PLAN_SHOPS_EDIT" ? "Shops edited" : r.action === "PLAN_TRIP_EDIT" ? "Trip, travel & stay edited" : r.action === "COST_SUGGEST_APPLY" ? "Suggestion used" : r.action === "PLAN_FAR_PRICE" ? "Travelling cost changed" : r.action === "PLAN_CHOOSE" ? "Vendor changed" : r.action === "COST_ASSIGN" ? "Assigned" : "Plan updated"}</Badge>
          </p>
          {r.reason && <p className="mt-1 text-muted-foreground">{r.reason}</p>}
          {r.changes.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs">
              {r.changes.map((c, i) => (
                <li key={i}><span className="font-medium text-navy">{c.field}</span>: {c.oldValue != null && <span className="text-muted-foreground line-through">{String(c.oldValue)}</span>} {c.newValue != null && <span>{String(c.newValue)}</span>}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

type HistRow = NonNullable<ReturnType<typeof usePlanHistory>["data"]>[number];
const addDays = (wall: string, n: number) => { const d = new Date(`${wall.slice(0, 10)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) + wall.slice(10); };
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

/** Operations edits one area's trip dates and stay. Everything is worked out again by the server; the change and its reason go to the history. */
function EditTrip({ projectId, leg, plan, edits, onClose }: { projectId: string; leg: PlanLeg; plan: { start: string; end: string } | null; edits: HistRow[]; onClose: () => void }) {
  const toast = useToast();
  const save = useEditLegTrip(projectId);
  const [tomorrow] = useState(() => new Date(Date.now() + 86_400_000 + 330 * 60_000).toISOString().slice(0, 10));
  const own = leg.scheduled && leg.tripStart && leg.tripEnd;
  const [start, setStart] = useState(own ? leg.tripStart! : plan?.start ?? `${tomorrow}T08:00`);
  const [end, setEnd] = useState(own ? leg.tripEnd! : plan ? addDays(plan.start, Math.max(0, leg.calc.inHouse.nights)).slice(0, 10) + plan.end.slice(10) : `${tomorrow}T20:00`);
  const [stay, setStay] = useState<"RULE" | "ALLOW" | "REFUSE">(leg.stayOverride === true ? "ALLOW" : leg.stayOverride === false ? "REFUSE" : "RULE");
  const [amount, setAmount] = useState(leg.stayAmountOverride != null ? String(leg.stayAmountOverride) : "");
  const [stayWhy, setStayWhy] = useState(leg.stayReason ?? "");
  const [travel, setTravel] = useState<"AUTO" | "BIKE" | "BUS">(leg.transport ?? "AUTO");
  const [busClass, setBusClass] = useState<"NORMAL" | "DELUXE" | "SUPERFAST">(leg.busClass ?? "NORMAL");
  const [fare, setFare] = useState(leg.busFareOverride != null ? String(leg.busFareOverride) : "");
  const [travelWhy, setTravelWhy] = useState(leg.transportReason ?? "");
  const [why, setWhy] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const nights = nightsOf(start, end);
  const c = leg.calc.inHouse;
  const needStayWhy = stay !== "RULE" || amount !== "";
  const needTravelWhy = (travel !== "AUTO" && travel !== c.suggestedTransport) || fare !== "";
  const fareHint = c.busFareSource === "MASTER" ? "From the Admin bus fare master for this route" : c.busFareSource === "EDITED" ? "Fixed by hand" : "Estimate from the distance table: this route is not in the Admin bus fare master";
  const mine = edits.filter((e) => e.changes.some((x) => String(x.field).startsWith(`${leg.name}: `)));
  const submit = () => {
    const e: Record<string, string> = {};
    if (!start) e.tripStart = "Pick the start";
    if (!end) e.tripEnd = "Pick the end";
    if (start && end && end <= start) e.tripEnd = "The trip must end after it starts";
    if (needStayWhy && stayWhy.trim().length < 3) e.stayReason = "Say why the stay is changed";
    if (needTravelWhy && travelWhy.trim().length < 3) e.travelReason = "Say why the travel is changed";
    if (why.trim().length < 5) e.reason = "Say why you are changing it (at least 5 characters)";
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({ key: leg.key, body: { tripStart: start, tripEnd: end, stayOverride: stay === "ALLOW" ? true : stay === "REFUSE" ? false : null, stayAmountOverride: amount === "" ? null : Number(amount), stayReason: needStayWhy ? stayWhy.trim() : null, transport: travel === "AUTO" ? null : travel, busClass, busFareOverride: fare === "" ? null : Number(fare), transportReason: needTravelWhy ? travelWhy.trim() : null, reason: why.trim() } }, {
      onSuccess: () => { toast("Trip and stay updated. The cost is worked out again"); onClose(); },
      onError: (er) => { const m = errorMessage(er); setErrors({ reason: m }); toast(m, "error"); },
    });
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} persistent title={`Trip, travel & stay · ${leg.name}`} description={`Now: ${c.days} day(s), ${c.nights} night(s), ${c.meals} meal(s) · food ${inr(c.food)} · stay ${inr(c.stay)} · in-house ${inr(c.total)}`}
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save and recalculate</Button></div>}>
      <div className="space-y-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Trip starts" htmlFor="et-s" error={errors.tripStart}><DateTimeInput id="et-s" value={start} onChange={setStart} /></Field>
          <Field label="Trip ends" htmlFor="et-e" error={errors.tripEnd}><DateTimeInput id="et-e" value={end} onChange={setEnd} /></Field>
          <Field label="Nights away" htmlFor="et-n" hint="Changing the nights moves the end date to match"><Input id="et-n" inputMode="numeric" maxLength={2} value={String(nights)} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "").slice(0, 2) || 0); if (start) setEnd(addDays(start, n).slice(0, 10) + (end.slice(10) || "T18:00")); }} /></Field>
          <Field label="Stay" htmlFor="et-stay" hint="Allow stay adds a night: food is counted for each day and the night rate is added"><Select id="et-stay" value={stay} onChange={(e) => { const v = e.target.value as typeof stay; setStay(v); if (v === "ALLOW" && start && end && nightsOf(start, end) === 0) setEnd(addDays(start, 1).slice(0, 10) + (end.slice(10) || "T18:00")); }}><option value="RULE">Follow the rule</option><option value="ALLOW">Allow stay</option><option value="REFUSE">Do not allow stay</option></Select></Field>
          <Field label="Fix the stay amount (₹, whole trip)" htmlFor="et-amt" hint="Leave blank to use nights × the night rate"><Input id="et-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 8))} /></Field>
          {needStayWhy && <Field label="Why is the stay changed? *" htmlFor="et-sw" error={errors.stayReason}><Input id="et-sw" maxLength={500} value={stayWhy} onChange={(e) => setStayWhy(e.target.value)} /></Field>}
        </div>
        <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
          <p className="text-xs text-muted-foreground sm:col-span-2">Travel: bike or bus follows the bike distance limit set by Admin (Recce Cost). Suggested here: <b className="text-navy">{c.suggestedTransport === "BUS" ? "Bus" : "Bike"}</b> ({Math.round(leg.distanceKm)} km). Now: {c.transport === "BUS" ? `bus ${inr(c.busFarePerSeat)} per seat each way (${inr(c.bus)} there and back)` : `bike, fuel ${inr(c.fuel)}`}. {c.transport === "BUS" ? fareHint : ""}</p>
          <Field label="Travel by" htmlFor="et-tr"><Select id="et-tr" value={travel} onChange={(e) => setTravel(e.target.value as typeof travel)}><option value="AUTO">Follow the suggestion</option><option value="BIKE">Bike</option><option value="BUS">Bus</option></Select></Field>
          <Field label="Bus type" htmlFor="et-bc"><Select id="et-bc" value={busClass} onChange={(e) => setBusClass(e.target.value as typeof busClass)}><option value="NORMAL">Ordinary</option><option value="DELUXE">Deluxe</option><option value="SUPERFAST">Express / Superfast</option></Select></Field>
          <Field label="Fix the bus fare (₹, one way, per seat)" htmlFor="et-bf" hint="Leave blank to use the Admin fare for this route"><Input id="et-bf" inputMode="decimal" value={fare} onChange={(e) => setFare(e.target.value.replace(/[^\d.]/g, "").slice(0, 6))} /></Field>
          {needTravelWhy && <Field label="Why is the travel changed? *" htmlFor="et-tw" error={errors.travelReason}><Input id="et-tw" maxLength={500} value={travelWhy} onChange={(e) => setTravelWhy(e.target.value)} /></Field>}
        </div>
        <Field label="Reason for this change *" htmlFor="et-why" error={errors.reason} hint="Saved in the history with your name and the time"><Input id="et-why" maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="rounded-lg border border-border">
          <p className="border-b border-border bg-muted/40 px-3 py-2 text-xs font-semibold text-navy">Earlier changes to this area ({mine.length})</p>
          {mine.length === 0 ? <p className="px-3 py-2 text-xs text-muted-foreground">No changes yet.</p> : <TripEdits rows={mine} area={leg.name} />}
        </div>
      </div>
    </Modal>
  );
}

/** The trip & stay changes of one area: who, when, why, and each old value against the new one. */
function TripEdits({ rows, area }: { rows: HistRow[]; area: string }) {
  return (
    <ol className="max-h-56 divide-y divide-border overflow-y-auto text-xs">
      {rows.map((r) => (
        <li key={r._id} className="px-3 py-2">
          <p><span className="font-semibold text-navy">{r.user?.name ?? "User"}</span> <span className="text-muted-foreground">{formatDateTime(r.at)}</span></p>
          {r.reason && <p className="text-muted-foreground">{r.reason}</p>}
          <ul className="mt-0.5 space-y-0.5">{r.changes.filter((c) => String(c.field).startsWith(`${area}: `)).map((c, i) => <li key={i}><span className="font-medium text-navy">{String(c.field).slice(area.length + 2)}</span>: {c.oldValue != null && <span className="text-muted-foreground line-through">{String(c.oldValue)}</span>} {c.newValue != null && <span>{String(c.newValue)}</span>}</li>)}</ul>
        </li>
      ))}
    </ol>
  );
}

/** Add or remove shops of one suggested area. A reason is required and goes to the history. */
function EditShops({ projectId, areaKey, areaName, onClose }: { projectId: string; areaKey: string; areaName: string; onClose: () => void }) {
  const toast = useToast();
  const shops = usePlanShops(projectId);
  const edit = useEditPlanShops(projectId);
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const list = shops.data ?? [];
  const inArea = (id: string) => list.find((s) => s.id === id)?.planArea === areaKey;
  const want = (id: string) => picked[id] ?? inArea(id);
  const add = list.filter((s) => !inArea(s.id) && want(s.id)).map((s) => s.id);
  const remove = list.filter((s) => inArea(s.id) && !want(s.id)).map((s) => s.id);
  const shown = list.filter((s) => !q.trim() || `${s.name} ${s.location} ${s.district}`.toLowerCase().includes(q.trim().toLowerCase()));
  const save = () =>
    edit.mutate({ areaKey, add, remove, reason: reason.trim() }, { onSuccess: () => { toast("Area updated and saved in the history"); onClose(); }, onError: (e) => toast(errorMessage(e), "error") });
  return (
    <Modal
      open
      persistent
      onOpenChange={(o) => !o && onClose()}
      title={`Edit shops: ${areaName}`}
      description="Tick the shops this area should have. Unticking a shop leaves it out of the plan; ticking one from another area moves it here."
      className="max-w-2xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{add.length} to add · {remove.length} to remove</span>
          <div className="flex gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={(!add.length && !remove.length) || reason.trim().length < 3} loading={edit.isPending} onClick={save}><Save className="size-4" aria-hidden /> Save changes</Button></div>
        </div>
      }
    >
      <div className="space-y-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search shop, area or district" aria-label="Search shops" />
        <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {shops.isPending ? <li className="p-3 text-sm text-muted-foreground">Loading shops…</li> : shown.map((s) => (
            <li key={s.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                <input type="checkbox" className="size-4" checked={want(s.id)} onChange={(e) => setPicked((p) => ({ ...p, [s.id]: e.target.checked }))} />
                <span className="min-w-0 flex-1 truncate">{s.name}<span className="ml-2 text-xs text-muted-foreground">{[s.location, s.district].filter(Boolean).join(", ")}</span></span>
                {!inArea(s.id) && <span className="text-xs text-muted-foreground">{s.planArea ? "other area" : "not planned"}</span>}
              </label>
            </li>
          ))}
        </ul>
        <div>
          <label htmlFor="edit-reason" className="mb-1 block text-xs font-medium text-navy">Reason <span className="text-loss">*</span></label>
          <Input id="edit-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are the shops changed?" />
        </div>
      </div>
    </Modal>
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
 * Shop ids in visiting order. Shops at the same map point form one stop (they are the same area), stops are visited nearest
 * first from the start point, and inside a stop shops with the same pincode / street text sit together. A shop without a point
 * is placed next to the shops of its pincode (else its town); the rest go last, grouped the same way.
 */
export function routeOrder(ids: string[], byId: Map<string, OrderShop>, origin: { lat: number; lng: number } | null): string[] {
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
  const left = [...stops.values()];
  const out: string[] = [];
  let here = origin ?? (left[0] ? { lat: left[0].lat, lng: left[0].lng } : null);
  while (left.length && here) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (km(here, left[i]!) < km(here, left[best]!)) best = i;
    const [stop] = left.splice(best, 1);
    out.push(...stop!.ids.sort(byKey));
    here = stop!;
  }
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
const PALETTE = ["#1e3a8a", "#b45309", "#047857", "#6d28d9", "#be123c", "#0e7490", "#4d7c0f", "#9a3412", "#4338ca", "#475569"];
const IN_COLOR = "#1e3a8a";
const VENDOR_COLOR = "#0f766e";

type FieldPlan = NonNullable<SuggestResult["proposals"][number]["fieldPlan"]>;
interface Option { total: number; perShop: number; lines: { label: string; amount: number; how?: string; edited?: string }[]; shopCount?: number; note?: string; plan?: FieldPlan | null; firstKm?: number | null; byBus?: boolean; stayForced?: boolean; nights?: number }
interface AreaCard {
  key: string; name: string; district: string; shops: string[]; routeKm: number; saved: boolean;
  channel: Channel | null; vendorId: string | null; vendorName: string | null;
  inHouse: Option; vendor: Option | null; reasons: string[]; warnings: string[];
  /** The chosen vendor's travelling (far) cost: `available` = the vendor really is far from the shops, `on` = Operations switched it on. */
  far: { on: boolean; available: boolean; normal: number; farRate: number; km: number | null } | null;
  /** The vendors offered for this route (works in the area / nearest / lowest cost), with their saved price. */
  candidates: { vendorId?: string; name: string; rate: number; total: number; km: number | null; tags: string[]; place: string | null; skills: string[]; farAvailable?: boolean; farRate?: number }[];
}
const costOf = (c: AreaCard) => (c.channel === "VENDOR" && c.vendor ? c.vendor.total : c.inHouse.total);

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
function ChoiceTile({ title, sub, total, perShop, color, active, cheapest, badge, onPick, empty }: { title: string; sub?: string | undefined; total?: number; perShop?: number; color: string; active: boolean; cheapest?: boolean; badge?: string | undefined; onPick?: (() => void) | undefined; empty?: string }) {
  const body = empty ? <p className="mt-1 text-xs text-muted-foreground">{empty}</p> : (
    <>
      <span className="truncate text-xs text-muted-foreground" title={sub}>{sub}</span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-lg font-semibold tabular-nums text-navy">{inr(total ?? 0)}</span>
        <span className="text-xs text-muted-foreground">{inr(perShop ?? 0)} / shop</span>
        {cheapest && <span className="ml-auto rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Cheapest</span>}
      </span>
    </>
  );
  return (
    <Glow on={!!cheapest}><button type="button" role="radio" aria-checked={active} disabled={!onPick} onClick={onPick}
      className={cn("flex h-full w-full min-w-0 flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors", cheapest && "border-transparent", active ? "border-navy bg-muted/50 ring-2 ring-navy/15" : "border-border hover:bg-muted/30", !onPick && "cursor-default hover:bg-transparent")}>
      <span className="flex items-center gap-1.5 text-sm font-semibold text-navy">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        <span className="truncate">{title}</span>
        {badge && <span className="ml-auto shrink-0 rounded-full bg-navy px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">{badge}</span>}
      </span>
      {body}
    </button></Glow>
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

/** Type-to-filter vendor list: matches the vendor name, vendor ID (code), mobile number or cost, cheapest first. */
function VendorPicker({ label, vendors, disabled, onPick }: { label: string; vendors: Vendor[]; disabled: boolean; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return vendors
      .filter((v) => v.ratePerShop != null && !!v.zohoContactId)
      .filter((v) => !t || [v.name, v.code, v.mobile, String(v.ratePerShop)].some((x) => (x ?? "").toLowerCase().includes(t)))
      .sort((x, y) => x.ratePerShop! - y.ratePerShop!)
      .slice(0, 30);
  }, [vendors, q]);
  return (
    <div ref={box} className="relative">
      <Input aria-label={label} disabled={disabled} value={q} placeholder="Search vendor by name, ID, number or cost…" autoComplete="off" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
      {open && (
        <ul role="listbox" aria-label="Vendors" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-card">
          {list.length === 0 ? <li className="px-3 py-2 text-xs text-muted-foreground">No vendor with a cost matches.</li> : list.map((v) => (
            <li key={v._id} role="option" aria-selected={false}>
              <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60" onClick={() => { onPick(v._id); setOpen(false); setQ(""); }}>
                <span className="min-w-0"><span className="block truncate font-medium text-navy">{v.name}</span><span className="block truncate text-xs text-muted-foreground">{v.code} · {showMobile(v.mobile)}</span></span>
                <span className="shrink-0 font-semibold tabular-nums text-navy">₹{v.ratePerShop}/shop</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The in-house trip at a glance: the days and shops of each day, and the accommodation switch (the night away and its cost). */
function TripPlan({ c, canEdit, busy, onStay, onTrip }: { c: AreaCard; canEdit: boolean; busy: boolean; onStay: (on: boolean) => void; onTrip: () => void }) {
  const p = c.inHouse.plan;
  const nights = c.saved ? (c.inHouse.nights ?? 0) : (p?.nights ?? c.inHouse.nights ?? 0);
  const on = nights > 0;
  const needed = !c.saved && !!p?.stayNeeded;
  const why = needed
    ? (c.inHouse.byBus && c.inHouse.firstKm ? `Needed: the first shop is ${c.inHouse.firstKm} km away, so the day goes in travel` : `Needed: ${c.shops.length} shops do not fit one day`)
    : on ? (c.saved ? `${nights} night${nights > 1 ? "s" : ""} away. Change it in Edit trip & stay` : "Added by you: one night away, food for each day")
    : p ? `Not needed: the shops fit one day, back the same evening` : "Switch on if the team must stay overnight";
  const canToggle = canEdit && !busy && !needed && (c.saved ? c.channel === "IN_HOUSE" : true);
  const toggle = () => (c.saved ? onTrip() : onStay(!on));
  return (
    <div className={cn("rounded-xl border border-border bg-muted/30 p-3", F.small)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("font-semibold text-navy", F.body)}>Trip plan</p>
        {p && <p className="text-muted-foreground">{p.workStart}–{p.workEnd} a day · {p.minutesPerShop} min a shop · {p.shopsPerFullDay} shops fit a full day</p>}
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

function Card({ c, color, hot, onHot, selected, onSelect, shopNames, shopList, focusId, placingId, onFocusShop, onMap, canEdit, vendors, onChoose, onPreview, onEdit, onTrip, onStay, onFar, stayBusy, edits, busy }: {
  c: AreaCard; color: string; hot: boolean; onHot: (on: boolean) => void; selected: boolean; onSelect: () => void; shopNames: string[]; shopList: { id: string; name: string; pinned: boolean }[]; focusId: string | null; placingId: string | null; onFocusShop: (id: string) => void; onMap: number; canEdit: boolean; vendors: Vendor[];
  onChoose: (channel: Channel, vendorId?: string) => void; onPreview: (channel: Channel, vendorId?: string) => void; onEdit: () => void; onTrip: () => void; onStay: (on: boolean) => void; onFar: (on: boolean, reason?: string) => void; stayBusy: boolean; edits: HistRow[]; busy: boolean;
}) {
  /** A saved plan changes at once; on the unsaved suggestion the pick is kept until "Use this plan". */
  const pick = (channel: Channel, vendorId?: string) => (c.saved ? onChoose(channel, vendorId) : onPreview(channel, vendorId));
  const inCheaper = !c.vendor || c.inHouse.total <= c.vendor.total;
  const useVendor = c.channel === "VENDOR" && !!c.vendor;
  const gap = c.vendor ? Math.abs(c.inHouse.total - c.vendor.total) : 0;
  const warn = c.warnings.length;
  const meta = [`${c.shops.length} shop${c.shops.length > 1 ? "s" : ""}${onMap < c.shops.length ? ` (${onMap} on map)` : ""}`, c.routeKm > 0 ? `${Math.round(c.routeKm * 100) / 100} km round trip` : "", c.vendor && gap > 0 ? `${inCheaper ? "in-house" : "vendor"} saves ${inr(gap)}` : ""].filter(Boolean).join(" · ");
  return (
    <article data-area={c.key} onMouseEnter={() => onHot(true)} onMouseLeave={() => onHot(false)} style={{ borderLeftColor: color }}
      className={cn("@container min-w-0 rounded-xl border border-l-4 bg-surface shadow-soft transition-shadow", selected ? "border-navy ring-2 ring-navy/20" : hot ? "border-navy/50 shadow-card" : "border-border")}>
      {/* The title row: the route, its shops and km. Click it to show the route on the map and open the details (trip plan, cost table, vendors). */}
      <button type="button" aria-expanded={selected} aria-controls={`area-body-${c.key}`} onClick={onSelect} className="flex w-full items-center gap-3 rounded-t-xl px-3 py-2.5 text-left hover:bg-muted/30">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn("truncate font-semibold text-navy", F.title)}>{c.name}</span>
            {warn > 0 && <span title={c.warnings.join("\n")} className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fff7ed] px-1.5 py-0.5 text-[10px] font-semibold text-approval"><TriangleAlert className="size-3" aria-hidden />{warn}</span>}
          </span>
          <span className={cn("block truncate text-muted-foreground", F.small)} title={meta}>{meta}</span>
        </span>
        <span className={cn("flex shrink-0 items-center gap-1 text-muted-foreground", F.small)}>{selected ? "Less" : "Details"}<ChevronDown className={cn("size-4 transition-transform", selected && "rotate-180")} aria-hidden /></span>
      </button>
      {/* In-house against vendor: always in view, so the choice is made without opening anything. */}
      <div className="space-y-2 px-3 pb-3">
        <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2" role="radiogroup" aria-label="Who does this route">
          <ChoiceTile title="In-house team" sub={c.inHouse.note} total={c.inHouse.total} perShop={c.inHouse.perShop} color={IN_COLOR} active={c.channel === "IN_HOUSE"} cheapest={inCheaper && !!c.vendor} badge={c.channel === "IN_HOUSE" ? (c.saved ? "Selected" : "★ Suggested") : undefined} onPick={canEdit && !busy ? () => pick("IN_HOUSE") : undefined} />
          <ChoiceTile title={c.vendorName ?? "Vendor"} sub={c.vendor?.note} {...(c.vendor ? { total: c.vendor.total, perShop: c.vendor.perShop } : { empty: "No vendor with a cost in Vendor master for this route. Add costs in Vendors → Vendor master" })} color={VENDOR_COLOR} active={c.channel === "VENDOR"} cheapest={!!c.vendor && !inCheaper} badge={c.channel === "VENDOR" ? (c.saved ? "Selected" : "★ Suggested") : undefined} onPick={canEdit && !busy && c.vendorId ? () => pick("VENDOR", c.vendorId!) : undefined} />
        </div>
        {c.saved && canEdit && <VendorPicker label={`Vendor for ${c.name}`} disabled={busy} vendors={vendors} onPick={(id) => onChoose("VENDOR", id)} />}
        {c.channel === "VENDOR" && <FarPriceRow key={`${c.key}-${c.vendorId}`} c={c} canEdit={canEdit} busy={busy || stayBusy} onFar={onFar} />}
      </div>
      {selected && (
      <div id={`area-body-${c.key}`} className="space-y-3 border-t border-border p-3">
      {canEdit && c.saved && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onEdit}><Pencil className="size-3.5" aria-hidden /> Edit shops</Button>
          {c.channel === "IN_HOUSE" && <Button size="sm" variant="outline" onClick={onTrip}><Pencil className="size-3.5" aria-hidden /> Edit trip & stay</Button>}
        </div>
      )}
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

      {(c.inHouse.plan || !c.saved || c.channel === "IN_HOUSE") && <TripPlan c={c} canEdit={canEdit} busy={busy || stayBusy} onStay={onStay} onTrip={onTrip} />}
      <CostTable opt={useVendor ? c.vendor! : c.inHouse} title={useVendor ? (c.vendorName ?? "Vendor") : "In-house team"} />
      {edits.length > 0 && (
        <details className={cn("rounded-xl border border-border", F.small)}>
          <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-navy">Trip & stay changes ({edits.length})</summary>
          <div className="border-t border-border"><TripEdits rows={edits} area={c.name} /></div>
        </details>
      )}

      {c.candidates.some((v) => v.name !== c.vendorName) && (
        <details className={cn("rounded-xl border border-border", F.small)}>
          <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-navy">Vendors with cost ({c.candidates.filter((v) => v.name !== c.vendorName).length}), nearest first{canEdit && <span className="ml-2 font-normal text-muted-foreground">· click one to use it for this route</span>}</summary>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto border-t border-border">
            {[...c.candidates].filter((v) => v.name !== c.vendorName).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.total - b.total).map((v, i) => (
              <li key={v.name} {...(canEdit && !busy && v.vendorId ? { role: "button" as const, tabIndex: 0, title: "Use this vendor for this route", onClick: () => pick("VENDOR", v.vendorId!), onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && pick("VENDOR", v.vendorId!) } : {})} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2", canEdit && !busy && v.vendorId && "cursor-pointer hover:bg-muted/60")}>
                <span className={cn("flex min-w-32 flex-1 items-center gap-2 font-medium text-navy", F.body)}><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-bold text-white" title={`Number ${i + 1} nearest`}>{i + 1}</span>{v.name}</span>
                <span className="tabular-nums text-navy">₹{v.rate}/shop <span className="text-muted-foreground">· {inr(v.total)}</span>{v.farAvailable && v.farRate != null && v.farRate !== v.rate && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800" title="Added only when Travelling cost is switched on for this route">far · travelling ₹{v.farRate}/shop</span>}</span>
                <span className="text-muted-foreground">{[v.place, v.km != null ? `${v.km} km` : "distance unknown", v.skills.length ? v.skills.join(", ") : "no skills saved"].filter(Boolean).join(" · ")}</span>
                <span className="flex gap-1">{v.tags.filter((t) => t !== "Lowest cost").map((t) => <span key={t} className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", t === "Not registered" || t.startsWith("Waiting") ? "bg-amber-100 text-amber-800" : t.startsWith("Rejected") ? "bg-red-100 text-red-800" : t === "Approved" ? "bg-emerald-100 text-emerald-800" : "bg-muted text-navy")}>{t === "Not registered" ? "Zoho vendor, not onboarded in CRM" : t}</span>)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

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

/**
 * Pre-setup (like the Smart Recce Planner): the verified shops are grouped into routes on a map; every route shows the
 * in-house team against the vendor with the cost lines and the gap between them, the budget is shown as a ring chart, and
 * Operations can use the suggestion, then change who does a route or add / remove shops. Changes go to the history.
 */
export function PreSetup({ projectId, canEdit, actionSlot }: { projectId: string; canEdit: boolean; /** Where the plan summary and "Use this plan" are drawn (the step footer bar). */ actionSlot: HTMLElement | null }) {
  const toast = useToast();
  const suggest = useSuggestPlan(projectId);
  const choose = useChoosePlan(projectId);
  const ready = useReadiness(projectId).data;
  const cost = useCost(projectId);
  const shops = usePlanShops(projectId);
  const vendors = useActiveVendors(canEdit);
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
  const [editing, setEditing] = useState<{ key: string; name: string } | null>(null);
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
  const addBase = useAddBase();
  const saved = useMemo(() => (cost.data?.saved ? cost.data.plan.legs : []), [cost.data]);
  const first = useRef(false);
  /** Operations' own pick per route on the unsaved suggestion (area key -> vendor id or IN_HOUSE); sent with "Use this plan". */
  const [picks, setPicks] = useState<Record<string, string>>({});
  /** Routes where Operations switched accommodation on (area key -> true); sent with every analysis so the plan adds the night and the stay cost. */
  const [stays, setStays] = useState<Record<string, boolean>>({});
  /** Routes where Operations switched the vendor's travelling (far) cost on (area key -> true); sent with every analysis. Off unless switched on. */
  const [fars, setFars] = useState<Record<string, boolean>>({});
  const setFarPrice = useSetFarPrice(projectId);
  const [sch, setSch] = useState<Sched>({ sd: "", st: "07:00", ed: "", et: "18:00" });
  const [tripFor, setTripFor] = useState<string | null>(null);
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

  const run = (apply: boolean, over?: { mode?: PlannerMode; skills?: string[]; require?: boolean; stays?: Record<string, boolean>; fars?: Record<string, boolean> }) =>
    suggest.mutate({ skills: over?.skills ?? picked, requireSkills: over?.require ?? require, apply, groupBy: "area", mode: over?.mode ?? mode, ...(schedule ? { schedule } : {}), ...(Object.keys(over?.stays ?? stays).length ? { stayAreas: over?.stays ?? stays } : {}), ...(Object.keys(over?.fars ?? fars).length ? { farAreas: over?.fars ?? fars } : {}), ...(apply && Object.keys(picks).length ? { overrides: picks } : {}) }, {
      onSuccess: (r) => { setPicks({}); if (apply) { setStays({}); setFars({}); } setResult(apply ? null : r); if (apply) toast("Plan saved. Now you can change who does a route or edit its shops"); },
      onError: (e) => toast(errorMessage(e), "error"),
    });
  // The suggestion appears by itself as soon as verified shops exist; changing the mode or a skill refreshes it.
  useEffect(() => {
    if (!first.current && ready?.verified) { first.current = true; run(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready?.verified]);
  // Changing the schedule works the plan out again (a moment after the last key press).
  const lastSchedule = useRef("");
  useEffect(() => {
    if (!first.current || scheduleKey === lastSchedule.current) return;
    lastSchedule.current = scheduleKey;
    if (!scheduleKey) return;
    const t = setTimeout(() => run(false), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleKey]);
  const change = (o: { mode?: PlannerMode; skills?: string[]; require?: boolean }) => {
    if (o.mode) setMode(o.mode);
    if (o.skills) setPicked(o.skills);
    if (o.require !== undefined) setRequire(o.require);
    if (ready?.verified) run(false, o);
  };

  const rates = cost.data?.rates;
  const inHouseLines = (days: number, nights: number, km: number, travel: number, food: number, stay: number, local = 0, bus = 0, byBus = false, fare = 0, stayAuto?: number) => [
    ...(local > 0 ? [{ label: byBus ? `Local (${days} day${days > 1 ? "s" : ""} × ₹${rates?.localBusPerDay ?? 250} + bus stand / start location to office ₹${rates?.busHomeLocalPerTrip ?? 150})` : `Local (${days} day${days > 1 ? "s" : ""}${rates ? ` × ₹${rates.localPerDay}` : ""})`, amount: local }] : []),
    { label: `Food (${days} day${days > 1 ? "s" : ""}${rates ? ` × ₹${rates.foodPerDay}` : ""})`, amount: food },
    ...(nights > 0 ? [{ label: stayAuto != null && Math.abs(stayAuto - stay) > 0.005 ? `Stay (${nights} night${nights > 1 ? "s" : ""}) · edited, rule amount ${inr(stayAuto)}` : `Stay (${nights} night${nights > 1 ? "s" : ""}${rates ? ` × ₹${rates.stayPerNight}` : ""})`, amount: stay }] : []),
    ...(byBus ? [{ label: `Bus fare (2 ways × ₹${fare})`, amount: bus }] : [{ label: `Travel (${Math.round(km * 100) / 100} km${rates ? ` × ₹${rates.fuelRatePerKm}` : ""})`, amount: travel }]),
  ];
  const cards: AreaCard[] = useMemo(() => {
    if (result) {
      return result.proposals.map((p) => {
        // The vendor shown is the one chosen by the suggestion, else the lowest cost (a vendor only in Vendor master counts, to compare with the team).
        const lowest = [...p.vendors].sort((a, b) => a.total - b.total || (a.nearKm ?? 1e9) - (b.nearKm ?? 1e9))[0];
        const pick = picks[p.key];
        const v = (pick && pick !== "IN_HOUSE" ? p.vendors.find((x) => x.vendorId === pick) : undefined) ?? p.vendors.find((x) => x.vendorId === p.recommended.vendorId) ?? lowest;
        return {
          key: p.key, name: p.name, district: p.district, shops: p.siteIds, routeKm: p.routeKm, saved: false,
          channel: pick ? (pick === "IN_HOUSE" ? "IN_HOUSE" as const : "VENDOR" as const) : p.recommended.channel, vendorId: v?.vendorId ?? null, vendorName: v?.name ?? null,
          inHouse: { total: p.inHouse.total, perShop: p.inHouse.perShop, note: `${p.inHouse.days} day${p.inHouse.days > 1 ? "s" : ""}, ${p.inHouse.nights} night${p.inHouse.nights === 1 ? "" : "s"}`, shopCount: p.siteIds.length, lines: p.inHouse.lines ?? inHouseLines(p.inHouse.days, p.inHouse.nights, p.routeKm, p.inHouse.travel, p.inHouse.food, p.inHouse.stay, p.inHouse.local, p.inHouse.bus ?? 0, p.inHouse.transport === "BUS", p.inHouse.busFarePerSeat ?? 0), plan: p.fieldPlan ?? null, stayForced: p.stayForced ?? false, nights: p.inHouse.nights, firstKm: p.firstKm ?? null, byBus: p.inHouse.transport === "BUS" },
          vendor: v ? { total: v.total, perShop: v.perShop, note: vendorNote(p.shops, v.perShopRate, v.rateSource, [...(v.far ? [`travelling cost on: ${v.awayKm ?? ""} km from the shops`] : v.farAvailable ? [`${v.awayKm ?? ""} km from the shops, travelling cost off`] : []), ...(v.nearKm != null ? [`nearest, about ${v.nearKm} km away`] : []), ...(v.pendingRate != null ? [`₹${v.pendingRate} waiting for approval`] : []), ...(v.days ? [`about ${v.days} day${v.days > 1 ? "s" : ""}`] : []), ...(v.skills.length ? [v.skills.join(", ")] : [])]), lines: [] } : null,
          reasons: p.reasons, warnings: p.warnings,
          far: v ? { on: !!p.farOn, available: !!v.farAvailable, normal: v.normalRate ?? v.perShopRate, farRate: v.farRate ?? v.perShopRate, km: v.awayKm ?? null } : null,
          candidates: p.vendors.map((x) => ({ vendorId: x.vendorId, name: x.name, rate: x.perShopRate, total: x.total, km: x.nearKm ?? null, tags: x.tags ?? [], place: x.place ?? null, skills: x.skills, farAvailable: !!x.farAvailable, farRate: x.farRate ?? x.perShopRate })),
        };
      });
    }
    return saved.map((l) => ({
      key: l.key, name: l.name, district: l.district ?? "", shops: (shops.data ?? []).filter((s) => s.planArea === l.key).map((s) => s.id), routeKm: l.routeKm ?? 0, saved: true,
      channel: l.channel ?? null, vendorId: l.vendor ?? null, vendorName: l.vendorName ?? null,
      inHouse: { nights: l.calc.inHouse.nights, total: l.calc.inHouse.total, perShop: l.calc.inHouse.perShop, note: `${l.calc.inHouse.days} day${l.calc.inHouse.days > 1 ? "s" : ""}, ${l.calc.inHouse.nights} night${l.calc.inHouse.nights === 1 ? "" : "s"}`, shopCount: l.shops, lines: l.calc.inHouse.lines ?? inHouseLines(l.calc.inHouse.days, l.calc.inHouse.nights, l.calc.inHouse.routeKm, l.calc.inHouse.fuel, l.calc.inHouse.food, l.calc.inHouse.stay, l.calc.inHouse.local, l.calc.inHouse.bus, l.calc.inHouse.transport === "BUS", l.calc.inHouse.busFarePerSeat, l.calc.inHouse.stayAuto) },
      vendor: l.vendorName ? { total: l.calc.vendor.total, perShop: l.calc.vendor.perShop, note: vendorNote(l.shops, l.calc.vendor.perShopRate, l.cardRate != null ? "VENDOR" : "COMPANY", l.calc.vendor.far ? ["travelling cost on (vendor is far from the shops)"] : l.calc.vendor.farAvailable ? ["vendor is far from the shops, travelling cost off"] : []), lines: [] } : null,
      reasons: l.calc.reasons, warnings: [], candidates: [],
      far: l.channel === "VENDOR" && l.vendorName ? { on: !!l.farPrice, available: !!l.calc.vendor.farAvailable, normal: l.calc.vendor.normalRate ?? l.calc.vendor.perShopRate, farRate: l.calc.vendor.farRate ?? l.calc.vendor.perShopRate, km: l.vendorKm ?? null } : null,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, saved, shops.data, rates, picks]);

  const chosen = cards.reduce((a, c) => a + costOf(c), 0);
  const allIn = cards.reduce((a, c) => a + c.inHouse.total, 0);
  const allVendor = cards.reduce((a, c) => a + (c.vendor?.total ?? c.inHouse.total), 0);
  const total = cards.reduce((a, c) => a + c.shops.length, 0);
  const inShops = cards.filter((c) => c.channel === "IN_HOUSE").reduce((a, c) => a + c.shops.length, 0);
  // A suggestion matters only when it differs from what is already saved (who does each route, and its shops).
  const dirty = !!result && (!saved.length || cards.length !== saved.length || cards.some((c) => { const s = saved.find((l) => l.key === c.key); return !s || (s.channel ?? null) !== c.channel || (s.vendor ?? null) !== c.vendorId || s.shops !== c.shops.length; }));

  const ownOrigin = cost.data?.project.origin;
  const base = result?.base;
  const origin = useMemo(() => ownOrigin ?? (base ? { name: base.name, lat: base.lat, lng: base.lng } : null), [ownOrigin, base]);
  // Each route's shops in visiting order (nearest next), so shops close to each other sit together in the list and on the map.
  const orderOf = useMemo(() => new Map(cards.map((c) => [c.key, routeOrder(c.shops, byId, origin)])), [cards, byId, origin]);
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
  const roadIds = useMemo(() => (roadFor ? (orderOf.get(roadFor) ?? []).filter((id) => { const s = byId.get(id); return s?.lat != null && s.lng != null; }) : []), [roadFor, orderOf, byId]);
  const road = useRoadPath(projectId, roadIds, origin);
  const roadOk = road.data?.ok ? road.data : null;
  // Where Google placed each shop of the route on the road line (a shop given by its address is put where Google finds that address).
  const placedAt = useMemo(() => (roadOk && watched === roadFor ? new Map(roadOk.stopsAt.map((p) => [p.siteId, p])) : null), [roadOk, watched, roadFor]);
  const { pins, paths } = useMemo(() => {
    const seen = new Map<string, number>();
    const lit = selected ?? hover;
    const paths = new Map<string, [number, number][]>();
    const pins = cards.flatMap((c, i) => (orderOf.get(c.key) ?? c.shops).flatMap((id, pos) => {
      const s = byId.get(id);
      if (s?.lat == null || s.lng == null) return [];
      const google = c.key === roadFor ? placedAt?.get(id) : undefined;
      // Shops with exactly the same position (found only down to the area) are spread a little so each can be seen and clicked.
      const k = `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
      const n = google ? 0 : (seen.get(k) ?? 0); if (!google) seen.set(k, n + 1);
      const a = n * 2.1; const r = 0.0007 * Math.sqrt(n);
      const lat = google ? google.pin.lat : s.lat + (n ? r * Math.sin(a) : 0), lng = google ? google.pin.lng : s.lng + (n ? r * Math.cos(a) : 0);
      paths.set(c.key, [...(paths.get(c.key) ?? []), [lat, lng]]);
      const where = google ? (google.exact ? "Exact spot of this address (Google)" : "Nearest spot Google found for this address") : "";
      return [{ id, name: `${pos + 1}. ${s.name}`, sub: [c.name, s.location, s.address, where].filter(Boolean).join(" · "), lat, lng, color: lit && lit !== c.key ? "#cbd5e1" : PALETTE[i % PALETTE.length]! }];
    }));
    return { pins, paths };
  }, [cards, byId, selected, hover, orderOf, roadFor, placedAt]);
  const routes = useMemo(() => {
    const path = watched ? paths.get(watched) : undefined;
    const i = cards.findIndex((c) => c.key === watched);
    const color = PALETTE[Math.max(0, i) % PALETTE.length]!;
    // Road line when Google answered for this very route; until then (or if it fails) the straight visiting order, which the note under the map says.
    if (roadOk && watched === roadFor) {
      // The road line, plus a short dashed line from where the road ends to the exact pin (as in Google Maps).
      const gap = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) > 0.00004;
      const links = [...roadOk.stopsAt.filter((p) => gap(p.road, p.pin)).map((p) => ({ from: p.road, to: p.pin })), ...(origin && roadOk.originRoad && gap(roadOk.originRoad, origin) ? [{ from: roadOk.originRoad, to: origin }] : [])];
      return [{ color, coords: roadOk.path }, ...links.map((l) => ({ color, dashed: true, coords: [[l.from.lat, l.from.lng], [l.to.lat, l.to.lng]] as [number, number][] }))];
    }
    return path?.length ? [{ color, coords: [...(origin ? [[origin.lat, origin.lng] as [number, number]] : []), ...path], arrows: true }] : [];
  }, [watched, paths, cards, origin, roadOk, roadFor]);
  const roadNote = !watched ? null : road.isFetching || watched !== roadFor ? "Finding the road route…" : roadOk && watched === roadFor ? `Road route (Google, two-wheeler): ${roadOk.km} km, about ${Math.floor(roadOk.minutes / 60)} h ${roadOk.minutes % 60} min, round trip` : road.data && !road.data.ok ? `Road route not found: ${road.data.issue}. The line shown is only the visiting order, not roads.` : road.isError ? "Road route could not be loaded. The line shown is only the visiting order, not roads." : null;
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
    setCoords.mutate({ id: placing, lat, lng }, { onSuccess: () => { toast("Shop placed on the map"); setFocusShop(placing); setPlacing(null); refresh(); run(false); }, onError: (e) => toast(errorMessage(e), "error") });
  };
  const onMapOf = (c: AreaCard) => c.shops.filter((id) => byId.get(id)?.lat != null).length;
  const unlocated = (shops.data ?? []).filter((s) => s.lat == null || s.lng == null).length;
  const setStart = (name: string, lat: number, lng: number) => setOrigin.mutate({ name, lat, lng }, { onSuccess: () => { toast(`Start point: ${name}`); setMoving(false); setPinned(null); setPlaceName(""); refresh(); run(false); }, onError: (e) => toast(errorMessage(e), "error") });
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
  const savePlace = () => pinned && addBase.mutate({ name: placeName.trim(), ...pinned }, { onSuccess: (b) => setStart(b.name, b.lat, b.lng), onError: (e) => toast(errorMessage(e), "error") });
  const stopMoving = () => { setMoving(false); setPinned(null); setPlaceName(""); };
  // The form to pin a new start point. It sits right above the map when the map is shown (so the address, the pin and Save are in one view), else in the setup card.
  const placeForm = moving ? (
    <div className="space-y-2 rounded-lg border border-dashed border-border bg-surface p-2.5">
      <div className="flex items-start gap-2">
        <textarea aria-label="Address" rows={2} maxLength={300} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Paste the address. Add ' - Adinn Factory' at the end to name it" className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-sm" />
        <Button size="sm" variant="outline" disabled={addr.trim().length < 6} loading={finding} onClick={findAddress}>Find on map</Button>
      </div>
      <p className="text-xs text-muted-foreground">{pinned ? "Position found. Check the pin on the map (click the map to move it), name it and save." : "Or click the place on the map."}</p>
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

  const mapBusyText = suggest.isPending ? "Working out the plan…" : loc.busy && unlocated > 0 ? `Placing shops on the map… ${loc.n} done` : watched && watched === roadFor && road.isFetching ? "Finding the road route…" : null;

  return (
    <div className="space-y-4">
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
              ? <RecceDates value={sch} onChange={setSch} canEdit={canEdit} busy={suggest.isPending} dayText={dayText} />
              : <div className="space-y-2.5"><SetupHead icon={CalendarDays} title="Recce dates" /><p className="text-sm text-muted-foreground">No verified shops yet. Verify shops in step 2.</p></div>}
          </div>
        </div>
        {ready && ready.verified > 0 && ready.unverified > 0 && <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">{ready.unverified} shop(s) are not verified and are left out of the plan.</p>}
      </section>

      {suggest.isError && <ErrorState error={suggest.error} onRetry={() => run(false)} />}
      {suggest.isPending && !cards.length && <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Reading the shops, finding vendors and working out the cost…</p>}

      {cards.length > 0 && (
        <>
          <BudgetStrip title={result ? "Suggested budget" : "Chosen budget"} total={chosen} hint={`${total} shops · ${inShops} in-house, ${total - inShops} vendor`} allIn={allIn} allVendor={allVendor} hover={hover} onHover={setHover}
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
                <AllocationMap pins={pins} routes={routes} origin={mapOrigin} height="100%" focusId={focusShop} fitIds={selected ? (orderOf.get(selected) ?? null) : null}
                  onPinClick={(id) => { const hit = cards.find((x) => x.shops.includes(id)); if (hit) setSelected(hit.key); }}
                  onPick={canEdit && moving ? (lat, lng) => setPinned({ lat, lng }) : canEdit && placing ? placeShop : undefined} />
                <MapBusy text={mapBusyText} />
              </div>
              <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground", F.small)}>
                {watchedCard && <span className="flex min-w-0 items-center gap-1.5 font-semibold text-navy"><span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[cards.indexOf(watchedCard) % PALETTE.length] }} aria-hidden /><span className="truncate">{watchedCard.name}</span></span>}
                {roadNote && <span className="font-medium text-navy">{roadNote}</span>}
                <span>{pins.length} of {total} shops on the map{pins.length < total ? ", the others are still counted in the cost" : ""}</span>
              </p>
            </div>

            <div ref={listRef} onScroll={measureMore} className="no-scrollbar relative min-h-0 min-w-0 @3xl:h-(--ws-h) @3xl:overflow-y-auto">
              <div ref={innerRef} className="space-y-2">
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-background/95 pb-1 backdrop-blur">
                  <h3 className="text-sm font-semibold text-navy">Routes <span className="font-normal text-muted-foreground">· {cards.length}</span></h3>
                  <div className="flex items-center gap-1">
                    {selected ? <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>Show all routes</Button> : <span className="hidden text-xs text-muted-foreground @5xl:inline">Click a route to see it on the map</span>}
                    <Button size="sm" variant="ghost" onClick={() => setShowHow(true)}><Info className="size-4" aria-hidden /> How it works</Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowHistory(true)}><History className="size-4" aria-hidden /> History</Button>
                  </div>
                </div>
                {cards.map((c, i) => (
                  <Card key={c.key} c={c} color={PALETTE[i % PALETTE.length]!} hot={hover === c.key} onHot={(on) => setHover(on ? c.key : null)} selected={selected === c.key} onSelect={() => setSelected(selected === c.key ? null : c.key)} canEdit={canEdit} vendors={vendors.data ?? []} busy={choose.isPending} onMap={onMapOf(c)}
                    shopNames={(orderOf.get(c.key) ?? c.shops).map((id) => byId.get(id)?.name ?? "").filter(Boolean)}
                    shopList={(orderOf.get(c.key) ?? c.shops).flatMap((id) => { const s = byId.get(id); return s ? [{ id, name: s.name, pinned: s.lat != null && s.lng != null }] : []; })}
                    focusId={focusShop} placingId={placing} onFocusShop={onShopClick}
                    onPreview={(channel, vendorId) => setPicks((p) => ({ ...p, [c.key]: channel === "IN_HOUSE" ? "IN_HOUSE" : vendorId! }))}
                    onChoose={(channel, vendorId) => choose.mutate({ areaKey: c.key, channel, ...(vendorId ? { vendorId } : {}) }, { onSuccess: () => toast("Saved in the planning history"), onError: (e) => toast(errorMessage(e), "error") })}
                    onEdit={() => setEditing({ key: c.key, name: c.name })}
                    onTrip={() => setTripFor(c.key)} onStay={(on) => { const next = { ...stays, ...(on ? { [c.key]: true } : {}) }; if (!on) delete next[c.key]; setStays(next); run(false, { stays: next }); }} stayBusy={suggest.isPending || setFarPrice.isPending}
                    onFar={(on, reason) => {
                      // Unsaved suggestion: price again with the switch. Saved plan: the change goes to the server with its reason and to the history.
                      if (!c.saved) { const next = { ...fars }; if (on) next[c.key] = true; else delete next[c.key]; setFars(next); run(false, { fars: next }); return; }
                      setFarPrice.mutate({ key: c.key, on, reason: reason ?? "" }, { onSuccess: () => toast(on ? "Travelling cost added. Saved in the planning history" : "Travelling cost removed. Saved in the planning history"), onError: (e) => toast(errorMessage(e), "error") });
                    }}
                    edits={(hist.data ?? []).filter((r) => (r.action === "PLAN_TRIP_EDIT" || r.action === "PLAN_FAR_PRICE" || r.action === "PLAN_CHOOSE" || r.action === "COST_SUGGEST_APPLY") && r.changes.some((x) => String(x.field).startsWith(`${c.name}: `)))} />
                ))}
                {/* No scrollbar is drawn, so a soft fade at the bottom shows there is more to scroll to. */}
                <div aria-hidden className={cn("pointer-events-none sticky bottom-0 -mt-8 h-8 bg-linear-to-t from-background to-transparent transition-opacity", more ? "opacity-100" : "opacity-0")} />
              </div>
            </div>
            </div>
          </section>
        </>
      )}

      {/* Two panels instead of two blocks under the map, so the routes and the map are the last thing on the page. */}
      <Modal open={showHow} onOpenChange={setShowHow} title="How it works" description="How the numbers on this page come about" className="max-w-4xl">
        {rates ? <HowItWorks bare r={rateInfo.data?.rates ?? null} companyRate={rates.vendorRatePerShop} /> : <p className="text-sm text-muted-foreground">Loading the rates…</p>}
      </Modal>
      <Modal open={showHistory} onOpenChange={setShowHistory} variant="drawer" title="Planning history" description="Who changed what (admin sees the same)">
        <PlanHistory projectId={projectId} />
      </Modal>

      {/* The plan summary and "Use this plan" live in the step footer bar (between Back and Next), so there is one bar, not two. Disabled until the suggestion differs from the saved plan. */}
      {cards.length > 0 && canEdit && actionSlot && createPortal(
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-5 gap-y-1" role="region" aria-label="Plan action">
          <p className="text-sm font-semibold text-navy" title={dirty ? "Press Use this plan to save it." : undefined}>{dirty ? "Suggested plan, not saved yet" : saved.length ? "Plan saved" : "Working out the plan…"}</p>
          <dl className="flex gap-5 text-sm">
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Shops</dt><dd className="font-semibold tabular-nums text-navy">{total}</dd></div>
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Cost</dt><dd className="font-semibold tabular-nums text-navy">{inr(chosen)}</dd></div>
            <div className="flex items-baseline gap-1.5"><dt className="text-xs text-muted-foreground">Per shop</dt><dd className="font-semibold tabular-nums text-navy">{inr(total ? chosen / total : 0)}</dd></div>
          </dl>
          <Button size="sm" disabled={!dirty} loading={suggest.isPending && !!suggest.variables?.apply} onClick={() => run(true)}><Save className="size-4" aria-hidden /> Use this plan</Button>
        </div>,
        actionSlot,
      )}

      {tripFor && (() => { const leg = cost.data?.plan.legs.find((l) => l.key === tripFor); return leg ? <EditTrip projectId={projectId} leg={leg} plan={savedSchedule} edits={(hist.data ?? []).filter((r) => r.action === "PLAN_TRIP_EDIT")} onClose={() => setTripFor(null)} /> : null; })()}
      {editing && <EditShops projectId={projectId} areaKey={editing.key} areaName={editing.name} onClose={() => setEditing(null)} />}
    </div>
  );
}
