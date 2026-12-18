"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { durationHms, entryTotals, positionAt, replayDurationMs, type RouteEntry } from "@/lib/route-replay";

const dot = (color: string): google.maps.Symbol => ({ path: google.maps.SymbolPath.CIRCLE, scale: 10, fillColor: color, fillOpacity: 1, strokeColor: "#FFFFFF", strokeWeight: 3 });
const km = (m: number) => `${(m / 1000).toFixed(2)} km`;

/**
 * Loaded Routes: one entry per person + session + IST day (an Outbound / Return pair when the day's route is a clear round trip), with the
 * Start / End route replay and route isolation.
 *
 * Clicking the person name shows ONLY that route on the map (`onFocus`); "All Routes" brings the others back. Display only: no request.
 *
 * Replay is a LOCAL, read-only map animation: one marker moves along the already-drawn lines of that entry, by distance, in recorded
 * order (`positionAt`), over a short visual duration. It uses no recorded time, makes no request, never touches a session / attendance /
 * GPS record, and leaves the route on the map. One animation at a time; a changed selection, a new load or unmounting stops it (`resetKey`).
 */
export function LoadedRoutes({ rows, map, resetKey, focusId, onFocus }: { rows: RouteEntry[]; map: google.maps.Map | null; resetKey: string; focusId: string | null; onFocus: (row: RouteEntry | null) => void }) {
  const raf = useRef<number | null>(null);
  const marker = useRef<google.maps.Marker | null>(null);
  const live = useRef<string | null>(null); // the entry that is animating: guards repeated Start clicks
  const [playing, setPlaying] = useState<{ id: string; key: string } | null>(null);
  const activeId = playing && playing.key === resetKey && rows.some((r) => r.id === playing.id) ? playing.id : null;

  const halt = useCallback(() => {
    if (raf.current != null) cancelAnimationFrame(raf.current);
    raf.current = null;
    marker.current?.setMap(null);
    marker.current = null;
    live.current = null;
  }, []);
  // Selection / load change, map change or unmount: stop and remove the marker (the routes themselves are untouched).
  useEffect(() => halt, [resetKey, map, halt]);

  const start = (row: RouteEntry) => {
    if (!map || !row.playable || live.current === row.id) return;
    halt();
    const p0 = positionAt(row.model, 0);
    if (!p0) return;
    const mk = new google.maps.Marker({ map, position: p0, zIndex: 60, clickable: false, title: `Route replay (not live) · ${row.person}`, icon: dot(p0.color) });
    marker.current = mk;
    live.current = row.id;
    setPlaying({ id: row.id, key: resetKey });
    const total = row.model.totalM, dur = replayDurationMs(total);
    let color = p0.color;
    let t0: number | null = null;
    const loop = (ts: number) => {
      if (live.current !== row.id) return;
      t0 ??= ts;
      const f = Math.min(1, (ts - t0) / dur);
      const p = positionAt(row.model, f * total);
      if (p) { mk.setPosition(p); if (p.color !== color) { color = p.color; mk.setIcon(dot(color)); } }
      if (f >= 1) { halt(); setPlaying(null); return; } // natural completion: back to ready, route stays
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
  };
  const end = () => { halt(); setPlaying(null); };

  const tot = entryTotals(rows);
  const th = "px-3 py-2 text-left text-xs font-semibold text-[#374151]";
  return (
    <section aria-label="Loaded routes" className="overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <h3 className="text-sm font-bold text-[#111827]">Loaded Routes ({rows.length})</h3>
        {focusId ? <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">Showing one route</span> : null}
        <button type="button" onClick={() => onFocus(null)} disabled={!focusId} className="ml-auto inline-flex h-8 items-center rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#111827] hover:bg-[#F3F6FB] disabled:opacity-50">All Routes</button>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead><tr className="bg-[#F3F6FB]"><th className={th}>#</th><th className={th}>Person</th><th className={th}>Session</th><th className={th}>Date</th><th className={th}>Route Type</th><th className={th}>Route Colour</th><th className={th}>Points</th><th className={th}>Estimated Travel</th><th className={th}>Session Time</th><th className={th}>Start / End</th></tr></thead>
          <tbody>
            {rows.map((r, n) => {
              const on = activeId === r.id;
              const picked = focusId === r.id;
              return (
                <tr key={r.id} className={`border-t border-[#EEF0F3] align-middle ${picked ? "bg-[#EFF6FF]" : ""}`} aria-selected={picked}>
                  <td className="px-3 py-2 text-xs text-[#6B7280]">{n + 1}</td>
                  <td className="px-3 py-2"><button type="button" onClick={() => onFocus(picked ? null : r)} title="Show only this route on the map" className="font-semibold text-[#111827] hover:underline">{r.person}</button></td>
                  <td className="px-3 py-2 text-[#374151]">{r.session}{r.status === "ACTIVE" ? <span className="ml-1.5 rounded-full bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">Running</span> : null}</td>
                  <td className="px-3 py-2 text-[#374151]">{r.dateLabel}</td>
                  <td className="px-3 py-2 text-[#374151]">{r.routeType}{r.mode === "CLEANED" && r.routeType !== "Cleaned GPS" ? <span className="block text-[11px] text-[#6B7280]">Cleaned GPS</span> : null}</td>
                  <td className="px-3 py-2"><span className="inline-block h-1.5 w-10 rounded align-middle" style={r.dashed ? { backgroundImage: `repeating-linear-gradient(90deg, ${r.color} 0 6px, transparent 6px 10px)` } : { background: r.color }} aria-label={`Route colour ${r.color}`} /></td>
                  <td className="px-3 py-2 tabular-nums text-[#111827]" title="Accepted GPS points of this session on this day">{r.pointCount ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums text-[#111827]">{r.travelApproximate ? "≈ " : ""}{km(r.travelM)}{r.roadNote ? <span className={`block text-[11px] ${r.partial ? "text-[#B45309]" : "text-[#6B7280]"}`}>{r.roadNote}</span> : null}</td>
                  <td className="px-3 py-2 tabular-nums text-[#111827]">{durationHms(r.durationMs)}{r.fullSessionNote ? <span className="block text-[11px] text-[#6B7280]">full session</span> : null}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2" role="group" aria-label={`Replay ${r.person} ${r.session} ${r.dateLabel} ${r.routeType}`}>
                      <button type="button" onClick={() => start(r)} disabled={!map || !r.playable || on} title={r.playable ? "Replay this route on the map (animation only, not the recorded time)" : "No line to replay in this route"} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#111827] hover:bg-[#F0FDF4] disabled:opacity-50"><Play className="size-4 fill-[#16A34A] text-[#16A34A]" aria-hidden />Start</button>
                      <button type="button" onClick={end} disabled={!on} title="Stop the replay (the route stays on the map)" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#111827] hover:bg-[#FEF2F2] disabled:opacity-50"><Square className="size-3.5 fill-[#DC2626] text-[#DC2626]" aria-hidden />End</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="m-3 mt-2 rounded-lg bg-[#F3F6FB] px-3 py-2 text-sm font-semibold text-[#111827]">Loaded Routes {rows.length} <span className="mx-2 font-normal text-[#9CA3AF]">|</span> Total Travel {km(tot.travelM)} <span className="mx-2 font-normal text-[#9CA3AF]">|</span> Combined Session Time {durationHms(tot.durationMs)}{tot.sessions > 1 ? <span className="ml-2 text-xs font-normal text-[#6B7280]">(each session counted once)</span> : null}</p>
    </section>
  );
}
