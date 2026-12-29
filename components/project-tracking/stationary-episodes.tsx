"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { Fragment, useState } from "react";
import { useRawObservations } from "@/lib/api/recceSessions";
import { EPISODE_STATE_TEXT, endText, episodeDurationMs, episodesInDay, episodeSyncText, type StationaryEpisode } from "@/lib/stationary-episodes";
import { fmtAt } from "./ui";

const TONE: Record<StationaryEpisode["state"], string> = {
  ACTIVE_STATIONARY: "bg-[#ECFDF5] text-[#047857]", GPS_WEAK: "bg-[#FFFBEB] text-[#B45309]", LOCATION_BLOCKED: "bg-[#FEF2F2] text-[#B91C1C]", ENDED: "bg-[#F1F5F9] text-[#334155]",
};
const at = (d: string | null) => (d ? `${fmtAt(d)} IST` : "—");
const dur = (ms: number | null) => (ms === null ? "—" : ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
const PAGE = 100;

export interface EpisodeSession { id: string; label: string; configVersion: number; episodes: StationaryEpisode[] }

/** The 10-second readings of one stop, asked from the server only when this row is opened. */
function RawReadings({ projectId, sessionId, episode }: { projectId: string; sessionId: string; episode: StationaryEpisode }) {
  const [page, setPage] = useState(1);
  const q = useRawObservations(projectId, sessionId, episode.episodeId, page, PAGE);
  if (!episode.rawReceived) return <p className="px-3 py-2 text-[#6B7280]">No reading has arrived yet. The phone keeps them encrypted and sends them when the person moves on or the session ends.</p>;
  if (q.isLoading) return <p className="px-3 py-2 text-[#6B7280]">Loading readings…</p>;
  if (q.isError || !q.data) return <p className="px-3 py-2 text-[#B91C1C]">Could not load the readings. <button type="button" className="font-medium underline" onClick={() => void q.refetch()}>Try again</button></p>;
  const pages = Math.max(1, Math.ceil(q.data.total / PAGE));
  return (
    <div className="px-3 py-2">
      <div className="max-h-72 overflow-auto rounded-lg border border-[#EEF0F3] bg-white">
        <table className="w-full min-w-[620px]">
          <thead className="sticky top-0 bg-[#F9FAFB]"><tr className="text-left">{["No.", "Captured", "Coordinates", "Accuracy", "Source", "Received"].map((h) => <th key={h} className="px-2 py-1">{h}</th>)}</tr></thead>
          <tbody>{q.data.items.map((r) => (
            <tr key={r.seq} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{r.seq}</td><td className="px-2 py-1">{at(r.at)}</td><td className="px-2 py-1 tabular-nums">{r.lat.toFixed(5)}, {r.lng.toFixed(5)}</td><td className="px-2 py-1">±{Math.round(r.accuracy)} m</td><td className="px-2 py-1">{r.provider === "gps" ? "GPS" : r.provider === "network" ? "Network" : r.provider ?? "—"}</td><td className="px-2 py-1">{at(r.receivedAt)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[#4B5563]">
        <span>{q.data.total} readings · page {page} of {pages}</span>
        <button type="button" className="rounded border border-[#E5E7EB] px-2 py-0.5 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button type="button" className="rounded border border-[#E5E7EB] px-2 py-0.5 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

/** One row per stop of the config v4 sessions in scope. The readings themselves are never drawn on the map. */
export function StationaryEpisodes({ projectId, sessions, day, now, canInspect }: { projectId: string; sessions: EpisodeSession[]; day: string | null; now: string; canInspect: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const v4 = sessions.filter((s) => s.configVersion >= 4);
  if (!v4.length) return null;
  const rows = v4.flatMap((s) => episodesInDay(s.episodes, day).map((e) => ({ s, e, key: `${s.id}:${e.episodeId}` })));
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-[#102449]">Stops (GPS every 10 sec, within {rows[0]?.e.radiusM ?? 25} m)</p>
      {!rows.length ? <p className="text-[#6B7280]">No stop to show yet. A stop appears with its first 10-minute checkpoint, or when the person moves on.</p> : (
        <div className="max-h-[480px] overflow-auto rounded-xl border border-[#EEF0F3]">
          <table className="w-full min-w-[1040px]">
            <thead className="sticky top-0 z-10"><tr className="bg-[#F9FAFB] text-left">{["Person · Session", "Started", "Ended", "Duration", "Status", "Checkpoints", "Last checkpoint", "Last valid GPS", "Readings", "Sync", ""].map((h, i) => <th key={i} className="px-2 py-1.5">{h}</th>)}</tr></thead>
            <tbody>{rows.map(({ s, e, key }) => (
              <Fragment key={key}>
                <tr className="border-t border-[#F3F4F6]">
                  <td className="px-2 py-1.5 font-medium" title={`Stop ${e.episodeId}`}>{s.label}</td>
                  <td className="px-2 py-1.5">{at(e.startedAt)}</td>
                  <td className="px-2 py-1.5">{e.endedAt ? `${at(e.endedAt)} · ${endText(e)}` : endText(e)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{dur(episodeDurationMs(e, now))}</td>
                  <td className="px-2 py-1.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[e.state]}`}>{EPISODE_STATE_TEXT[e.state]}</span></td>
                  <td className="px-2 py-1.5 tabular-nums">{e.checkpointsCaptured} / {e.checkpoints}</td>
                  <td className="px-2 py-1.5">{at(e.lastCheckpointAt)}</td>
                  <td className="px-2 py-1.5">{at(e.lastValidGpsAt)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{e.rawReceived} / {e.rawReported}</td>
                  <td className={`px-2 py-1.5 ${e.sync === "PENDING_SYNC" ? "text-[#B45309]" : "text-[#4B5563]"}`}>{episodeSyncText(e)}</td>
                  <td className="px-2 py-1.5 text-right">{canInspect ? <button type="button" aria-expanded={open === key} aria-label={open === key ? "Hide readings" : "Show readings"} onClick={() => setOpen(open === key ? null : key)} className="rounded p-1 text-[#374151] hover:bg-[#F3F4F6]">{open === key ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}</button> : null}</td>
                </tr>
                {open === key && canInspect ? <tr className="bg-[#FAFBFD]"><td colSpan={11} className="p-0"><RawReadings projectId={projectId} sessionId={s.id} episode={e} /></td></tr> : null}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-[#6B7280]">Readings = received / taken by the phone. Readings at a stop are evidence only: never joined into the route, never counted as travelled distance.</p>
    </div>
  );
}
