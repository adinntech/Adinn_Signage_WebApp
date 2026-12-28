"use client";

import { ChevronDown, ChevronUp, CircleHelp, Navigation, Pause } from "lucide-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import type { CapturePeriod, CapturePeriodBasis, CapturePeriodKind, TimelineInterval } from "@/lib/api/recceSessions";
import { bucketPoints, periodDuration, periodKey, periodsInDay, unknownReasonText } from "@/lib/capture-periods";
import type { PickedInterval } from "./travel-timeline";
import { intervalKey } from "./travel-timeline";
import { fmtAt } from "./ui";

/** One loaded GPS point as both tracking screens have it (accepted points only; quality / sync when the server sends them). */
export interface CapturePoint { at: string; lat: number; lng: number; accuracy: number; quality?: "PREFERRED" | "ACCEPTABLE" | "LOW" | null; sync?: "ON_TIME" | "DELAYED" }
export interface CaptureSession {
  id: string; label: string;
  periods?: CapturePeriod[]; periodBasis?: CapturePeriodBasis;
  points: CapturePoint[];
  /** Full accepted count on the server (loaded `points` may be thinned for long sessions). */
  totalPoints?: number;
  /** Timeline intervals, so a GPS_TIMELINE period can still highlight its stretch on the map. */
  intervals?: TimelineInterval[];
}

const KIND: Record<CapturePeriodKind, { label: string; color: string; bg: string; Icon: typeof Pause }> = {
  STATIONARY: { label: "Stationary", color: "#334155", bg: "#F1F5F9", Icon: Pause },
  MOVEMENT: { label: "Movement", color: "#047857", bg: "#ECFDF5", Icon: Navigation },
  UNKNOWN: { label: "Unknown", color: "#B45309", bg: "#FFFBEB", Icon: CircleHelp },
};
const QUALITY = { PREFERRED: "Preferred", ACCEPTABLE: "Acceptable", LOW: "Low accuracy" } as const;
const SHOWN = 200; // points listed per expanded period before "Show more"

/** Buckets per (points array, periods array): the arrays come from the query cache, so a re-render or an expand reuses them. */
const bucketCache = new WeakMap<CapturePoint[], { periods: CapturePeriod[]; buckets: CapturePoint[][] }>();
function bucketsOf(points: CapturePoint[], periods: CapturePeriod[]) {
  const hit = bucketCache.get(points);
  if (hit && hit.periods === periods) return hit.buckets;
  const buckets = bucketPoints(periods, points);
  bucketCache.set(points, { periods, buckets });
  return buckets;
}

function Badge({ kind }: { kind: CapturePeriodKind }) {
  const k = KIND[kind];
  return <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold" style={{ color: k.color, background: k.bg }}><k.Icon className="size-3.5" aria-hidden />{k.label}</span>;
}

/** The timeline interval behind a GPS_TIMELINE period (same start, same kind), for the existing map highlight. */
function intervalOf(s: CaptureSession, p: CapturePeriod): TimelineInterval | null {
  if (s.periodBasis !== "GPS_TIMELINE" || p.kind === "UNKNOWN" || !s.intervals) return null;
  const kind = p.kind === "MOVEMENT" ? "TRAVEL" : "STATIONARY";
  return s.intervals.find((iv) => iv.kind === kind && iv.from === p.from) ?? null;
}

function PeriodPoints({ points, period, thinned }: { points: CapturePoint[]; period: CapturePeriod; thinned: boolean }) {
  const [all, setAll] = useState(false);
  if (!points.length) {
    return <p className="px-3 py-2 text-xs text-[#6B7280]">{period.points ? "These points are not in the loaded sample of this long session (they are counted, not drawn)." : period.kind === "UNKNOWN" ? "No accepted GPS point in this period: nothing was recorded, so nothing is shown." : "No accepted GPS point in this period. A still phone in movement-based tracking records no new point; its state comes from status notes."}</p>;
  }
  const list = all ? points : points.slice(0, SHOWN);
  return (
    <div className="px-3 py-2">
      <table className="w-full min-w-[640px] text-xs">
        <thead><tr className="text-left text-[#6B7280]">{["Captured (IST)", "Coordinates", "Accuracy", "Quality", "Sync"].map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr></thead>
        <tbody>{list.map((p, i) => (
          <tr key={`${p.at}-${i}`} className="border-t border-[#EEF0F3]">
            <td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1 tabular-nums">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</td>
            <td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{p.quality ? QUALITY[p.quality] : "-"}</td>
            <td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : p.sync === "ON_TIME" ? "On time" : "-"}</td>
          </tr>
        ))}</tbody>
      </table>
      {points.length > SHOWN ? <button type="button" onClick={() => setAll(!all)} className="mt-1 text-xs font-medium text-[#2563EB] hover:underline">{all ? "Show fewer" : `Show all ${points.length} points`}</button> : null}
      {thinned ? <p className="mt-1 text-[11px] text-[#9CA3AF]">Long session: {points.length} of {period.points} points of this period are in the loaded sample.</p> : null}
    </div>
  );
}

/**
 * Session Capture: Period View (Stationary / Movement / Unknown periods from the server, one row each, expandable to that period's
 * GPS points) and Point View (the existing point table, passed in unchanged). Sessions are listed one after another, never merged.
 */
export function SessionCapture({ sessions, day, pointView, picked, onPick }: { sessions: CaptureSession[]; day: string | null; pointView: ReactNode; picked?: string | null; onPick?: (p: PickedInterval | null) => void }) {
  const [view, setView] = useState<"period" | "point">("period");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  // Bucketing once per data change (not per expand): expanding never refetches and never re-walks the points.
  const rows = useMemo(() => sessions.map((s) => {
    const periods = s.periods ?? [];
    const buckets = bucketsOf(s.points, periods);
    const scoped = new Set(periodsInDay(periods, day));
    return { s, items: periods.map((p, i) => ({ p, pts: buckets[i]! })).filter((x) => scoped.has(x.p)) };
  }), [sessions, day]);
  const toggle = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const missing = sessions.some((s) => !s.periods);
  const multi = sessions.length > 1;
  const motion = sessions.some((s) => s.periodBasis === "MOTION_STATE");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-[#111827]">Session Capture ({view === "period" ? "Period View" : "Point View"})</h3>
        <div role="tablist" aria-label="Capture view" className="ml-auto flex gap-1">
          {([["period", "Period View"], ["point", "Point View"]] as const).map(([k, l]) => (
            <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} className={`rounded-lg px-3 py-1 text-xs font-medium ${view === k ? "bg-[#102449] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{l}</button>
          ))}
        </div>
      </div>
      {view === "point" ? pointView : !sessions.length ? <p className="text-[#6B7280]">No sessions in this selection.</p> : missing && rows.every((r) => !r.items.length) ? (
        <p className="rounded-lg bg-[#F9FAFB] p-3 text-[#6B7280]">Period data is not available from this server version. Use Point View.</p>
      ) : (
        <div className="max-h-[480px] overflow-auto rounded-xl border border-[#EEF0F3]">
          <table className="w-full min-w-[760px]">
            <thead className="sticky top-0 z-10"><tr className="bg-[#F9FAFB] text-left">{["#", "Type", "From (IST)", "To (IST)", "Duration", "Captured Points", ""].map((h, i) => <th key={i} className="px-2 py-1.5">{h}</th>)}</tr></thead>
            <tbody>{rows.map(({ s, items }) => (
              <Fragment key={s.id}>
                {multi ? <tr className="bg-[#F4F7FC]"><td colSpan={7} className="px-2 py-1.5 font-semibold text-[#102449]">{s.label}{s.periodBasis === "GPS_TIMELINE" ? <span className="ml-2 font-normal text-[#6B7280]">· from GPS samples</span> : null}</td></tr> : null}
                {!items.length ? <tr><td colSpan={7} className="px-2 py-2 text-[#6B7280]">{s.periods ? "No period in this selection." : "Period data not available for this session."}</td></tr> : items.map(({ p, pts }) => {
                  const k = periodKey(s.id, p);
                  const isOpen = open.has(k);
                  const iv = intervalOf(s, p);
                  const mapKey = iv ? intervalKey(s.id, iv) : null;
                  const on = !!mapKey && picked === mapKey;
                  return (
                    <Fragment key={k}>
                      <tr className={`border-t border-[#F3F4F6] ${on ? "bg-[#FEF9C3]" : ""}`}>
                        <td className="px-2 py-1.5 tabular-nums text-[#6B7280]">{p.seq}</td>
                        <td className="px-2 py-1.5"><Badge kind={p.kind} />{p.kind === "UNKNOWN" ? <span className="ml-2 text-[11px] text-[#92400E]">{unknownReasonText(p.reason)}</span> : null}</td>
                        <td className="px-2 py-1.5">{fmtAt(p.from)}</td>
                        <td className="px-2 py-1.5">{p.to ? fmtAt(p.to) : <span className="font-medium text-[#047857]">Ongoing</span>}</td>
                        <td className="px-2 py-1.5 tabular-nums">{periodDuration(p.durationMs)}{p.open ? <span className="text-[#6B7280]"> so far</span> : null}</td>
                        <td className="px-2 py-1.5 tabular-nums">{p.points} point{p.points === 1 ? "" : "s"}</td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          {iv && onPick ? <button type="button" onClick={() => onPick(on ? null : { sessionId: s.id, key: mapKey!, iv })} className="mr-2 text-xs font-medium text-[#2563EB] hover:underline" aria-pressed={on}>{on ? "Hide on map" : "Show on map"}</button> : null}
                          <button type="button" onClick={() => toggle(k)} aria-expanded={isOpen} aria-label={isOpen ? "Hide points" : "Show points"} className="rounded p-1 text-[#374151] hover:bg-[#F3F4F6]">{isOpen ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}</button>
                        </td>
                      </tr>
                      {isOpen ? <tr className="bg-[#FAFBFD]"><td colSpan={7} className="p-0"><p className="px-3 pt-2 text-xs font-semibold text-[#111827]">Captured points · {KIND[p.kind].label} ({p.points})</p><PeriodPoints points={pts} period={p} thinned={pts.length < p.points} /></td></tr> : null}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
      {view === "period" ? (
        <p className="text-[11px] text-[#6B7280]">
          {motion ? "Movement-based sessions: periods follow the phone's confirmed states (stationary after 25 m held for 2 min, so a stay starts when it was confirmed; movement after a validated departure: 50 m on config v1 sessions, 25 m plus a 10 m margin on v2 / v3 sessions, exactly 25 m on v4 sessions). " : ""}
          Other sessions use the GPS samples (the same rules as above). A gap without any GPS or status is Unknown, never stationary or movement. Captured Points = accepted GPS points in that period; status heartbeats are never counted as points.
        </p>
      ) : null}
    </div>
  );
}
