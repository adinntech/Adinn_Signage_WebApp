"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, ExternalLink, Flag, Home, MapPin as PinIcon } from "lucide-react";
import { AllocationMap } from "@/components/allocation/map-loader";
import type { MapPin, MapRoute } from "@/components/allocation/map-view";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { fetchLegLinks, useRoadPath, type PlanShop } from "@/lib/api/costing";
import type { PlanItem } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { routeOrder } from "./pre-setup";

const IN_COLOR = "#047857";
const VENDOR_COLOR = "#7e22ce";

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

/**
 * One map for the whole plan (like the recce engine map): pick an in-house person or vendor on the left, the map shows only
 * their shops, numbered in visiting order from the start point, with the road route (Google) or a straight line until it loads.
 */
export function PeopleRouteMap({ projectId, items, shops, origin }: {
  projectId: string; items: PlanItem[]; shops: Map<string, PlanShop>; origin: { name: string; lat: number; lng: number } | null;
}) {
  const [sel, setSel] = useState<string | null>(items[0]?.key ?? null);
  const item = items.find((i) => i.key === sel) ?? items[0];
  const color = item?.kind === "VENDOR" ? VENDOR_COLOR : IN_COLOR;
  const order = useMemo(() => (item ? routeOrder(item.siteIds, shops as Map<string, PlanShop & { lat: number | null; lng: number | null }>, origin) : []), [item, shops, origin]);
  const located = useMemo(() => order.filter((id) => shops.get(id)?.lat != null && shops.get(id)?.lng != null), [order, shops]);
  const road = useRoadPath(projectId, located, origin);
  const ok = road.data?.ok ? road.data : null;

  const pins: MapPin[] = useMemo(() => located.map((id) => {
    const s = shops.get(id)!;
    const pos = order.indexOf(id) + 1;
    return { id, name: `${pos}. ${s.name}`, sub: [s.location, s.address].filter(Boolean).join(" · "), lat: s.lat!, lng: s.lng!, color, label: String(pos) };
  }), [located, order, shops, color]);
  const routes: MapRoute[] = useMemo(() => {
    if (ok) return [{ color, coords: ok.path }];
    const pts = pins.map((p) => [p.lat, p.lng] as [number, number]);
    return pts.length ? [{ color, coords: [...(origin ? [[origin.lat, origin.lng] as [number, number]] : []), ...pts], arrows: true }] : [];
  }, [ok, pins, origin, color]);

  if (!items.length) return null;
  const missing = order.length - located.length;
  const note = road.isFetching ? "Finding the road route…" : ok ? `Road route (Google, two-wheeler): ${ok.km} km, about ${Math.floor(ok.minutes / 60)} h ${Math.round(ok.minutes % 60)} min` : located.length ? "Straight lines in visiting order (road route not available)." : "";

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <PinIcon className="size-4 text-royal" aria-hidden />
        <h3 className="text-sm font-bold text-navy">Shops &amp; route by person / vendor</h3>
        <span className="text-xs text-muted-foreground">Pick a name to see only their shops on the map, start to end.</span>
      </div>
      <div className="grid lg:grid-cols-[300px_1fr]">
        <ul className="max-h-[560px] divide-y divide-border overflow-y-auto border-b border-border lg:border-b-0 lg:border-r" role="listbox" aria-label="Person or vendor">
          {items.map((i) => {
            const on = i.key === item?.key;
            return (
              <li key={i.key}>
                <button type="button" role="option" aria-selected={on} onClick={() => setSel(i.key)}
                  className={cn("flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors", on ? (i.kind === "VENDOR" ? "bg-[#f5edfd]" : "bg-[#e7f9ef]") : "hover:bg-muted/50")}>
                  {i.kind === "IN_HOUSE" ? <Home className="mt-0.5 size-4 shrink-0 text-finance" aria-hidden /> : <Building2 className="mt-0.5 size-4 shrink-0 text-vendor" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-semibold", on ? "text-navy" : "text-foreground")}>{i.kind === "IN_HOUSE" ? i.employeeName : i.vendorName}</span>
                    <span className="block text-xs text-muted-foreground">{i.legName} · {i.shops} shop{i.shops === 1 ? "" : "s"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {item && (
          <div className="min-w-0 space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-navy">{item.kind === "IN_HOUSE" ? item.employeeName : item.vendorName} <span className="font-normal text-muted-foreground">· {item.legName} · {order.length} shops</span></p>
              <span className="ml-auto"><DayLinks projectId={projectId} legKey={item.legKey} /></span>
            </div>
            <div className="h-[380px] overflow-hidden rounded-xl border border-border"><AllocationMap pins={pins} routes={routes} origin={origin} height="100%" /></div>
            <p className="text-xs text-muted-foreground">{note}{missing > 0 ? ` · ${missing} shop(s) are not on the map yet.` : ""}</p>
            <ol className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
              {origin && <li className="flex items-center gap-2 bg-muted/40 px-3 py-1.5 text-xs"><Flag className="size-3.5 text-royal" aria-hidden /> Start: {origin.name}</li>}
              {order.map((id, n) => {
                const s = shops.get(id);
                return (
                  <li key={id} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: color }}>{n + 1}</span>
                    <span className="font-medium">{s?.name ?? "Shop"}</span>
                    <span className="truncate text-xs text-muted-foreground">{s ? s.location || s.district : ""}{s && (s.lat == null || s.lng == null) ? " · not on map" : ""}</span>
                  </li>
                );
              })}
              {!order.length && <li className="px-3 py-2 text-xs text-muted-foreground">Shop names are not available.</li>}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
