"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildTimeline, frameAt, playbackLengthMs, realAt, type DayInfo, type Timeline, type Track } from "@/lib/tracking-playback";

/**
 * NOTE (2026-12-16): `RoutePlayback` (recorded-time replay) and `DaySelector` are no longer rendered by the tracking screens; the Loaded Routes
 * Start / End controls (loaded-routes.tsx, lib/route-replay.ts) replaced them. `TotalTravel` (Live View) and `useMapInstance` are still used.
 *
 * Historical route playback, day selector and Total Travel for the Recce Sessions maps. Purely client-side presentation:
 * it never calls the network or any mutation (no Start / End / Complete / Force End / session create). It replays only the
 * snapshot of points already loaded when Start was pressed (an active session's later points are never shown) and is never live.
 * Map rules: the map instance is reused (never recreated), the view is never changed (no fitBounds), one requestAnimationFrame loop.
 */

const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const fmtIST = (t: number | null) => (t == null ? "-" : `${IST.format(new Date(t))} IST`);
const SPEEDS = [1, 2, 5, 10] as const;
const DAY_RULE = "Days are Asia/Kolkata calendar days. A segment between two recorded points belongs to the day of its END point (no midnight point is invented and no segment is counted twice). Gaps over 30 minutes without GPS are never drawn or counted.";

type Status = "idle" | "playing" | "paused" | "ended";
type LineState = { line: google.maps.Polyline; n: number; head: boolean };
type Overlays = { markers: Map<string, { m: google.maps.Marker; gap: boolean }>; lines: Map<string, LineState[]> };

function markerIcon(color: string, gap: boolean): google.maps.Symbol {
  return { path: google.maps.SymbolPath.CIRCLE, scale: 11, fillColor: color, fillOpacity: 1, strokeColor: gap ? "#F97316" : "#102449", strokeWeight: 3 };
}

export function RoutePlayback({ map, tracks, day, scopeKey, onActiveChange, road = false, hiddenChords = false }: {
  map: google.maps.Map | null;
  tracks: Track[];
  day: string | null;
  /** Any change (person, day, session, filters, mode) stops the playback and removes its overlays. Data refreshes do not. */
  scopeKey: string;
  /** The scope the playback is running for (null = idle). The caller compares it with its current scope to fade routes. */
  onActiveChange?: (scope: string | null) => void;
  /** The tracks carry the estimated road path between recorded points (label changes; recorded points are unchanged). */
  road?: boolean;
  /** Unmatched GPS lines are hidden in the road view: the marker jumps over them instead of moving along a straight chord. */
  hiddenChords?: boolean;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [runScope, setRunScope] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [ui, setUi] = useState<{ v: number; max: number; real: number | null; gaps: string[] }>({ v: 0, max: 0, real: null, gaps: [] });
  const tl = useRef<Timeline | null>(null);
  const v = useRef(0);
  const speedRef = useRef(1);
  const raf = useRef<number | null>(null);
  const lastTs = useRef<number | null>(null);
  const lastUi = useRef(0);
  const overlays = useRef<Overlays | null>(null);
  const active = runScope === scopeKey && status !== "idle";
  const st: Status = active ? status : "idle";
  const preview = useMemo(() => buildTimeline(tracks, day), [tracks, day]);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  const stopLoop = () => { if (raf.current != null) cancelAnimationFrame(raf.current); raf.current = null; lastTs.current = null; };
  const clearOverlays = () => {
    const o = overlays.current;
    if (o) { o.markers.forEach((x) => x.m.setMap(null)); o.lines.forEach((ls) => ls.forEach((l) => l.line.setMap(null))); }
    overlays.current = null;
  };

  // Scope change, map change or unmount: stop the loop and remove every playback overlay (the map itself is untouched).
  useEffect(() => () => { stopLoop(); clearOverlays(); tl.current = null; }, [scopeKey, map]);

  const pushUi = (force = false) => {
    const now = performance.now();
    if (!force && now - lastUi.current < 100) return; // the map moves every frame; the controls refresh ~10 times a second
    lastUi.current = now;
    const t = tl.current;
    if (!t) return;
    const real = realAt(t, v.current);
    const gaps = real == null ? [] : frameAt(t, real).filter((f) => f.inGap).map((f) => t.tracks.find((x) => x.id === f.id)?.label ?? "");
    setUi({ v: v.current, max: t.virtualMs, real, gaps });
  };

  const draw = (vv: number) => {
    const t = tl.current, o = overlays.current;
    if (!t || !o) return;
    const real = realAt(t, vv);
    if (real == null) return;
    for (const f of frameAt(t, real)) {
      const tr = t.tracks.find((x) => x.id === f.id)!;
      const mk = o.markers.get(f.id);
      if (mk) {
        if (!f.pos) mk.m.setVisible(false);
        else {
          mk.m.setPosition(f.pos);
          mk.m.setVisible(true);
          if (mk.gap !== f.inGap) { mk.m.setIcon(markerIcon(tr.color, f.inGap)); mk.gap = f.inGap; }
        }
      }
      const ls = o.lines.get(f.id) ?? [];
      f.revealed.forEach((rev, ri) => {
        const s = ls[ri];
        const run = tr.runs[ri];
        if (!s || !run) return;
        if (rev.count < s.n) { // seek backwards: rebuild this run's path once
          s.line.setPath([...run.slice(0, rev.count).map((p) => ({ lat: p.lat, lng: p.lng })), ...(rev.head ? [rev.head] : [])]);
          s.n = rev.count; s.head = !!rev.head;
          return;
        }
        const path = s.line.getPath();
        if (s.head) { path.pop(); s.head = false; }
        for (let i = s.n; i < rev.count; i++) path.push(new google.maps.LatLng(run[i]!.lat, run[i]!.lng));
        s.n = rev.count;
        if (rev.head) { path.push(new google.maps.LatLng(rev.head.lat, rev.head.lng)); s.head = true; }
      });
    }
  };

  const loop = (ts: number) => {
    const t = tl.current;
    if (!t) { raf.current = null; return; }
    const prev = lastTs.current ?? ts;
    lastTs.current = ts;
    const rate = t.virtualMs / playbackLengthMs(t.virtualMs);
    v.current = Math.min(t.virtualMs, v.current + (ts - prev) * rate * speedRef.current);
    draw(v.current);
    if (v.current >= t.virtualMs) { raf.current = null; lastTs.current = null; setStatus("ended"); pushUi(true); return; }
    pushUi();
    raf.current = requestAnimationFrame(loop);
  };
  const run = () => { stopLoop(); raf.current = requestAnimationFrame(loop); };

  const start = () => {
    if (!map) return;
    stopLoop(); clearOverlays();
    const t = buildTimeline(tracks, day); // snapshot of the points loaded now; later refreshes are not replayed
    if (!t.tracks.length) return;
    tl.current = t;
    const o: Overlays = { markers: new Map(), lines: new Map() };
    for (const tr of t.tracks) {
      o.lines.set(tr.id, tr.runs.map(() => ({ line: new google.maps.Polyline({ map, path: [], strokeColor: tr.color, strokeOpacity: 1, strokeWeight: 5, clickable: false, zIndex: 12 }), n: 0, head: false })));
      const p0 = tr.runs[0]![0]!;
      o.markers.set(tr.id, { m: new google.maps.Marker({ map, visible: false, position: { lat: p0.lat, lng: p0.lng }, zIndex: 60, clickable: false, title: `Replay (not live) · ${tr.label}`, icon: markerIcon(tr.color, false), label: { text: tr.label.slice(0, 1).toUpperCase(), color: "#fff", fontSize: "11px", fontWeight: "700" } }), gap: false });
    }
    overlays.current = o;
    v.current = 0;
    draw(0);
    setRunScope(scopeKey);
    onActiveChange?.(scopeKey);
    pushUi(true);
    if (t.virtualMs <= 0) { setStatus("ended"); return; }
    setStatus("playing");
    run();
  };
  const pause = () => { stopLoop(); setStatus("paused"); pushUi(true); };
  const resume = () => { setStatus("playing"); run(); };
  const end = () => { const t = tl.current; if (!t) return; stopLoop(); v.current = t.virtualMs; draw(v.current); setStatus("ended"); pushUi(true); };
  const close = () => { stopLoop(); clearOverlays(); tl.current = null; setStatus("idle"); setRunScope(null); onActiveChange?.(null); };
  const seek = (value: number) => {
    const t = tl.current;
    if (!t) return;
    v.current = Math.max(0, Math.min(t.virtualMs, value)); // local only: no request is made while seeking
    draw(v.current);
    if (st === "ended" && v.current < t.virtualMs) setStatus("paused");
    pushUi(true);
  };

  const can = !!map && preview.tracks.length > 0;
  return (
    <div className="rounded-xl border border-[#EEF0F3] bg-white p-2.5" aria-label="Route playback">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-[#111827]">Route playback</span>
        {st === "idle" || st === "ended" ? (
          <Button size="sm" variant="outline" disabled={!can} onClick={start}>{st === "ended" ? <RotateCcw className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}Start</Button>
        ) : st === "playing" ? (
          <Button size="sm" variant="outline" onClick={pause}><Pause className="size-4" aria-hidden />Pause</Button>
        ) : (
          <Button size="sm" variant="outline" onClick={resume}><Play className="size-4" aria-hidden />Resume</Button>
        )}
        <Button size="sm" variant="outline" disabled={st !== "playing" && st !== "paused"} onClick={end}><Square className="size-4" aria-hidden />End</Button>
        <div role="group" aria-label="Playback speed" className="inline-flex overflow-hidden rounded-lg border border-[#E5E7EB]">
          {SPEEDS.map((s) => <button key={s} type="button" onClick={() => setSpeed(s)} aria-pressed={speed === s} className={`px-2 py-1 text-xs font-medium ${speed === s ? "bg-[#111827] text-white" : "bg-white text-[#374151]"}`}>{s}x</button>)}
        </div>
        {st !== "idle" ? <Button size="sm" variant="outline" onClick={close} aria-label="Close replay"><X className="size-4" aria-hidden />Close replay</Button> : null}
        <span className="ml-auto text-xs tabular-nums text-[#4B5563]">{st === "idle" ? (preview.firstReal != null ? `${fmtIST(preview.firstReal)} → ${fmtIST(preview.lastReal)}` : "No recorded points in this scope") : <>Replay (not live) · <strong className="text-[#111827]">{fmtIST(ui.real)}</strong></>}</span>
      </div>
      <input type="range" min={0} max={Math.max(1, st === "idle" ? preview.virtualMs : ui.max)} step={1000} value={st === "idle" ? 0 : ui.v} disabled={st === "idle"} onChange={(e) => seek(Number(e.target.value))} className="mt-2 w-full accent-[#2563EB]" aria-label="Playback timeline" />
      <p className="text-[11px] text-[#6B7280]" title={DAY_RULE}>{road ? "Estimated Road Route between recorded GPS points (reconstructed by a road service; the person may have taken another road). Unmatched segments stay straight lines. Replays only the points already loaded." : "Sampled GPS path (straight line between recorded points). Replays only the points already loaded; not a road route."}</p>
      {st !== "idle" && ui.gaps.length ? <p className="mt-1 rounded-lg bg-[#FFFBEB] px-2 py-1 text-[11px] text-[#92400E]">{hiddenChords ? "No line here (GPS gap or a segment without a road match; unmatched lines are hidden)" : "GPS gap — no recorded points"}{ui.gaps.length > 1 || tracks.length > 1 ? ` for ${ui.gaps.join(", ")}` : ""}. The marker waits and jumps to the next drawn point (no movement is drawn across it).</p> : null}
    </div>
  );
}

/** All Days | Day 01 – 10 Dec 2026 | ... Colours come from the day's ordinal in the loaded data (stable when other days are hidden). */
export function DaySelector({ days, value, onChange }: { days: DayInfo[]; value: string | null; onChange: (key: string | null) => void }) {
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-[#2563EB] bg-[#EFF6FF] text-[#102449]" : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#FAFAFB]"}`;
  if (!days.length) return null;
  return (
    <div role="group" aria-label="Day" title={DAY_RULE} className="flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={() => onChange(null)} aria-pressed={value === null} className={chip(value === null)}>All Days</button>
      {days.map((d) => <button key={d.key} type="button" onClick={() => onChange(d.key)} aria-pressed={value === d.key} className={chip(value === d.key)}><span className="size-2.5 rounded-full" style={{ background: d.color }} aria-hidden />{d.label}</button>)}
    </div>
  );
}

/**
 * "Total Travel" = sampled GPS distance of the current scope (straight lines between accepted points). Never road distance and never used
 * for any money. `estimatedRoad` = Estimated Total Travel over the matched road segments of the same scope (shown separately, never
 * merged with the sampled figure); null when the estimated road route is off.
 */
export function TotalTravel({ metres, combined, approximate, estimatedRoad = null }: { metres: number; combined: boolean; approximate?: boolean; estimatedRoad?: { metres: number; complete: boolean; roadPairs: number; movingPairs: number } | null }) {
  const tip = `Sampled GPS distance${combined ? ", combined across selected people" : ""}: straight lines between accepted GPS points. A whole session uses the server's session distance; a single day adds only that day's segments (each segment belongs to the day of its end point) and skips gaps over 30 minutes. Not a road distance; not used for any payment.${approximate ? " Approximate for a single day of a long session (the map line is thinned)." : ""}`;
  return <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#111827]" title={tip}>Total Travel: {(metres / 1000).toFixed(2)} km{approximate ? " (approx.)" : ""}{combined ? <span className="font-normal text-[#6B7280]">· combined across selected people</span> : null}{estimatedRoad ? <span className="font-normal text-[#1D4ED8]" title="Road distance of the segments a road service matched between recorded points. Reconstructed; not used for any payment.">· Estimated Total Travel (road): {(estimatedRoad.metres / 1000).toFixed(2)} km{estimatedRoad.complete ? "" : ` (partial: ${estimatedRoad.roadPairs} of ${estimatedRoad.movingPairs} segments)`}</span> : null}</span>;
}

export const useMapInstance = () => {
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const onMap = useCallback((m: google.maps.Map) => setMap((cur) => (cur === m ? cur : m)), []);
  return [map, onMap] as const;
};
