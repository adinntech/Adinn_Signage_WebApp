"use client";

import { useEffect, useState } from "react";
import { Building2, MapPin, Store, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import type { PlanLeg, PlanShop } from "@/lib/api/costing";
import { STATUS_LOOK, type PlanItem } from "@/lib/api/planApproval";
import { inr } from "./leg-card";
import { legShops } from "./inhouse-people";
import { SuggestedMediaBadges } from "@/components/workflow/suggested-media";

const itemStatus = (s: PlanItem["status"]) => STATUS_LOOK[s] ?? { tone: "neutral" as const, label: s };

function Head({ leg, team }: { leg: PlanLeg; team: string }) {
  return (
    <div className="mb-3 grid gap-2 rounded-xl bg-[#F4F7FC] p-3 text-[13px] sm:grid-cols-3">
      <p><span className="block text-xs text-muted-foreground">District / area</span><b className="text-navy">{leg.name}</b></p>
      <p><span className="block text-xs text-muted-foreground">Team / vendor</span><b className="text-navy">{team}</b></p>
      <p><span className="block text-xs text-muted-foreground">Total shops</span><b className="text-navy">{leg.shops}</b></p>
    </div>
  );
}

function ShopTable({ list, loading }: { list: PlanShop[]; loading?: boolean }) {
  return (
    <div className="max-h-[55dvh] overflow-auto rounded-xl border border-border">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 z-10 bg-[#eef3fb] text-left text-xs text-navy"><tr><th className="w-14 px-3 py-2">S.No</th><th className="px-3 py-2">Shop name</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Suggested media</th></tr></thead>
        <tbody className="divide-y divide-border">
          {loading ? <tr><td colSpan={4} className="px-3 py-4 text-muted-foreground">Loading shops…</td></tr>
            : !list.length ? <tr><td colSpan={4} className="px-3 py-4 text-muted-foreground">No shops found for this area.</td></tr>
            : list.map((s, i) => <tr key={s.id}><td className="px-3 py-2 tabular-nums text-muted-foreground">{i + 1}</td><td className="px-3 py-2 font-medium">{s.name}</td><td className="px-3 py-2 text-muted-foreground">{s.location || s.district || "-"}</td><td className="px-3 py-2"><SuggestedMediaBadges items={s.suggestedMedia} /></td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

const teamOf = (l: PlanLeg) => (l.channel === "IN_HOUSE" ? "In-house team" : l.channel === "VENDOR" ? (l.vendorName ?? "Vendor") : "Not chosen");

/** Final plan → View: the area, who does it and its shop list. */
export function AreaShopsModal({ leg, shops, onClose }: { leg: PlanLeg | null; shops?: PlanShop[]; onClose: () => void }) {
  return (
    <Modal open={!!leg} onOpenChange={(o) => !o && onClose()} title={leg ? `${leg.name} · shops` : ""} icon={<span className="grid size-10 place-items-center rounded-xl bg-[#eef4ff] text-royal"><Store className="size-5" aria-hidden /></span>} className="max-w-3xl">
      {leg && <><Head leg={leg} team={teamOf(leg)} /><ShopTable list={shops ? legShops(leg, shops) : []} loading={!shops} /></>}
    </Modal>
  );
}

/** Final plan → Assigned to: in-house = every person with their own trip cost; vendor = the allocation and its shops. */
export function AssigneeModal({ leg, items, shops, onClose }: { leg: PlanLeg | null; items: PlanItem[]; shops?: PlanShop[]; onClose: () => void }) {
  const vendor = leg?.channel === "VENDOR";
  const lines = leg ? items.filter((i) => i.legKey === leg.key && i.kind === (vendor ? "VENDOR" : "IN_HOUSE")) : [];
  const c = leg?.calc.inHouse;
  const th = "px-3 py-2";
  // In-house: "In-house details" (cost per person) and "Shop details" (a person → their shops).
  const [tab, setTab] = useState<"cost" | "shops">("cost");
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => { setTab("cost"); setPick(null); }, [leg?.key]);
  const byId = new Map((shops ?? []).map((s) => [s.id, s]));
  const person = lines.find((i) => i.key === pick) ?? lines[0];
  const personShops = person ? person.siteIds.map((id) => byId.get(id)).filter((x): x is PlanShop => !!x) : [];
  return (
    <Modal open={!!leg} onOpenChange={(o) => !o && onClose()} title={leg ? `${teamOf(leg)} · ${leg.name}` : ""}
      icon={<span className={vendor ? "grid size-10 place-items-center rounded-xl bg-[#f1e6ff] text-vendor" : "grid size-10 place-items-center rounded-xl bg-[#e7f9ef] text-finance"}>{vendor ? <Building2 className="size-5" aria-hidden /> : <Users className="size-5" aria-hidden />}</span>} className="max-w-4xl">
      {leg && !vendor && c && (<>
        <Head leg={leg} team={`In-house · ${lines.length || "not sent yet"}${lines.length ? ` ${lines.length === 1 ? "person" : "people"}` : ""}`} />
        <div role="tablist" aria-label="Details" className="mb-3 inline-flex rounded-xl bg-[#F4F7FC] p-1">
          {([["cost", "In-house details", Users], ["shops", "Shop details", Store]] as const).map(([k, name, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors", tab === k ? "bg-white text-royal shadow-soft ring-1 ring-[#cfe0ff]" : "text-muted-foreground hover:text-navy")}>
              <Icon className="size-3.5" aria-hidden />{name}
            </button>
          ))}
        </div>
        {tab === "shops" && (lines.length ? (
          <div className="grid gap-3 md:grid-cols-[220px_1fr]">
            <ul role="listbox" aria-label="In-house person" className="max-h-[55dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {lines.map((i) => { const on = i.key === person?.key; return (
                <li key={i.key}><button type="button" role="option" aria-selected={on} onClick={() => setPick(i.key)} className={cn("flex w-full items-center gap-2 border-l-[3px] px-3 py-2.5 text-left text-[13px] transition-colors", on ? "border-finance bg-[#e7f9ef]" : "border-transparent hover:bg-[#F8FAFC]")}>
                  <UserRound className="size-4 shrink-0 text-finance" aria-hidden /><span className="min-w-0 flex-1 truncate font-semibold text-navy">{i.employeeName ?? "-"}</span><span className="rounded bg-white px-1.5 text-xs font-semibold tabular-nums text-finance ring-1 ring-[#bbf0d3]">{i.shops}</span>
                </button></li>
              ); })}
            </ul>
            <div className="min-w-0 space-y-2">
              <p className="text-[13px] font-semibold text-navy">{person?.employeeName ?? "-"} <span className="font-normal text-muted-foreground">· {person?.shops ?? 0} shops</span></p>
              <ShopTable list={personShops} loading={!shops} />
            </div>
          </div>
        ) : <ShopTable list={shops ? legShops(leg, shops) : []} loading={!shops} />)}
        {tab === "cost" && <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="bg-[#eef3fb] text-left text-xs text-navy"><tr><th className={th}>Person</th><th className={`${th} text-right`}>Shops</th><th className={`${th} text-right`}>Days / nights</th><th className={`${th} text-right`}>Travel</th><th className={`${th} text-right`}>Food</th><th className={`${th} text-right`}>Stay</th><th className={`${th} text-right`}>Total</th><th className={th}>Status</th></tr></thead>
            <tbody className="divide-y divide-border">
              {lines.length ? lines.map((i) => { const s = itemStatus(i.status); return (
                <tr key={i.key}><td className={`${th} font-semibold text-navy`}>{i.employeeName ?? "-"}</td><td className={`${th} text-right tabular-nums`}>{i.shops}</td><td className={`${th} text-right tabular-nums`}>{i.days} / {i.nights}</td><td className={`${th} text-right tabular-nums`}>{inr(i.travel)}</td><td className={`${th} text-right tabular-nums`}>{inr(i.food)}</td><td className={`${th} text-right tabular-nums`}>{inr(i.stay)}</td><td className={`${th} text-right font-bold tabular-nums`}>{inr(i.amount)}</td><td className={th}><Badge dot tone={s.tone}>{s.label}</Badge></td></tr>
              ); }) : (
                <tr><td className={`${th} text-muted-foreground`}>Whole area (estimate, not sent yet)</td><td className={`${th} text-right tabular-nums`}>{leg.shops}</td><td className={`${th} text-right tabular-nums`}>{c.days} / {c.nights}</td><td className={`${th} text-right tabular-nums`}>{inr(c.fuel)}</td><td className={`${th} text-right tabular-nums`}>{inr(c.food)}</td><td className={`${th} text-right tabular-nums`}>{inr(c.stay)}</td><td className={`${th} text-right font-bold tabular-nums`}>{inr(c.total)}</td><td className={th}>-</td></tr>
              )}
            </tbody>
            {lines.length > 1 && <tfoot className="border-t border-border bg-[#F4F7FC] font-bold"><tr><td className={th}>Total</td><td className={`${th} text-right tabular-nums`}>{lines.reduce((a, i) => a + i.shops, 0)}</td><td colSpan={4} /><td className={`${th} text-right tabular-nums`}>{inr(lines.reduce((a, i) => a + i.amount, 0))}</td><td /></tr></tfoot>}
          </table>
        </div>}
      </>)}
      {leg && vendor && (<>
        <Head leg={leg} team={leg.vendorName ?? "Vendor"} />
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f1e6ff] px-2.5 py-1 font-semibold text-vendor"><MapPin className="size-3.5" aria-hidden />{leg.shops} shops</span>
          {leg.vendorRate != null && <span className="rounded-lg bg-[#F4F7FC] px-2.5 py-1 font-semibold text-navy">Rate {inr(leg.vendorRate)} / shop</span>}
          <span className="rounded-lg bg-[#F4F7FC] px-2.5 py-1 font-semibold text-navy">Total {inr(lines[0]?.amount ?? leg.calc.vendor.total)}</span>
          {lines[0] && <Badge dot tone={itemStatus(lines[0].status).tone}>{itemStatus(lines[0].status).label}</Badge>}
        </div>
        <ShopTable list={shops ? legShops(leg, shops) : []} loading={!shops} />
      </>)}
    </Modal>
  );
}
