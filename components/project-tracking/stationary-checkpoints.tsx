"use client";

import { CHECKPOINT_STATUS_TEXT, checkpointStatus, checkpointSummary, checkpointsInDay, syncText, type StationaryCheckpoint } from "@/lib/stationary-checkpoints";
import { fmtAt } from "./ui";

const TONE: Record<string, string> = {
  CAPTURED: "bg-[#ECFDF5] text-[#047857]", OUTSIDE_RADIUS: "bg-[#FFFBEB] text-[#B45309]", PENDING: "bg-[#EFF6FF] text-[#1D4ED8]",
  GPS_WEAK: "bg-[#FFFBEB] text-[#B45309]", FAILED: "bg-[#FEF2F2] text-[#B91C1C]",
};
const at = (d: string | null) => (d ? `${fmtAt(d)} IST` : "—");

export interface CheckpointSession { id: string; label: string; status: "ACTIVE" | "ENDED"; configVersion: number; radiusM: number; checkpoints: StationaryCheckpoint[] }

/**
 * Stationary checkpoints of the sessions in scope (Route & Travel). One row per 10-minute boundary of a stop; a captured row shows the
 * real reading, a pending / weak / failed row shows no location. Sessions on config v1 / v2 produce none (their rules are unchanged).
 */
export function StationaryCheckpoints({ sessions, day }: { sessions: CheckpointSession[]; day: string | null }) {
  if (!sessions.length) return null;
  const v3 = sessions.filter((s) => s.configVersion >= 3);
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-[#102449]">Stationary checkpoints (every 10 min of a stop)</p>
      {sessions.filter((s) => s.configVersion < 3).map((s) => (
        <p key={s.id} className="text-[#6B7280]">{s.label}: config v{s.configVersion} session — stationary checkpoints are not produced for this session (its original rules are kept; nothing is added afterwards).</p>
      ))}
      {v3.map((s) => {
        const list = checkpointsInDay(s.checkpoints, day);
        const sum = checkpointSummary(list);
        return (
          <div key={s.id} className="rounded-xl border border-[#EEF0F3] bg-white p-2.5">
            <p className="font-semibold text-[#111827]">{s.label} · {s.status === "ACTIVE" ? "Active" : "Ended"} · radius {s.radiusM} m</p>
            <p className="mt-0.5 text-[#4B5563]">Checkpoints {sum.total} · captured {sum.captured} · pending {sum.pending} · failed {sum.failed} · last captured {at(sum.lastCapturedAt)}{sum.lastAccuracy != null ? ` (±${Math.round(sum.lastAccuracy)} m)` : ""}</p>
            {list.length ? (
              <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-[#EEF0F3]">
                <table className="w-full min-w-[760px]">
                  <thead><tr className="bg-[#F9FAFB] text-left">{["Checkpoint", "Scheduled time", "Captured time", "Accuracy", "Distance from anchor", "Status", "Sync"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
                  <tbody>{list.map((c) => {
                    const st = checkpointStatus(c);
                    const captured = c.status === "CAPTURED";
                    return (
                      <tr key={`${c.episodeId}:${c.checkpointSeq}`} className="border-t border-[#F3F4F6]">
                        <td className="px-2 py-1">#{c.checkpointSeq}</td>
                        <td className="px-2 py-1">{at(c.scheduledAt)}</td>
                        <td className="px-2 py-1">{captured ? at(c.capturedAt) : "No valid GPS reading"}</td>
                        <td className="px-2 py-1">{captured && c.accuracy != null ? `±${Math.round(c.accuracy)} m` : "—"}</td>
                        <td className="px-2 py-1">{!captured ? "—" : c.distanceFromAnchorM == null ? "Anchor" : `${c.distanceFromAnchorM} m`}</td>
                        <td className="px-2 py-1"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[st]}`}>{CHECKPOINT_STATUS_TEXT[st]}</span></td>
                        <td className="px-2 py-1">{syncText(c)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            ) : <p className="mt-1 text-[#6B7280]">No checkpoint yet. The first one is due 10 minutes after a stop is confirmed.</p>}
          </div>
        );
      })}
      <p className="text-[11px] text-[#6B7280]">A checkpoint is a real GPS reading the phone took at each 10-minute boundary of a confirmed stop (accuracy ≤ 50 m). Pending / GPS Weak / Failed rows have no location: nothing is reused or invented. Checkpoints are never joined into the route and never counted as travelled distance. Distance from anchor = metres from the stop&apos;s first captured checkpoint.</p>
    </div>
  );
}
