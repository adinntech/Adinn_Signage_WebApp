"use client";

import { useMemo, useState } from "react";
import { RefreshCw, Search, UserCheck, UserRound, UserX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useInhouseLogins } from "@/lib/api/allocation";
import { usePlanShops, useSplitPreview, type PlanLeg, type PlanShop } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { useInhouseWorkload } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import { SectionHead } from "./section-head";
import { StaffWorkloadButton } from "./staff-workload";
import { VendorWorkloadButton } from "./vendor-workload";

/** Per in-house area: the people chosen, and (when several) which shops each one takes. */
/** `fromKey` (2026-12-15): a rejected share added to a person already in the area (that person appears twice). */
export type PeoplePick = Record<string, { userId: string; siteIds: string[]; fromKey?: string }[]>;

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();
export const legShops = (leg: PlanLeg, shops: PlanShop[]) => shops.filter((s) => (leg.clustered ? s.planArea === leg.key : norm(s.district) === norm(leg.district ?? leg.name)));

/** What the server needs (null = something is missing) and the first problem to show. */
export function toInhouse(legs: PlanLeg[], pick: PeoplePick, shops: PlanShop[] | undefined) {
  const out: { legKey: string; userId: string; siteIds?: string[]; fromKey?: string }[] = [];
  for (const leg of legs.filter((l) => l.channel === "IN_HOUSE")) {
    const rows = pick[leg.key] ?? [];
    if (!rows.length || rows.some((r) => !r.userId)) return { body: null, problem: `Choose the in-house person for ${leg.name}` };
    const own = rows.filter((r) => !r.fromKey);
    if (new Set(own.map((r) => r.userId)).size !== own.length) return { body: null, problem: `The same person is chosen twice for ${leg.name}` };
    const all = shops ? legShops(leg, shops).map((s) => s.id) : [];
    // One person with only some of the shops: the rest are not given to anyone yet.
    if (rows.length === 1 && rows[0]!.siteIds.length && shops && rows[0]!.siteIds.length !== all.length) return { body: null, problem: `${all.length - rows[0]!.siteIds.length} shop(s) of ${leg.name} are not given to anyone` };
    if (rows.length === 1) { out.push({ legKey: leg.key, userId: rows[0]!.userId }); continue; }
    const given = rows.flatMap((r) => r.siteIds);
    if (rows.some((r) => !r.siteIds.length)) return { body: null, problem: `Give each person at least one shop in ${leg.name}` };
    if (given.length !== all.length) return { body: null, problem: `${all.length - given.length} shop(s) of ${leg.name} are not given to anyone` };
    rows.forEach((r) => out.push({ legKey: leg.key, userId: r.userId, siteIds: r.siteIds, ...(r.fromKey ? { fromKey: r.fromKey } : {}) }));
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
        <thead className="bg-[#eef4ff] text-left text-navy"><tr><th className="w-12 px-3 py-1.5 text-right">S.No</th><th className="px-3 py-1.5">Person</th><th className="px-3 py-1.5 text-right">Shops</th><th className="px-3 py-1.5">Trip</th><th className="px-3 py-1.5 text-right">Days / nights</th><th className="px-3 py-1.5 text-right">Km</th><th className="px-3 py-1.5 text-right">Travel</th><th className="px-3 py-1.5 text-right">Food</th><th className="px-3 py-1.5 text-right">Stay</th><th className="px-3 py-1.5 text-right">Total</th></tr></thead>
        <tbody className="divide-y divide-border">
          {q.data.parts.map((p, i) => (
            <tr key={i}>
              <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{i + 1}</td>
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
        <tfoot className="border-t border-border bg-muted/40 font-bold"><tr><td className="px-3 py-1.5" colSpan={2}>Area total ({q.data.parts.length} people{q.isFetching ? ", updating…" : ""})</td><td className="px-3 py-1.5 text-right tabular-nums">{q.data.parts.reduce((n, p) => n + (p.shops ?? 0), 0)} shops</td><td className="px-3 py-1.5" colSpan={6} /><td className="px-3 py-1.5 text-right tabular-nums">{inr(q.data.total)}</td></tr></tfoot>
      </table>
      <p className="px-3 py-1.5 text-[11px] text-muted-foreground">Each person: road km from the start point through their own shops and back; days from that km and their shop count; the trip starts with the recce window. Whole area as one trip: {leg.calc.inHouse.days} / {leg.calc.inHouse.nights}, {inr(leg.calc.inHouse.total)}.</p>
    </div>
  );
}

/** Shop id → person id, from the pick. One person with no shop list = the whole area. */
function ownersOf(legs: PlanLeg[], pick: PeoplePick, shops: PlanShop[]) {
  const m = new Map<string, string>();
  for (const leg of legs) {
    const rows = (pick[leg.key] ?? []).filter((r) => r.userId);
    if (rows.length === 1 && !rows[0]!.siteIds.length) { for (const s of legShops(leg, shops)) m.set(s.id, rows[0]!.userId); continue; }
    for (const r of rows) for (const id of r.siteIds) m.set(id, r.userId);
  }
  return m;
}

/** Back to the pick: one person owning every shop of an area = whole area (as before); otherwise each person's own shops. */
function toPick(legs: PlanLeg[], owners: Map<string, string>, shops: PlanShop[]): PeoplePick {
  const out: PeoplePick = {};
  for (const leg of legs) {
    const list = legShops(leg, shops);
    const by = new Map<string, string[]>();
    for (const s of list) { const u = owners.get(s.id); if (u) by.set(u, [...(by.get(u) ?? []), s.id]); }
    const rows = [...by].map(([userId, siteIds]) => ({ userId, siteIds }));
    out[leg.key] = rows.length === 1 && rows[0]!.siteIds.length === list.length ? [{ userId: rows[0]!.userId, siteIds: [] }] : rows;
  }
  return out;
}

/**
 * Step before "Send for Approval": who does each in-house shop. Tick shops, choose a person, "Assign shops". Re-assigning moves
 * the shop, so a shop never has two people. Each person's own trip cost is worked out by the server (split areas below).
 */
export function InhousePeople({ projectId, legs, value, onChange, disabled }: { projectId: string; legs: PlanLeg[]; value: PeoplePick; onChange: (v: PeoplePick) => void; disabled?: boolean }) {
  const inhouse = legs.filter((l) => l.channel === "IN_HOUSE");
  const people = useInhouseLogins(projectId, inhouse.length > 0);
  const shopsQ = usePlanShops(projectId, inhouse.length > 0);
  const nameOf = useMemo(() => new Map((people.data ?? []).map((u) => [u.id, u.name])), [people.data]);
  const work = useInhouseWorkload(projectId, inhouse.length > 0);
  const loadOf = useMemo(() => new Map((work.data ?? []).map((s) => [s.id, s])), [work.data]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [who, setWho] = useState("");
  const [q, setQ] = useState("");
  const [fStaff, setFStaff] = useState("");
  const [fArea, setFArea] = useState("");
  const [fSt, setFSt] = useState<"" | "ASSIGNED" | "UNASSIGNED">("");

  const rows = useMemo(() => {
    if (!shopsQ.data) return [];
    return inhouse.flatMap((leg) => legShops(leg, shopsQ.data).map((s) => ({ s, leg })));
  }, [inhouse, shopsQ.data]);
  const owners = useMemo(() => (shopsQ.data ? ownersOf(inhouse, value, shopsQ.data) : new Map<string, string>()), [inhouse, value, shopsQ.data]);
  if (!inhouse.length) return null;

  const term = q.trim().toLowerCase();
  const shown = rows.filter(({ s, leg }) => {
    const o = owners.get(s.id);
    if (fStaff && o !== fStaff) return false;
    if (fArea && leg.key !== fArea) return false;
    if (fSt === "ASSIGNED" && !o) return false;
    if (fSt === "UNASSIGNED" && o) return false;
    return !term || `${s.name} ${s.location} ${s.district}`.toLowerCase().includes(term);
  });
  const assigned = rows.filter(({ s }) => owners.has(s.id)).length;
  const counts = new Map<string, number>();
  for (const u of owners.values()) counts.set(u, (counts.get(u) ?? 0) + 1);
  const allOn = shown.length > 0 && shown.every(({ s }) => sel.has(s.id));
  const toggleAll = () => setSel((o) => { const n = new Set(o); for (const { s } of shown) if (allOn) n.delete(s.id); else n.add(s.id); return n; });
  const toggle = (id: string) => setSel((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const apply = (userId: string | null) => {
    if (!shopsQ.data) return;
    const next = new Map(owners);
    for (const id of sel) if (userId) next.set(id, userId); else next.delete(id);
    onChange({ ...value, ...toPick(inhouse, next, shopsQ.data) });
    setSel(new Set());
  };
  const filtered = !!(q || fStaff || fArea || fSt);
  const reset = () => { setQ(""); setFStaff(""); setFArea(""); setFSt(""); };
  const splitLegs = inhouse.filter((l) => (value[l.key]?.length ?? 0) > 1);
  const Counter = ({ label, n, tone }: { label: string; n: number; tone: string }) => (
    <div className="rounded-xl border border-border bg-surface px-3 py-2"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("text-lg font-bold tabular-nums", tone)}>{n}</p></div>
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <SectionHead icon={UserRound} tone="finance" title="In-house shop allocation" sub="Tick shops, choose a person and assign. Each person's own trip cost is worked out; the Operation Head approves each person separately." className="border-b border-border"
        right={<div className="flex flex-wrap gap-2"><StaffWorkloadButton projectId={projectId} highlight={[...new Set(owners.values())]} /><VendorWorkloadButton projectId={projectId} /></div>} />
      {people.isSuccess && people.data.length === 0 && (
        <p role="alert" className="border-b border-border bg-[#fef2f2] px-4 py-2.5 text-sm text-loss">No active in-house recce login found, so there is no one to choose. Create a Recce (mobile) login first, then come back.</p>
      )}
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Counter label="Total shops" n={rows.length} tone="text-navy" />
          <Counter label="Assigned shops" n={assigned} tone="text-finance" />
          <Counter label="Unassigned shops" n={rows.length - assigned} tone={rows.length - assigned ? "text-approval" : "text-navy"} />
          <Counter label="Selected shops" n={sel.size} tone="text-royal" />
        </div>
        {counts.size > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {[...counts].map(([u, n]) => (
              <button key={u} type="button" onClick={() => setFStaff(fStaff === u ? "" : u)} className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold", fStaff === u ? "border-finance bg-[#e7f9ef] text-finance" : "border-border bg-[#F8FAFC] text-navy hover:border-finance")}>
                <UserRound className="size-3.5" aria-hidden />{nameOf.get(u) ?? loadOf.get(u)?.name ?? "Person"}<span className="rounded bg-white px-1.5 tabular-nums">{n}</span>
              </button>
            ))}
          </div>
        )}
        {!disabled && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#cfe0ff] bg-[#f3f7ff] p-2.5">
            <span className="text-[13px] font-semibold text-navy">{sel.size} selected</span>
            <Select aria-label="In-house person" className="min-w-0 flex-1 sm:max-w-md" disabled={people.isPending} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{people.isPending ? "Loading…" : "Choose an in-house person"}</option>
              {(people.data ?? []).map((u) => { const l = loadOf.get(u.id); return <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` · ${u.employeeId}` : ""}{l ? ` · ${l.openShops} pending · ${l.completed} done${l.workedHere.length ? " · worked here" : ""}` : ""}</option>; })}
            </Select>
            <Button size="sm" className="bg-royal hover:bg-royal/90" disabled={!sel.size || !who} onClick={() => apply(who)}><UserCheck className="size-4" aria-hidden /> Assign shops</Button>
            <Button size="sm" variant="outline" disabled={!sel.size || ![...sel].some((id) => owners.has(id))} onClick={() => apply(null)}><UserX className="size-4" aria-hidden /> Unassign</Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search shop" className="pl-8" placeholder="Search shop name or location" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="w-44 shrink-0"><Select aria-label="Staff" value={fStaff} onChange={(e) => setFStaff(e.target.value)}><option value="">All staff</option>{[...counts.keys()].map((u) => <option key={u} value={u}>{nameOf.get(u) ?? "Person"}</option>)}</Select></div>
          <div className="w-44 shrink-0"><Select aria-label="Location" value={fArea} onChange={(e) => setFArea(e.target.value)}><option value="">All locations</option>{inhouse.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</Select></div>
          <div className="w-40 shrink-0"><Select aria-label="Status" value={fSt} onChange={(e) => setFSt(e.target.value as typeof fSt)}><option value="">All status</option><option value="ASSIGNED">Assigned</option><option value="UNASSIGNED">Unassigned</option></Select></div>
          <Button size="sm" variant="outline" disabled={!filtered} onClick={reset}><RefreshCw className="size-3.5" aria-hidden /> Reset filters</Button>
        </div>
        <div className="max-h-[440px] overflow-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead className="sticky top-0 z-10 bg-[#eef3fb] text-left text-xs text-navy">
              <tr>
                <th className="w-10 px-3 py-2"><input type="checkbox" aria-label="Select all shown shops" className="size-4 accent-royal" disabled={disabled || !shown.length} checked={allOn} onChange={toggleAll} /></th>
                <th className="w-14 px-3 py-2">S.No</th><th className="px-3 py-2">Shop name</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Assigned person</th><th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shopsQ.isPending ? <tr><td colSpan={6} className="px-3 py-4 text-muted-foreground">Loading shops…</td></tr>
                : shopsQ.isError ? <tr><td colSpan={6} className="px-3 py-4 text-loss">Could not load the shops. <button type="button" className="font-semibold underline" onClick={() => shopsQ.refetch()}>Retry</button></td></tr>
                : !shown.length ? <tr><td colSpan={6} className="px-3 py-4 text-muted-foreground">{filtered ? "No shop matches these filters." : "No in-house shops."}</td></tr>
                : shown.map(({ s, leg }, i) => {
                  const o = owners.get(s.id);
                  return (
                    <tr key={s.id} className={cn(sel.has(s.id) ? "bg-[#f3f7ff]" : "hover:bg-[#F8FAFC]")}>
                      <td className="px-3 py-2"><input type="checkbox" aria-label={`Select ${s.name}`} className="size-4 accent-royal" disabled={disabled} checked={sel.has(s.id)} onChange={() => toggle(s.id)} /></td>
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2 font-medium">{s.name}</td>
                      <td className="px-3 py-2 text-muted-foreground">{s.location || s.district || "-"}<span className="block text-[11px]">{leg.name}</span></td>
                      <td className="px-3 py-2">{o ? <span className="font-semibold text-navy">{nameOf.get(o) ?? "Person"}</span> : <span className="text-muted-foreground">-</span>}</td>
                      <td className="px-3 py-2">{o ? <Badge dot tone="success">Assigned</Badge> : <Badge dot tone="warning">Unassigned</Badge>}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        {splitLegs.map((leg) => (
          <div key={leg.key} className="space-y-1.5">
            <p className="text-[13px] font-semibold text-navy">Person-wise cost · {leg.name}</p>
            <SplitCosts projectId={projectId} leg={leg} rows={value[leg.key]!} nameOf={(id) => nameOf.get(id) ?? "Person"} />
          </div>
        ))}
      </div>
    </section>
  );
}
