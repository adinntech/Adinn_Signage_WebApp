"use client";

import { X } from "lucide-react";
import type { SegmentDetails } from "@/lib/tracking-segment";
import { ROAD_SEGMENT_DISCLOSURE } from "@/lib/api/recceSessions";

const t = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const dur = (ms: number) => (ms < 60_000 ? "< 1 min" : `${Math.round(ms / 60_000)} min`);
const dist = (m: number | null) => (m == null ? "Not available" : m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m} m`);

/** Compact popup for one clicked route segment (one card, updated by the next click; closing never touches the map). */
export function SegmentCard({ d, onClose }: { d: SegmentDetails; onClose: () => void }) {
  const rows: [string, string][] = [
    ["Time", `${t(d.from)} → ${t(d.to)} (${dur(d.durationMs)})`],
    ["Type", d.type], ["Mode", d.mode], ["Basis", d.basis],
    ["GPS accuracy", `start ${d.startAccuracyM ?? "?"} m · end ${d.endAccuracyM ?? "?"} m`],
    ["Estimated road distance", dist(d.roadM)], ["Straight-line distance", dist(d.straightM)],
    ["Route", d.availability],
    ...(d.confidence ? ([["Confidence", d.confidence]] as [string, string][]) : []),
    ...(d.snap ? ([["Snap to recorded point", d.snap]] as [string, string][]) : []),
  ];
  return (
    <div role="dialog" aria-label="Route segment details" className="rounded-xl border border-[#E5E7EB] bg-white p-3 text-xs shadow-lg" style={{ borderTop: `4px solid ${d.dayColor}` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="truncate font-semibold text-[#111827]">{d.person}</p><p className="truncate text-[#6B7280]">{d.session}</p><p className="text-[#374151]"><span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: d.dayColor }} aria-hidden />{d.dayLabel} · {d.date}</p></div>
        <button type="button" onClick={onClose} aria-label="Close segment details" className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]"><X className="size-4" /></button>
      </div>
      <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-2 gap-y-1">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-[#6B7280]">{k}</dt><dd className="text-[#111827]">{v}</dd></div>)}</dl>
      <p className="mt-2 text-[10px] text-[#6B7280]">{ROAD_SEGMENT_DISCLOSURE}</p>
    </div>
  );
}
