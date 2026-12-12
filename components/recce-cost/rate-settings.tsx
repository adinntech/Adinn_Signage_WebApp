"use client";

import { useState } from "react";
import { History as HistoryIcon, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { label, previewRates, useRateHistory, useRates, useSaveRates, type RateImpact, type RatePolicy, type Rates } from "@/lib/api/recce-cost";
import { cn } from "@/lib/utils";
import { BusFareTab } from "./bus-fare-tab";

/**
 * Admin rate settings: ONE draft of the whole configuration, saved as a new immutable version (effective date and time,
 * mandatory reason, impact preview first). Claims already submitted keep the rates they were submitted with.
 */
type Draft = Record<string, string | boolean | string[]>;
const D = (v: string) => v.replace(/[^\d.]/g, "").slice(0, 9);
const INT = (v: string) => v.replace(/\D/g, "").slice(0, 4);
const MEALS = ["breakfast", "lunch", "dinner"] as const;
const MODES: [string, string][] = [["OWN_VEHICLE", "Own vehicle"], ["BUS", "Bus"], ["TRAIN", "Train"], ["AUTO", "Auto"], ["CAB", "Cab"], ["RAPIDO", "Rapido"], ["METRO", "Metro"], ["BIKE", "Bike"], ["OTHER", "Other"]];
const FIELD_LABEL: Record<string, string> = {
  workStart: "Recce day starts", workEnd: "Recce day ends", minutesPerShop: "Minutes per shop", avgSpeedKmph: "Average speed (km/h)", localBusPerDay: "Local travel by bus (per day)", busHomeLocalPerTrip: "Bus stand / start location to office (per trip)",
  bikeMaxKm: "Bike allowed up to (km)", bikeKmBasis: "Bike limit counted", foodMode: "Food is worked out", foodFlatPerDay: "Flat food per day", receiptRequiredModes: "Always needs a bill",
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
    workStart: r.workStart, workEnd: r.workEnd, minutesPerShop: String(r.minutesPerShop), avgSpeedKmph: String(r.avgSpeedKmph), localBusPerDay: String(r.localBusPerDay), busHomeLocalPerTrip: String(r.busHomeLocalPerTrip),
    bikeMaxKm: String(r.bikeMaxKm), bikeKmBasis: r.bikeKmBasis, foodMode: r.foodMode, foodFlatPerDay: String(r.foodFlatPerDay), receiptRequiredModes: [...p.receiptRequiredModes].sort(),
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
    workStart: d.workStart, workEnd: d.workEnd, minutesPerShop: n("minutesPerShop"), avgSpeedKmph: n("avgSpeedKmph"), localBusPerDay: n("localBusPerDay"), busHomeLocalPerTrip: n("busHomeLocalPerTrip"),
    bikeMaxKm: n("bikeMaxKm"), bikeKmBasis: d.bikeKmBasis, foodMode: d.foodMode, foodFlatPerDay: n("foodFlatPerDay"), receiptRequiredModes: d.receiptRequiredModes,
    kmRate: n("kmRate"), maxTripKm: n("maxTripKm"), longDistanceWarnKm: n("longDistanceWarnKm"), transportModes: d.transportModes,
    localAllowance: { amount: n("localAllowance.amount"), unit: d["localAllowance.unit"] },
    breakfast: meal("breakfast"), lunch: meal("lunch"), dinner: meal("dinner"), dailyFoodMax: n("dailyFoodMax"), mealMinOverlapMinutes: n("mealMinOverlapMinutes"),
    stayDistanceKm: n("stayDistanceKm"), stayDurationHours: n("stayDurationHours"), stayPerNight: n("stayPerNight"), stayMaxAmount: n("stayMaxAmount"), stayOrigin: d.stayOrigin, stayRule: d.stayRule,
    stayManualOverride: { allowed: d["stayManualOverride.allowed"], reasonRequired: d["stayManualOverride.reasonRequired"] },
    receiptRequiredAbove: n("receiptRequiredAbove"), adminApprovalAbove: n("adminApprovalAbove"),
    additional: { tollAllowed: d["additional.tollAllowed"], parkingAllowed: d["additional.parkingAllowed"], otherAllowed: d["additional.otherAllowed"], exceptionReasonRequired: d["additional.exceptionReasonRequired"] },
  };
}

const TABS = [{ key: "transport", label: "Transport" }, { key: "food", label: "Food" }, { key: "stay", label: "Accommodation" }, { key: "bus", label: "Bus Fare (City to City)" }, { key: "other", label: "Other Expenses" }, { key: "history", label: "Version History" }];

function Panel({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-3 shadow-soft">
      <p className="font-semibold text-navy">{title}</p>
      {hint && <p className="mb-2 text-xs text-muted-foreground">{hint}</p>}
      <div className={cn("grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4", !hint && "mt-2")}>{children}</div>
    </section>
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

  if (cur.isPending) return <RowsSkeleton rows={6} />;
  if (cur.isError) return <ErrorState error={cur.error} onRetry={() => cur.refetch()} title="Could not load the rates" />;
  const base = toDraft(cur.data.rates, cur.data.policy);
  const d = draft ?? base;
  const set = (k: string, v: string | boolean | string[]) => setDraft({ ...d, [k]: v });
  const changed = Object.keys(base).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(d[k]));
  const err = (e: unknown) => { const fe = fieldErrorsOf(e); setErrors(fe); toast(Object.values(fe)[0] ?? errorMessage(e), "error"); };
  const ready = changed.length > 0 && reason.trim().length >= 5 && !!eff;

  const num = (k: string, l: string, hint: string, int = false) => (
    <Field label={l} htmlFor={`rt-${k}`} hint={hint} error={errors[k]}>
      <Input id={`rt-${k}`} inputMode="decimal" value={String(d[k])} onChange={(e) => set(k, int ? INT(e.target.value) : D(e.target.value))} />
    </Field>
  );
  const toggle = (k: string, l: string, hint?: string) => (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
      <div><p className="text-sm font-medium">{l}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
      <Switch checked={d[k] === true} onChange={(on) => set(k, on)} label={l} />
    </div>
  );

  async function preview() {
    setBusy(true);
    try { setErrors({}); setImpact(await previewRates(toBody(d, eff, reason))); } catch (e) { err(e); } finally { setBusy(false); }
  }
  function confirm() {
    save.mutate(toBody(d, eff, reason), {
      onSuccess: () => { toast("New rate version saved"); setImpact(null); setDraft(null); setReason(""); setEff(nowIst()); setErrors({}); },
      onError: (e) => { setImpact(null); err(e); },
    });
  }

  const modes = d.transportModes as string[];
  const history = hist.data ?? [];

  const curIdx = history.findIndex((h) => h.state === "CURRENT");
  const vNo = curIdx >= 0 ? history.length - curIdx : 0;
  const recent = history.slice(0, 3);

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
    <div className="min-w-0 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2 text-sm text-navy">
        <Info className="size-4 shrink-0" aria-hidden />
        <span><b>{vNo ? `Version v${vNo} (current)` : "Company defaults"} · in force now:</b> ₹{cur.data.rates.kmRate}/km · food up to ₹{cur.data.rates.dailyFoodMax}/day · stay ₹{cur.data.rates.stayPerNight}/night. A new version never changes claims that are already submitted or plans that are approved.</span>
      </div>
      <Tabs label="Rate settings sections" value={tab} onChange={setTab} tabs={TABS} />

      {tab === "transport" && (
        <div className="space-y-2.5">
          <Panel title="Own vehicle" hint="Used for private-vehicle claims (odometer distance × rate).">
            {num("kmRate", "Rate per km", "₹ / km")}
            {num("maxTripKm", "Flag trips above", "km in one trip")}
            {num("longDistanceWarnKm", "Long-distance warning", "km: shown as a warning")}
          </Panel>
          <Panel title="Recce day and shops" hint="The engine fits shops into this working day. A far area loses the drive time, so fewer shops fit and a night away may be needed.">
            <Field label="Recce day starts" htmlFor="rt-ws" error={errors.workStart}><Input id="rt-ws" type="time" value={String(d.workStart)} onChange={(e) => set("workStart", e.target.value)} /></Field>
            <Field label="Recce day ends" htmlFor="rt-we" error={errors.workEnd}><Input id="rt-we" type="time" value={String(d.workEnd)} onChange={(e) => set("workEnd", e.target.value)} /></Field>
            {num("minutesPerShop", "Minutes for one shop", `a full day holds ${Math.max(0, Math.floor(((Number(String(d.workEnd).slice(0, 2)) * 60 + Number(String(d.workEnd).slice(3))) - (Number(String(d.workStart).slice(0, 2)) * 60 + Number(String(d.workStart).slice(3)))) / Math.max(15, Number(d.minutesPerShop) || 90)))} shops`, true)}
            {num("avgSpeedKmph", "Average speed", "km/h, to turn distance into drive time", true)}
          </Panel>
          <Panel title="By bus: local travel" hint="When the first shop is beyond the bike limit the team goes by bus. Local bus / auto / bike taxi at the shops is added as an approximate amount instead of fuel.">
            {num("localBusPerDay", "Local travel at the shop area", "₹ per field day")}
            {num("busHomeLocalPerTrip", "Bus stand / start location to office, both ends", "₹ once per trip")}
          </Panel>
          <Panel title="Bike limit" hint="A bike claim above this distance cannot be submitted; the person must use Bus / Train legs. A car is not limited here.">
            {num("bikeMaxKm", "Bike allowed up to", "km")}
            <Field label="Limit is counted" htmlFor="rt-bkb" hint={d.bikeKmBasis === "ONE_WAY" ? `One way, so up to ${Number(d.bikeMaxKm || 0) * 2} km in a round trip` : "The whole distance of the claim"}>
              <Select id="rt-bkb" value={String(d.bikeKmBasis)} onChange={(e) => set("bikeKmBasis", e.target.value)}><option value="ONE_WAY">One way (home to area)</option><option value="DAY_TOTAL">Whole claim distance</option></Select>
            </Field>
          </Panel>
          <Panel title="Transport modes" hint="Modes an employee may choose in a trip.">
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
              {MODES.map(([k, l]) => {
                const on = modes.includes(k);
                return <button key={k} type="button" aria-pressed={on} onClick={() => set("transportModes", (on ? modes.filter((m) => m !== k) : [...modes, k]).sort())} className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-navy bg-navy text-white" : "border-border bg-surface text-muted-foreground hover:bg-muted")}>{l}</button>;
              })}
            </div>
            {errors.transportModes && <p className="text-xs text-danger sm:col-span-2">{errors.transportModes}</p>}
          </Panel>
          <Panel title="Local travel allowance" hint="Default allowance for travel inside a city.">
            {num("localAllowance.amount", "Amount", "₹")}
            <Field label="Counted" htmlFor="rt-lau" hint={`Charged ${UNIT_LABEL[String(d["localAllowance.unit"])]}`}>
              <Select id="rt-lau" value={String(d["localAllowance.unit"])} onChange={(e) => set("localAllowance.unit", e.target.value)}>
                <option value="PER_DAY">Per day</option><option value="PER_TRIP">Per trip</option><option value="PER_PERSON">Per person</option>
              </Select>
            </Field>
          </Panel>
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">City-to-city bus fares are kept in the <button type="button" className="font-medium text-royal underline" onClick={() => setTab("bus")}>Bus Fare</button> tab.</p>
        </div>
      )}

      {tab === "food" && (
        <div className="space-y-2.5">
          <Panel title="How food is worked out" hint="Meal windows count each meal the trip overlaps. Flat gives one fixed amount for every calendar day of the trip (for example the ₹300 per recce day on the paper claim).">
            <Field label="Food is worked out" htmlFor="rt-fm" className="sm:col-span-2">
              <Select id="rt-fm" value={String(d.foodMode)} onChange={(e) => set("foodMode", e.target.value)}><option value="MEAL_WINDOWS">By meal windows</option><option value="DAILY_FLAT">One flat amount per day</option></Select>
            </Field>
            {d.foodMode === "DAILY_FLAT" && num("foodFlatPerDay", "Flat food per day", "₹ (not above the daily maximum)")}
          </Panel>
          <Panel title="Meal windows and allowances" hint="A meal is suggested when the trip overlaps its window for at least the minimum time, counted for every calendar date of the trip.">
            {MEALS.map((m) => (
              <div key={m} className="grid grid-cols-3 gap-2 rounded-lg bg-muted/60 p-2 sm:col-span-2 lg:col-span-4 lg:grid-cols-[110px_1fr_1fr_1fr]">
                <p className="col-span-3 self-center text-sm font-semibold capitalize text-navy lg:col-span-1">{m}</p>
                <Field label="Starts" htmlFor={`rt-${m}f`} error={errors[`${m}.from`]}><Input id={`rt-${m}f`} type="time" value={String(d[`${m}.from`])} onChange={(e) => set(`${m}.from`, e.target.value)} /></Field>
                <Field label="Ends" htmlFor={`rt-${m}t`} error={errors[`${m}.to`]}><Input id={`rt-${m}t`} type="time" value={String(d[`${m}.to`])} onChange={(e) => set(`${m}.to`, e.target.value)} /></Field>
                {num(`${m}.amount`, "Allowance", "₹ per meal")}
              </div>
            ))}
          </Panel>
          <Panel title="Limits">
            {num("mealMinOverlapMinutes", "Minimum eligible overlap", "minutes inside a window", true)}
            {num("dailyFoodMax", "Daily maximum", "₹ per calendar day")}
          </Panel>
        </div>
      )}

      {tab === "stay" && (
        <div className="space-y-2.5">
          <Panel title="Eligibility" hint="Stay is allowed when the trip meets the rule below.">
            <Field label="Eligibility rule" htmlFor="rt-rule" className="sm:col-span-2" error={errors.stayRule}>
              <Select id="rt-rule" value={String(d.stayRule)} onChange={(e) => set("stayRule", e.target.value)}>{Object.entries(RULE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            </Field>
            <Field label="Distance counted from" htmlFor="rt-or" className="sm:col-span-2"><Select id="rt-or" value={String(d.stayOrigin)} onChange={(e) => set("stayOrigin", e.target.value)}><option value="OFFICE">Company office</option><option value="CURRENT_LOCATION">Authorised current location</option></Select></Field>
            {num("stayDistanceKm", "Distance from", "km")}
            {num("stayDurationHours", "Travel time from", "hours")}
          </Panel>
          <Panel title="Amounts">
            {num("stayPerNight", "Allowance per night", "₹ / night")}
            {num("stayMaxAmount", "Maximum permitted stay amount", "₹ per trip")}
          </Panel>
          <section className="space-y-2 rounded-xl border border-border bg-surface p-3 shadow-soft">
            <p className="font-semibold text-navy">Nights: suggested and manual override</p>
            <p className="text-xs text-muted-foreground">Nights are suggested from the trip dates. An authorised person can change them.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {toggle("stayManualOverride.allowed", "Allow manual change of nights", "Off: only the suggested nights can be used")}
              {toggle("stayManualOverride.reasonRequired", "Reason required for a change", "The person must say why the nights differ")}
            </div>
          </section>
        </div>
      )}

      {tab === "bus" && <BusFareTab />}

      {tab === "other" && (
        <div className="space-y-2.5">
          <section className="space-y-2 rounded-xl border border-border bg-surface p-3 shadow-soft">
            <p className="font-semibold text-navy">Approved additional expenses</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {toggle("additional.tollAllowed", "Toll")}
              {toggle("additional.parkingAllowed", "Parking")}
              {toggle("additional.otherAllowed", "Other approved charges")}
            </div>
            {toggle("additional.exceptionReasonRequired", "Reason required for policy exceptions", "Needed when an amount goes beyond a limit set here")}
          </section>
          <Panel title="Bills and approval" hint="One bill-free amount, and the claim total that needs one more approval.">
            {num("receiptRequiredAbove", "Bill required above", "₹ for any single expense")}
            {num("adminApprovalAbove", "Additional approval above", "₹ claim total")}
          </Panel>
          <Panel title="Bill always needed for" hint="Tick the travel modes whose bill is mandatory even for a small amount (bus ticket, auto receipt). Others need a bill only above the amount set here.">
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
              {MODES.filter(([k]) => k !== "OWN_VEHICLE").map(([k, l]) => {
                const on = (d.receiptRequiredModes as string[]).includes(k);
                return <button key={k} type="button" aria-pressed={on} onClick={() => set("receiptRequiredModes", (on ? (d.receiptRequiredModes as string[]).filter((m) => m !== k) : [...(d.receiptRequiredModes as string[]), k]).sort())} className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-navy bg-navy text-white" : "border-border bg-surface text-muted-foreground hover:bg-muted")}>{l}</button>;
              })}
            </div>
          </Panel>
        </div>
      )}

      {tab === "history" && (
        <section className="rounded-xl border border-border bg-surface p-3 shadow-soft">
          <p className="mb-2 flex items-center gap-2 font-semibold text-navy"><HistoryIcon className="size-4" /> Rate versions</p>
          {hist.isPending ? <RowsSkeleton rows={3} /> : history.length === 0 ? <p className="text-sm text-muted-foreground">Company defaults are in use. Save once to start the history.</p> : (
            <ol className="max-h-[65vh] space-y-2 overflow-auto">
              {history.map((h) => (
                <li key={h._id} className="rounded-lg border border-border px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b className="text-navy">Effective {when(h.effectiveFrom)}</b>
                    <Badge tone={h.state === "CURRENT" ? "success" : h.state === "SCHEDULED" ? "warning" : "neutral"}>{h.state === "CURRENT" ? "Current" : h.state === "SCHEDULED" ? "Scheduled" : "Historical"}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">Created {when(h.createdAt)} by {h.createdBy?.name ?? "system"}</p>
                  {(h.reason ?? h.note) && <p className="mt-0.5 text-xs italic">Reason: “{h.reason ?? h.note}”</p>}
                  {h.changes && h.changes.length > 0 ? (
                    <table className="mt-1.5 w-full text-xs"><thead className="text-left text-muted-foreground"><tr><th className="py-0.5">Field</th><th>Previous</th><th>New</th></tr></thead>
                      <tbody>{h.changes.map((c) => <tr key={c.field} className="border-t border-border"><td className="py-0.5">{FIELD_LABEL[c.field] ?? label(c.field.replace(/\./g, " "))}</td><td>{show(c.oldValue)}</td><td className="font-medium">{show(c.newValue)}</td></tr>)}</tbody></table>
                  ) : <p className="mt-1 text-xs text-muted-foreground">Saved before change tracking: no field-level record.</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {tab !== "bus" && tab !== "history" && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3 shadow-soft">
          <Field label="Effective from (India time)" htmlFor="rt-eff" className="w-56" error={errors.effectiveFrom}><Input id="rt-eff" type="datetime-local" value={eff} onChange={(e) => setEff(e.target.value)} /></Field>
          <Field label="Reason for change *" htmlFor="rt-reason" className="min-w-52 flex-1" error={errors.reason}><Input id="rt-reason" maxLength={300} placeholder="e.g. Fuel price revision" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button variant="outline" disabled={!draft} onClick={() => { setDraft(null); setErrors({}); }}>Reset</Button>
          <Button onClick={preview} disabled={!ready || busy || save.isPending}>{busy ? "Checking…" : "Save New Version"}</Button>
          <p className="w-full text-xs text-muted-foreground">{changed.length ? `Changing: ${changed.map((k) => FIELD_LABEL[k] ?? k).join(" · ")}` : "Change a value to enable saving. You will see the impact before it is saved."}</p>
        </div>
      )}

      {impact && (
        <Modal open onOpenChange={(o) => !o && setImpact(null)} persistent title="Preview impact" description={`Effective ${when(impact.effectiveFrom)} · nothing is saved yet`}
          footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setImpact(null)}>Back</Button><Button onClick={confirm} disabled={save.isPending}>{save.isPending ? "Saving…" : "Confirm and save"}</Button></div>}>
          <div className="space-y-3 text-sm">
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
    <aside className="h-fit rounded-xl border border-border bg-surface p-3 shadow-soft xl:sticky xl:top-3" aria-label="Recent changes">
      <p className="mb-2 flex items-center justify-between font-semibold text-navy"><span className="flex items-center gap-2"><HistoryIcon className="size-4" /> Recent changes</span><button type="button" className="text-xs font-medium text-royal" onClick={() => setTab("history")}>View all</button></p>
      {recent.length === 0 ? <p className="text-xs text-muted-foreground">No version saved yet. Company defaults are in use.</p> : (
        <ol className="space-y-2">{recent.map((h, i) => (
          <li key={h._id} className="rounded-lg bg-muted/60 px-2.5 py-2 text-xs">
            <div className="flex items-center justify-between"><b>v{history.length - i}</b><Badge tone={h.state === "CURRENT" ? "success" : h.state === "SCHEDULED" ? "warning" : "neutral"}>{h.state === "CURRENT" ? "Current" : h.state === "SCHEDULED" ? "Scheduled" : "Past"}</Badge></div>
            <p className="mt-0.5">{(h.changes ?? []).slice(0, 2).map((c) => `${FIELD_LABEL[c.field] ?? c.field}: ${show(c.oldValue)} → ${show(c.newValue)}`).join(" · ") || "First saved version"}</p>
            <p className="mt-0.5 text-muted-foreground">{h.createdBy?.name ?? "system"} · {when(h.createdAt)}</p>
          </li>))}</ol>
      )}
    </aside>
    </div>
  );
}
