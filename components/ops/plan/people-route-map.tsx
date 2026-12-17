"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, ExternalLink, Flag, Home, MapPin as PinIcon } from "lucide-react";
import { AllocationMap } from "@/components/allocation/map-loader";
import type { MapPin, MapRoute } from "@/components/allocation/map-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { fetchLegLinks, useRoadPath, type PlanShop } from "@/lib/api/costing";
import { STATUS_LOOK, type PlanItem } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import { routeOrder } from "./pre-setup";

const IN_COLOR = "#047857";

/** Google Maps day routes of the person's area (the same links Operations uses). */
function DayLinks({ projectId, legKey }: { projectId: string; legKey: string }) {
  const toast = useToast();
  const [days, setDays] = useState<{ day: number; stops: number; googleUrl: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDays(null), [legKey]);
  const load = async () => {
    setBusy(true);
    try { setDays((await fetchLegLinks(projectId, legKey)).days); } catch (e) { toast(errorMessage(e), "error"); } finally { setBusy(false); }
  };
  if (!days) return <Button size="sm" variant="outline" loading={busy} onClick={load}><ExternalLink className="size-3.5" aria-hidden /> Open in Google Maps</Button>;
  if (!days.length) return <span className="text-xs text-muted-foreground">No shops to route</span>;
  return <span className="flex flex-wrap gap-1.5">{days.map((d) => <a key={d.day} href={d.googleUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md bg-[#eef4ff] px-2 py-1 text-xs font-semibold text-royal hover:underline">Day {d.day} ({d.stops}) <ExternalLink className="size-3" aria-hidden /></a>)}</span>;
}

function NameList({ items, sel, onSel, label }: { items: PlanItem[]; sel: string | undefined; onSel: (k: string) => void; label: string }) {
  return (
    <ul className="max-h-[560px] divide-y divide-border overflow-y-auto border-b border-border lg:border-b-0 lg:border-r" role="listbox" aria-label={label}>
      {items.map((i) => {
        const on = i.key === sel;
        const vendor = i.kind === "VENDOR";
        return (
          <li key={i.key}>
            <button type="button" role="option" aria-selected={on} onClick={() => onSel(i.key)}
              className={cn("flex w-full items-start gap-2.5 border-l-[3px] px-4 py-2.5 text-left transition-colors", on ? (vendor ? "border-vendor bg-[#f5edfd]" : "border-finance bg-[#e7f9ef]") : "border-transparent hover:bg-muted/50")}>
              {vendor ? <Building2 className="mt-0.5 size-4 shrink-0 text-vendor" aria-hidden /> : <Home className="mt-0.5 size-4 shrink-0 text-finance" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-semibold", on ? "text-navy" : "text-foreground")}>{vendor ? i.vendorName : i.employeeName}</span>
                <span className="block text-xs text-muted-foreground">{i.legName ?? i.legKey} · {i.shops} shop{i.shops === 1 ? "" : "s"}</span>
                {/* 2026-12-16: a rejected share the Head gave to someone else: say who has the shops now. */}
                {i.status === "REJECTED" && <span className="mt-0.5 block text-xs font-semibold text-loss">Rejected{i.givenToName ? <> · shops given to <span className="text-royal">{i.givenToName}</span></> : ""}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** In-house person: map and numbered shop list side by side (like the recce engine). A shop focuses its pin; a pin highlights its shop. */
function PersonRoute({ projectId, item, shops, origin }: { projectId: string; item: PlanItem; shops: Map<string, PlanShop>; origin: { name: string; lat: number; lng: number } | null }) {
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => setFocus(null), [item.key]);
  const order = useMemo(() => routeOrder(item.siteIds, shops as Map<string, PlanShop & { lat: number | null; lng: number | null }>, origin), [item, shops, origin]);
  const located = useMemo(() => order.filter((id) => shops.get(id)?.lat != null && shops.get(id)?.lng != null), [order, shops]);
  const road = useRoadPath(projectId, located, origin);
  const ok = road.data?.ok ? road.data : null;
  const pins: MapPin[] = useMemo(() => located.map((id) => {
    const s = shops.get(id)!;
    const pos = order.indexOf(id) + 1;
    return { id, name: `${pos}. ${s.name}`, sub: [s.location, s.address].filter(Boolean).join(" · "), lat: s.lat!, lng: s.lng!, color: IN_COLOR, label: String(pos) };
  }), [located, order, shops]);
  const routes: MapRoute[] = useMemo(() => {
    if (ok) return [{ color: IN_COLOR, coords: ok.path }];
    const pts = pins.map((p) => [p.lat, p.lng] as [number, number]);
    return pts.length ? [{ color: IN_COLOR, coords: [...(origin ? [[origin.lat, origin.lng] as [number, number]] : []), ...pts], arrows: true }] : [];
  }, [ok, pins, origin]);
  const pinClick = (id: string) => { setFocus(id); document.getElementById(`route-shop-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  const missing = order.length - located.length;
  const note = road.isFetching ? "Finding the road route…" : ok ? `Road route (Google, two-wheeler): ${ok.km} km, about ${Math.floor(ok.minutes / 60)} h ${Math.round(ok.minutes % 60)} min` : located.length ? "Straight lines in visiting order (road route not available)." : "";
  return (
    <div className="min-w-0 space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-navy">{item.employeeName} <span className="font-normal text-muted-foreground">· {item.legName} · {order.length} shops</span></p>
        {item.status === "REJECTED" && <span className="rounded-md bg-loss/10 px-2 py-0.5 text-xs font-semibold text-loss">Rejected{item.givenToName ? ` · these shops are now with ${item.givenToName}` : ""}</span>}
        <span className="ml-auto"><DayLinks projectId={projectId} legKey={item.legKey} /></span>
      </div>
      <div className="grid gap-3 xl:grid-cols-[1fr_320px]">
        <div className="h-[420px] min-w-0"><AllocationMap pins={pins} routes={routes} origin={origin} height="100%" focusId={focus} onPinClick={pinClick} /></div>
        <ol className="max-h-[420px] divide-y divide-border overflow-y-auto rounded-xl border border-border text-sm">
          {origin && <li className="flex items-center gap-2 bg-muted/40 px-3 py-2 text-xs"><Flag className="size-3.5 text-royal" aria-hidden /> Start: {origin.name}</li>}
          {order.map((id, n) => {
            const s = shops.get(id);
            const on = focus === id;
            const onMap = s?.lat != null && s?.lng != null;
            return (
              <li key={id} id={`route-shop-${id}`}>
                <button type="button" disabled={!onMap} onClick={() => setFocus(on ? null : id)} className={cn("flex w-full items-start gap-2 px-3 py-2 text-left transition-colors", on ? "bg-[#eef4ff] ring-1 ring-inset ring-royal" : "hover:bg-[#F8FAFC]", !onMap && "cursor-default")}>
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: IN_COLOR }}>{n + 1}</span>
                  <span className="min-w-0"><span className="block font-medium">{s?.name ?? "Shop"}</span><span className="block truncate text-xs text-muted-foreground">{s ? s.location || s.district : ""}{s && !onMap ? " · not on map" : ""}</span></span>
                </button>
              </li>
            );
          })}
          {!order.length && <li className="px-3 py-2 text-xs text-muted-foreground">Shop names are not available.</li>}
        </ol>
      </div>
      <p className="text-xs text-muted-foreground">{note}{missing > 0 ? ` · ${missing} shop(s) are not on the map yet.` : ""}</p>
    </div>
  );
}

/** Vendor: allocation details and the shop list only (no map, no route call). */
function VendorShops({ item, shops }: { item: PlanItem; shops: Map<string, PlanShop> }) {
  const look = STATUS_LOOK[item.status];
  return (
    <div className="min-w-0 space-y-3 p-4">
      <p className="font-semibold text-navy">{item.vendorName} <span className="font-normal text-muted-foreground">· {item.legName ?? item.legKey}</span></p>
      <div className="grid gap-2 sm:grid-cols-4">
        {([["Area", item.legName ?? item.legKey], ["Shops", item.shops], ["Amount", inr(item.amount)]] as const).map(([k, v]) => <div key={k} className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className="font-bold text-navy">{v}</p></div>)}
        <div className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-xs text-muted-foreground">Status</p>{look ? <Badge dot tone={look.tone}>{look.label}</Badge> : "-"}</div>
      </div>
      <div className="max-h-[420px] overflow-auto rounded-xl border border-border">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-[#eef3fb] text-left text-xs text-navy"><tr><th className="w-14 px-3 py-2">S.No</th><th className="px-3 py-2">Shop name</th><th className="px-3 py-2">Location</th></tr></thead>
          <tbody className="divide-y divide-border">
            {item.siteIds.map((id, n) => { const s = shops.get(id); return <tr key={id}><td className="px-3 py-2 tabular-nums text-muted-foreground">{n + 1}</td><td className="px-3 py-2 font-medium">{s?.name ?? "Shop"}</td><td className="px-3 py-2 text-muted-foreground">{s ? s.location || s.district || "-" : "-"}</td></tr>; })}
            {!item.siteIds.length && <tr><td colSpan={3} className="px-3 py-3 text-muted-foreground">No shops in this allocation.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Shops and route by person / vendor: In-house tab (map + route) and Vendor tab (shop list only). */
export function PeopleRouteMap({ projectId, items, shops, origin }: {
  projectId: string; items: PlanItem[]; shops: Map<string, PlanShop>; origin: { name: string; lat: number; lng: number } | null;
}) {
  const inhouse = items.filter((i) => i.kind === "IN_HOUSE");
  const vendors = items.filter((i) => i.kind === "VENDOR");
  const [tab, setTab] = useState<"IN_HOUSE" | "VENDOR">(inhouse.length || !vendors.length ? "IN_HOUSE" : "VENDOR");
  const [selIn, setSelIn] = useState<string | null>(null);
  const [selV, setSelV] = useState<string | null>(null);
  if (!items.length) return null;
  const list = tab === "IN_HOUSE" ? inhouse : vendors;
  const item = list.find((i) => i.key === (tab === "IN_HOUSE" ? selIn : selV)) ?? list[0];
  const tabs = [["IN_HOUSE", "In-house", inhouse.length, Home], ["VENDOR", "Vendor", vendors.length, Building2]] as const;
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <PinIcon className="size-4 text-royal" aria-hidden />
        <h3 className="text-sm font-bold text-navy">Shops &amp; route by person / vendor</h3>
        <div role="tablist" aria-label="In-house or vendor" className="ml-auto flex rounded-xl bg-[#F4F7FC] p-1">
          {tabs.map(([k, name, n, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors", tab === k ? "bg-white text-royal shadow-soft ring-1 ring-[#cfe0ff]" : "text-muted-foreground hover:text-navy")}>
              <Icon className="size-3.5" aria-hidden />{name}<span className="rounded bg-[#eef4ff] px-1.5 text-[11px] tabular-nums text-royal">{n}</span>
            </button>
          ))}
        </div>
      </div>
      {!list.length ? <p className="p-6 text-center text-sm text-muted-foreground">{tab === "IN_HOUSE" ? "No in-house person in this plan." : "No vendor in this plan."}</p> : (
        <div className="grid lg:grid-cols-[280px_1fr]">
          <NameList items={list} sel={item?.key} onSel={tab === "IN_HOUSE" ? setSelIn : setSelV} label={tab === "IN_HOUSE" ? "In-house person" : "Vendor"} />
          {item && (tab === "IN_HOUSE" ? <PersonRoute projectId={projectId} item={item} shops={shops} origin={origin} /> : <VendorShops item={item} shops={shops} />)}
        </div>
      )}
    </section>
  );
}
