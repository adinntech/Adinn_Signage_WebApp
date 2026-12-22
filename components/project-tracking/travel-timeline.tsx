"use client";

import { manualNote, timelineSourceText } from "@/lib/tracking-dashboard";
import { X } from "lucide-react";
import type { StationaryEpisode, TimelineInterval, TrackAnalysis } from "@/lib/api/recceSessions";
import { dayKeyIST, haversineM, intervalsInScope, timelineTotals } from "@/lib/tracking-playback";
import type { MapStationary } from "./tracking-map";
import { fmtAt } from "./ui";

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
const dur = (ms: number) => (ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
const STAY_COLOR = "#475569";

/** One analysed session as the timeline / stationary views need it. */
export interface AnalysedSession {
  id: string; label: string; personName: string; analysis: TrackAnalysis;
  /** Phase 3e (optional): capture mode of the session (null / absent = not reported) and its manual Current Location captures. */
  captureMode?: "INTERVAL" | "MOTION" | null; manualPoints?: number;
}
export interface StayVisit { session: AnalysedSession; episode: StationaryEpisode }
export interface StayGroup { id: string; lat: number; lng: number; radiusM: number; visits: StayVisit[] }

/** Episodes inside the scope (a day = the episode touches that IST day). */
const episodesInScope = (a: TrackAnalysis, day: string | null) => intervalsInScope(a.episodes, day);

/**
 * Groups stationary episodes whose centres are within the detection radius of the group's first centre, so repeated visits to the
 * same place show one marker that lists every visit. Grouping is visual only: every episode stays its own record.
 */
export function stayGroups(sessions: AnalysedSession[], day: string | null): StayGroup[] {
  const groups: StayGroup[] = [];
  const all = sessions.flatMap((s) => episodesInScope(s.analysis, day).map((e) => ({ session: s, episode: e })));
  all.sort((a, b) => a.episode.from.localeCompare(b.episode.from));
  for (const v of all) {
    const g = groups.find((x) => haversineM(x, v.episode.center) <= Math.max(x.radiusM, v.episode.radiusM));
    if (g) g.visits.push(v);
    else groups.push({ id: v.episode.id, lat: v.episode.center.lat, lng: v.episode.center.lng, radiusM: v.episode.radiusM, visits: [v] });
  }
  return groups;
}
export const stayMarkers = (groups: StayGroup[]): MapStationary[] => groups.map((g) => {
  const total = g.visits.reduce((n, v) => n + v.episode.durationMs, 0);
  return { id: g.id, lat: g.lat, lng: g.lng, radiusM: g.radiusM, color: STAY_COLOR, label: g.visits.length > 1 ? String(g.visits.length) : "P", title: `Stationary location · ${g.visits.length} visit(s) · ${dur(total)}` };
});

/** Card shown when a stationary marker is clicked: every visit at that place, each with its own observed facts. */
export function StayCard({ group, onClose }: { group: StayGroup; onClose: () => void }) {
  return (
    <div className="max-h-[440px] overflow-auto rounded-2xl border border-[#E5E7EB] bg-white p-3 text-xs shadow-lg">
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#111827]">Stationary location · {group.visits.length} visit{group.visits.length > 1 ? "s" : ""}</p>
          <p className="text-[#6B7280]">{group.lat.toFixed(6)}, {group.lng.toFixed(6)}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]"><X className="size-4" aria-hidden /></button>
      </div>
      <ul className="space-y-2">
        {group.visits.map(({ session, episode: e }) => (
          <li key={e.id} className="rounded-xl border border-[#EEF0F3] p-2">
            <p className="font-semibold text-[#111827]">{session.label}</p>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[#374151]">
              <dt className="text-[#6B7280]">Person</dt><dd>{session.personName}</dd>
              <dt className="text-[#6B7280]">Session ID</dt><dd className="break-all">{session.id}</dd>
              <dt className="text-[#6B7280]">Episode</dt><dd className="break-all">#{e.seq} · {e.id}</dd>
              <dt className="text-[#6B7280]">Date</dt><dd>{dayKeyIST(e.from)}{dayKeyIST(e.to) !== dayKeyIST(e.from) ? ` → ${dayKeyIST(e.to)}` : ""}</dd>
              <dt className="text-[#6B7280]">First observed</dt><dd>{fmtAt(e.from)}</dd>
              <dt className="text-[#6B7280]">Last observed</dt><dd>{fmtAt(e.to)}</dd>
              <dt className="text-[#6B7280]">Observed duration</dt><dd>{dur(e.durationMs)}</dd>
              <dt className="text-[#6B7280]">GPS samples</dt><dd>{e.points}{e.outliers ? ` (+${e.outliers} single outlier${e.outliers > 1 ? "s" : ""} left out)` : ""}</dd>
              <dt className="text-[#6B7280]">Detection radius</dt><dd>{e.radiusM} m (largest spread {Math.round(e.maxSpreadM)} m)</dd>
              <dt className="text-[#6B7280]">Accuracy range</dt><dd>±{Math.round(e.accuracyM.min)} – ±{Math.round(e.accuracyM.max)} m</dd>
              <dt className="text-[#6B7280]">Centre</dt><dd>{e.center.lat.toFixed(6)}, {e.center.lng.toFixed(6)}</dd>
              <dt className="text-[#6B7280]">Confidence</dt><dd>{e.points >= 4 && e.accuracyM.max <= 20 ? "High" : e.points >= 3 ? "Medium" : "Low"} (from sample count and accuracy)</dd>
            </dl>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-[#9CA3AF]">Times are the first and last GPS samples seen here (every 10 min), not exact arrival or departure. Stationary is a location classification only: it does not mean the person was not working, and it is never used for payment.</p>
    </div>
  );
}

const KIND: Record<TimelineInterval["kind"], { label: string; color: string }> = {
  TRAVEL: { label: "Travel", color: "#2563EB" }, STATIONARY: { label: "Stationary", color: "#475569" }, UNKNOWN: { label: "Unknown / GPS gap", color: "#D97706" },
};
const UNKNOWN_REASON = { GPS_GAP: "no GPS for more than the gap limit", NO_GPS_AFTER_START: "no GPS yet after Start", NO_GPS_BEFORE_END: "no GPS before End" } as const;

/** A clicked timeline row: the session and the interval (the map highlights it). */
export interface PickedInterval { sessionId: string; key: string; iv: TimelineInterval }
export const intervalKey = (sessionId: string, iv: TimelineInterval) => `${sessionId}|${iv.kind}|${iv.from}`;

/** Points of a travel interval on the drawn path (for the highlight); a stationary interval = its episode centre. */
export function intervalPoints(a: TrackAnalysis, iv: TimelineInterval): { lat: number; lng: number; at: string; accuracy: number }[] {
  if (iv.kind === "STATIONARY") { const e = a.episodes.find((x) => x.id === iv.episodeId); return e ? [{ ...e.center, at: e.from, accuracy: 0 }] : []; }
  if (iv.kind === "UNKNOWN") return []; // nothing was observed: nothing to highlight
  const from = Date.parse(iv.from), to = Date.parse(iv.to);
  return a.path.filter((p) => { const t = Date.parse(p.at); return t >= from && t <= to; });
}

/** Summary metrics + chronological Travel / Stationary / Unknown timeline for the sessions in scope (derived on the server). */
export function TravelTimeline({ sessions, day, picked, onPick }: { sessions: AnalysedSession[]; day: string | null; picked?: string | null; onPick?: (p: PickedInterval | null) => void }) {
  if (!sessions.length) return <p className="text-[#6B7280]">No GPS timeline for this selection.</p>;
  let travelMs = 0, stationaryMs = 0, unknownMs = 0, travelM = 0, episodes = 0;
  for (const s of sessions) {
    const t = timelineTotals(s.analysis.intervals, day);
    travelMs += t.travelMs; stationaryMs += t.stationaryMs; unknownMs += t.unknownMs; travelM += t.travelM;
    episodes += episodesInScope(s.analysis, day).length;
  }
  const rules = sessions[0]!.analysis.rules;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {[["Total Travel Distance", km(travelM)], ["Estimated Travel Time", dur(travelMs)], ["Stationary Time", dur(stationaryMs)], ["Unknown / GPS Gap Time", dur(unknownMs)], ["Stationary episodes", String(episodes)]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-[#EEF0F3] bg-white p-2.5"><p className="text-[11px] text-[#6B7280]">{k}</p><p className="text-base font-bold tabular-nums text-[#111827]">{v}</p></div>
        ))}
      </div>
      <p className="text-[11px] text-[#6B7280]">{timelineSourceText(sessions)} counts as stationary when at least 2 samples stay within {rules.radiusM} m (accuracy ≤ {rules.maxAccuracyM} m); it ends after {rules.exitConfirmation} samples outside; a single sample outside that comes back is treated as GPS jitter. A gap over {rules.maxGapMin} min is Unknown (never counted as travel or stationary). Travel distance is the straight line between samples. Estimates only, never used for payment.{manualNote(sessions)}{onPick ? " Click a Travel or Stationary row to highlight it on the map." : ""}</p>
      <div className="max-h-80 overflow-auto rounded-xl border border-[#EEF0F3]">
        <table className="w-full min-w-[720px]">
          <thead><tr className="bg-[#F9FAFB] text-left">{[...(sessions.length > 1 ? ["Session"] : []), "Type", "From", "To", "Duration", "Details"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
          <tbody>{sessions.flatMap((s) => intervalsInScope(s.analysis.intervals, day).map((iv, i) => {
            const ep = iv.kind === "STATIONARY" ? s.analysis.episodes.find((e) => e.id === iv.episodeId) : null;
            const k = intervalKey(s.id, iv);
            const on = picked === k;
            const pickable = !!onPick && iv.kind !== "UNKNOWN";
            const pick = () => onPick?.(on ? null : { sessionId: s.id, key: k, iv });
            return (
              <tr key={`${s.id}-${i}`} className={`border-t border-[#F3F4F6] ${on ? "bg-[#FEF9C3]" : pickable ? "cursor-pointer hover:bg-[#F9FAFB]" : ""}`} onClick={pickable ? pick : undefined} onKeyDown={pickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } } : undefined} tabIndex={pickable ? 0 : undefined} aria-selected={pickable ? on : undefined} title={pickable ? "Show on the map" : undefined}>
                {sessions.length > 1 ? <td className="px-2 py-1">{s.label}</td> : null}
                <td className="px-2 py-1"><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: KIND[iv.kind].color }} aria-hidden />{KIND[iv.kind].label}</span></td>
                <td className="px-2 py-1">{fmtAt(iv.from)}</td><td className="px-2 py-1">{fmtAt(iv.to)}</td><td className="px-2 py-1">{dur(iv.durationMs)}</td>
                <td className="px-2 py-1">{iv.kind === "TRAVEL" ? `${km(iv.distanceM)} · ${iv.points} sample(s)` : iv.kind === "STATIONARY" ? (ep ? `${ep.points} sample(s) within ${ep.radiusM} m · ${ep.center.lat.toFixed(5)}, ${ep.center.lng.toFixed(5)}` : "-") : UNKNOWN_REASON[iv.reason]}</td>
              </tr>
            );
          }))}</tbody>
        </table>
      </div>
    </div>
  );
}

