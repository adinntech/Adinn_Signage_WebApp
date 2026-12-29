"use client";

import { manualNote, timelineSourceText } from "@/lib/tracking-dashboard";
import { X } from "lucide-react";
import type { StationaryEpisode, TimelineInterval, TrackAnalysis } from "@/lib/api/recceSessions";
import { dayKeyIST, haversineM, intervalsInScope, timelineTotals } from "@/lib/tracking-playback";
import { periodTotals } from "@/lib/stationary-checkpoints";
import type { CapturePeriod } from "@/lib/api/recceSessions";
import type { MapStationary } from "./tracking-map";
import { fmtAt } from "./ui";
import { placeBasis, placeLabel, placeLetter } from "@/lib/tracking-places";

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
  const place = g.visits[0]?.episode.place;
  return { id: g.id, lat: g.lat, lng: g.lng, radiusM: g.radiusM, color: STAY_COLOR, label: g.visits.length > 1 ? String(g.visits.length) : placeLetter(place), title: `${placeLabel(place)} · ${g.visits.length} visit(s) · ${dur(total)}` };
});

/** Card shown when a stationary marker is clicked: every visit at that place, each with its own observed facts. */
export function StayCard({ group, onClose }: { group: StayGroup; onClose: () => void }) {
  return (
    <div className="max-h-[440px] overflow-auto rounded-2xl border border-[#E5E7EB] bg-white p-3 text-xs shadow-lg">
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#111827]">{placeLabel(group.visits[0]?.episode.place)} · {group.visits.length} visit{group.visits.length > 1 ? "s" : ""}</p>
          <p className="text-[#6B7280]">{group.lat.toFixed(6)}, {group.lng.toFixed(6)}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]"><X className="size-4" aria-hidden /></button>
      </div>
      <ul className="space-y-2">
        {group.visits.map(({ session, episode: e }) => (
          <li key={e.id} className="rounded-xl border border-[#EEF0F3] p-2">
            <p className="font-semibold text-[#111827]">{session.label}</p>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[#374151]">
              <dt className="text-[#6B7280]">Place</dt><dd>{placeLabel(e.place)}{placeBasis(e.place) ? <span className="block text-[#6B7280]">{placeBasis(e.place)}</span> : null}</dd>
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

/**
 * Summary metrics of the sessions in scope (derived on the server). The per-interval Type / From / To / Duration / Details table was
 * replaced by Session Capture (Period View, `session-periods.tsx`), which also carries the map highlight.
 */
export function TravelTimeline({ sessions, day, periodSessions, checkpoints, pendingRaw }: {
  sessions: AnalysedSession[]; day: string | null;
  /** Same sessions as Period View: when every one has periods, the times come from them (one source, no double counting). */
  periodSessions?: { periods?: CapturePeriod[] }[];
  /** Captured / total stationary checkpoints in scope (config v3); undefined = not shown. */
  checkpoints?: { captured: number; total: number };
  /** Stop readings still on the phone (config v4); undefined = not shown. */
  pendingRaw?: number;
}) {
  if (!sessions.length) return <p className="text-[#6B7280]">No GPS timeline for this selection.</p>;
  let travelMs = 0, stationaryMs = 0, unknownMs = 0, travelM = 0, episodes = 0;
  for (const s of sessions) {
    const t = timelineTotals(s.analysis.intervals, day);
    travelMs += t.travelMs; stationaryMs += t.stationaryMs; unknownMs += t.unknownMs; travelM += t.travelM;
    episodes += episodesInScope(s.analysis, day).length;
  }
  // Stationary / movement / unknown time = Period View's state-based calculation (the same numbers as that table). Distance stays GPS.
  const statePeriods = !!periodSessions?.length && periodSessions.every((p) => p.periods);
  let current = 0, completed = 0;
  if (statePeriods) {
    travelMs = 0; stationaryMs = 0; unknownMs = 0; episodes = 0;
    for (const p of periodSessions!) {
      const t = periodTotals(p.periods!, day);
      travelMs += t.movementMs; stationaryMs += t.stationaryMs; unknownMs += t.unknownMs; episodes += t.episodes;
      current += t.currentStationaryMs; completed += t.completedStationaryMs;
    }
  }
  const rules = sessions[0]!.analysis.rules;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {[["Total Travel Distance", km(travelM)], ["Estimated Travel Time", dur(travelMs)], ["Stationary Time", dur(stationaryMs)], ["Unknown / GPS Gap Time", dur(unknownMs)], ["Stationary episodes", String(episodes)], ...(checkpoints ? [["Stationary Checkpoints", `${checkpoints.captured} / ${checkpoints.total}`]] : []), ...(pendingRaw !== undefined ? [["Pending Stationary Raw Sync", String(pendingRaw)]] : [])].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-[#EEF0F3] bg-white p-2.5"><p className="text-[11px] text-[#6B7280]">{k}</p><p className="text-base font-bold tabular-nums text-[#111827]">{v}</p></div>
        ))}
      </div>
      {statePeriods ? <p className="text-[11px] text-[#4B5563]">Times follow Session Capture (Period View): current stop {dur(current)} · completed stops {dur(completed)} · total {dur(stationaryMs)}. State-based duration from the phone&apos;s confirmed states, not GPS location evidence{checkpoints ? `; GPS-confirmed: ${checkpoints.captured} captured checkpoint(s)` : ""}.</p> : null}
      <p className="text-[11px] text-[#6B7280]">{timelineSourceText(sessions)} counts as stationary when at least 2 samples stay within {rules.radiusM} m (accuracy ≤ {rules.maxAccuracyM} m); it ends after {rules.exitConfirmation} samples outside; a single sample outside that comes back is treated as GPS jitter. A gap over {rules.maxGapMin} min is Unknown (never counted as travel or stationary). Travel distance is the straight line between samples. Estimates only, never used for payment.{manualNote(sessions)}</p>
    </div>
  );
}

