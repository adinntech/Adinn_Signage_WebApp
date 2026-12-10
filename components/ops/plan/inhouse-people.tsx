"use client";

import { useMemo } from "react";
import { Home, Plus, Scissors, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useInhouseLogins } from "@/lib/api/allocation";
import { usePlanShops, useSplitPreview, type PlanLeg, type PlanShop } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { useInhouseWorkload } from "@/lib/api/planApproval";
import { inr } from "./leg-card";
import { StaffStats, StaffWorkloadButton } from "./staff-workload";

/** Per in-house area: the people chosen, and (when several) which shops each one takes. */
export type PeoplePick = Record<string, { userId: string; siteIds: string[] }[]>;

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();
export const legShops = (leg: PlanLeg, shops: PlanShop[]) => shops.filter((s) => (leg.clustered ? s.planArea === leg.key : norm(s.district) === norm(leg.district ?? leg.name)));

/** What the server needs (null = something is missing) and the first problem to show. */
export function toInhouse(legs: PlanLeg[], pick: PeoplePick, shops: PlanShop[] | undefined) {
  const out: { legKey: string; userId: string; siteIds?: string[] }[] = [];
  for (const leg of legs.filter((l) => l.channel === "IN_HOUSE")) {
    const rows = pick[leg.key] ?? [];
    if (!rows.length || rows.some((r) => !r.userId)) return { body: null, problem: `Choose the in-house person for ${leg.name}` };
    if (new Set(rows.map((r) => r.userId)).size !== rows.length) return { body: null, problem: `The same person is chosen twice for ${leg.name}` };
    if (rows.length === 1) { out.push({ legKey: leg.key, userId: rows[0]!.userId }); continue; }
    const all = shops ? legShops(leg, shops).map((s) => s.id) : [];
    const given = rows.flatMap((r) => r.siteIds);
    if (rows.some((r) => !r.siteIds.length)) return { body: null, problem: `Give each person at least one shop in ${leg.name}` };
    if (given.length !== all.length) return { body: null, problem: `${all.length - given.length} shop(s) of ${leg.name} are not given to anyone` };
    rows.forEach((r) => out.push({ legKey: leg.key, userId: r.userId, siteIds: r.siteIds }));
  }
  return { body: out, problem: null };
}

/**
 * Split area: each person's own trip worked out by the server with the recce engine's rules (their own road km, days,
 * nights, travel, food and stay), not a share of the whole area. Shown once every person has shops.
 */
function SplitCosts({ projectId, leg, rows, nameOf }: { projectId: string; leg: PlanLeg; rows: { userId: string; siteIds: string[] }[]; nameOf: (id: string) => string }) {
  const q = useSplitPreview(projectId, leg.key, rows);
  if (rows.some((r) => !r.siteIds.length)) return <p className="text-xs text-muted-foreground">Give each person their shops to see their own days, travel, food and stay.</p>;
  if (q.isError) return <p className="text-xs text-loss">Could not work out each person&apos;s cost. It is worked out again when you send.</p>;
  if (!q.data) return <p className="text-xs text-muted-foreground">Working out each person&apos;s trip…</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[720px] text-xs">
        <thead className="bg-[#eef4ff] text-left text-navy"><tr><th className="px-3 py-1.5">Person</th><th className="px-3 py-1.5 text-right">Shops</th><th className="px-3 py-1.5">Trip</th><th className="px-3 py-1.5 text-right">Days / nights</th><th className="px-3 py-1.5 text-right">Km</th><th className="px-3 py-1.5 text-right">Travel</th><th className="px-3 py-1.5 text-right">Food</th><th className="px-3 py-1.5 text-right">Stay</th><th className="px-3 py-1.5 text-right">Total</th></tr></thead>
        <tbody className="divide-y divide-border">
          {q.data.parts.map((p, i) => (
            <tr key={i}>
              <td className="px-3 py-1.5 font-semibold text-navy">{rows[i]?.userId ? nameOf(rows[i]!.userId) : `Person ${i + 1}`}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{p.shops}</td>
              <td className="px-3 py-1.5 text-muted-foreground">{formatDateTime(p.tripStart)} → {formatDateTime(p.tripEnd)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{p.days} / {p.nights}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{p.routeKm}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{inr(p.travel)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{inr(p.food)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{inr(p.stay)}</td>
              <td className="px-3 py-1.5 text-right font-bold tabular-nums">{inr(p.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-border bg-muted/40 font-bold"><tr><td className="px-3 py-1.5" colSpan={8}>Area total ({q.data.parts.length} people{q.isFetching ? ", updating…" : ""})</td><td className="px-3 py-1.5 text-right tabular-nums">{inr(q.data.total)}</td></tr></tfoot>
      </table>
      <p className="px-3 py-1.5 text-[11px] text-muted-foreground">Each person: road km from the start point through their own shops and back; days from that km and their shop count; the trip starts with the recce window. Whole area as one trip: {leg.calc.inHouse.days} / {leg.calc.inHouse.nights}, {inr(leg.calc.inHouse.total)}.</p>
    </div>
  );
}

/**
 * Step before "Send for Approval": who does each in-house area. One person takes the whole area; "Split" adds people and each
 * shop is given to one of them. The amount shown is a preview (the area's in-house cost shared by shop count); the server works
 * out the real one.
 */
export function InhousePeople({ projectId, legs, value, onChange, disabled }: { projectId: string; legs: PlanLeg[]; value: PeoplePick; onChange: (v: PeoplePick) => void; disabled?: boolean }) {
  const inhouse = legs.filter((l) => l.channel === "IN_HOUSE");
  const people = useInhouseLogins(projectId, inhouse.length > 0);
  const shopsQ = usePlanShops(projectId, inhouse.length > 0);
  const nameOf = useMemo(() => new Map((people.data ?? []).map((u) => [u.id, u.name])), [people.data]);
  // Each person's work in hand (projects, open shops, completed on the phone): choose by history, not by guess.
  const work = useInhouseWorkload(projectId, inhouse.length > 0);
  const loadOf = useMemo(() => new Map((work.data ?? []).map((s) => [s.id, s])), [work.data]);
  if (!inhouse.length) return null;

  const set = (legKey: string, rows: { userId: string; siteIds: string[] }[]) => onChange({ ...value, [legKey]: rows });

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-soft">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <UserRound className="size-4 text-finance" aria-hidden />
        <div className="min-w-0 flex-1"><h3 className="text-sm font-bold text-navy">In-house people</h3><p className="text-xs text-muted-foreground">Choose who does each in-house area. Each person shows their work in hand; the Operation Head approves each person separately.</p></div>
        <StaffWorkloadButton projectId={projectId} highlight={Object.values(value).flat().map((r) => r.userId).filter(Boolean)} />
      </div>
      {people.isSuccess && people.data.length === 0 && (
        <p role="alert" className="border-b border-border bg-[#fef2f2] px-4 py-2.5 text-sm text-loss">No active in-house recce login found, so there is no one to choose. Create a Recce (mobile) login first, then come back.</p>
      )}
      <div className="divide-y divide-border">
        {inhouse.map((leg) => {
          const rows = value[leg.key]?.length ? value[leg.key]! : [{ userId: "", siteIds: [] }];
          const shops = shopsQ.data ? legShops(leg, shopsQ.data) : [];
          const total = shops.length || leg.shops;
          const split = rows.length > 1;
          const ownerOf = (id: string) => rows.findIndex((r) => r.siteIds.includes(id));
          const give = (id: string, idx: number) => set(leg.key, rows.map((r, i) => ({ ...r, siteIds: i === idx ? [...r.siteIds.filter((x) => x !== id), id] : r.siteIds.filter((x) => x !== id) })));
          return (
            <div key={leg.key} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Home className="size-4 text-finance" aria-hidden />
                <p className="font-semibold text-navy">{leg.name}</p>
                <span className="text-xs text-muted-foreground">{total} shops · {leg.calc.inHouse.days} days / {leg.calc.inHouse.nights} nights · {inr(leg.calc.inHouse.total)}</span>
                {!disabled && (
                  <Button size="sm" variant="outline" className="ml-auto" onClick={() => set(leg.key, [...rows, { userId: "", siteIds: [] }])}>
                    {split ? <Plus className="size-3.5" aria-hidden /> : <Scissors className="size-3.5" aria-hidden />} {split ? "Add person" : "Split between people"}
                  </Button>
                )}
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {rows.map((r, idx) => {
                  const n = split ? r.siteIds.length : total;
                  const amount = total ? (leg.calc.inHouse.total * n) / total : 0;
                  return (
                    <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-[#F8FAFC] p-2.5">
                      <label className="sr-only" htmlFor={`ih-${leg.key}-${idx}`}>Person {idx + 1} for {leg.name}</label>
                      <Select id={`ih-${leg.key}-${idx}`} className="min-w-0 flex-1" disabled={disabled || people.isPending} value={r.userId} onChange={(e) => set(leg.key, rows.map((x, i) => (i === idx ? { ...x, userId: e.target.value } : x)))}>
                        <option value="">{people.isPending ? "Loading…" : "Choose a person"}</option>
                        {(people.data ?? []).map((u) => { const l = loadOf.get(u.id); return <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` · ${u.employeeId}` : ""}{l ? ` · ${l.openShops} pending · ${l.completed} done · bal ₹${Math.round(l.suspense?.balance ?? 0)}${l.workedHere.length ? " · worked here" : ""}` : ""}</option>; })}
                      </Select>
                      <span className="text-xs text-muted-foreground">{n} shop{n === 1 ? "" : "s"}</span>
                      {!split && <span className="text-sm font-bold tabular-nums text-navy">{inr(Math.round(amount * 100) / 100)}</span>}
                      {split && !disabled && (
                        <button type="button" aria-label={`Remove person ${idx + 1}`} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-loss" onClick={() => { const left = rows.filter((_, i) => i !== idx); set(leg.key, left.length === 1 ? [{ ...left[0]!, siteIds: [] }] : left); }}>
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      )}
                      {r.userId && loadOf.get(r.userId) && <StaffStats s={loadOf.get(r.userId)!} className="w-full border-t border-border pt-1.5" />}
                    </div>
                  );
                })}
              </div>
              {split && <SplitCosts projectId={projectId} leg={leg} rows={rows} nameOf={(id) => nameOf.get(id) ?? "Person"} />}
              {split && (
                <div className="max-h-72 overflow-auto rounded-lg border border-border">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead className="sticky top-0 bg-[#eef4ff] text-left text-xs text-navy"><tr><th className="px-3 py-2">Shop</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Done by</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {shopsQ.isPending ? <tr><td colSpan={3} className="px-3 py-3 text-muted-foreground">Loading shops…</td></tr> : shops.map((s) => {
                        const owner = ownerOf(s.id);
                        return (
                          <tr key={s.id} className={owner < 0 ? "bg-[#fff7ed]" : undefined}>
                            <td className="px-3 py-1.5 font-medium">{s.name}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{s.location || s.district || "-"}</td>
                            <td className="px-3 py-1.5">
                              <Select aria-label={`Who does ${s.name}`} disabled={disabled} value={owner < 0 ? "" : String(owner)} onChange={(e) => e.target.value !== "" && give(s.id, Number(e.target.value))}>
                                <option value="">Not given</option>
                                {rows.map((r, i) => <option key={i} value={i}>{nameOf.get(r.userId) ?? `Person ${i + 1}`}</option>)}
                              </Select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
