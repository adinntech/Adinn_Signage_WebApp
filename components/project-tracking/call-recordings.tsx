"use client";

import { useState } from "react";
import { AlertTriangle, History, Mic, PhoneCall, Play, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";
import {
  OUTCOME_LABEL,
  recordingLabel,
  useCallAudit,
  useCallSessions,
  useDeleteRecording,
  useRecordingUrl,
  type CallRecordingItem,
  type CallSessionRow,
} from "@/lib/api/callRecordings";
import { cn } from "@/lib/utils";
import { fmtAt } from "./ui";

const TONE = { ok: "bg-[#ECFDF5] text-[#047857]", warn: "bg-[#FFFBEB] text-[#B45309]", bad: "bg-[#FEF2F2] text-[#B91C1C]", muted: "bg-[#F3F4F6] text-[#4B5563]" } as const;
const dur = (s: number | null) => (s == null ? "-" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

/** One recording, fetched through the authorised stream only when the reviewer presses play. Voice summaries are never called recordings. */
function Player({ rec, canPlay }: { rec: CallRecordingItem; canPlay: boolean }) {
  const [on, setOn] = useState(false);
  const { url, failed, loading } = useRecordingUrl(rec.id, on);
  if (rec.deleted) return <p className="text-xs text-[#6B7280]">{rec.label}: erased</p>;
  if (!canPlay) return null;
  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2 py-1 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]">
        <Play className="size-3.5" aria-hidden /> <Mic className="size-3.5 text-[#6B7280]" aria-hidden /> {rec.label} · {dur(rec.durationSeconds)}
      </button>
    );
  }
  if (loading) return <Skeleton className="h-9 w-64 rounded-lg" />;
  if (failed || !url) return <p className="text-xs text-[#B91C1C]">Could not load this audio (it may have been erased).</p>;
  return <audio controls autoPlay src={url} className="h-9 max-w-full" aria-label={rec.label} />;
}

function Audit({ id }: { id: string }) {
  const q = useCallAudit(id, true);
  if (q.isPending) return <Skeleton className="h-16 rounded-lg" />;
  if (q.isError) return <p className="text-xs text-[#B91C1C]">Could not load the history.</p>;
  return (
    <div className="mt-2 grid gap-3 rounded-lg bg-[#F9FAFB] p-3 text-xs sm:grid-cols-2">
      <div>
        <p className="mb-1 font-bold text-[#111827]">Status history</p>
        <ul className="space-y-0.5">
          {q.data.transitions.map((t, i) => (
            <li key={i}>{fmtAt(t.at)} · {t.from ?? "start"} → <b>{t.to}</b> {t.by ? `· ${t.by}` : ""}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="mb-1 font-bold text-[#111827]">Access and changes</p>
        <ul className="space-y-0.5">
          {q.data.events.map((e, i) => (
            <li key={i}>{fmtAt(e.at)} · {e.action.replace(/^CALL_/, "").replaceAll("_", " ").toLowerCase()} {e.by ? `· ${e.by}` : ""}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Session({ s }: { s: CallSessionRow }) {
  const [audit, setAudit] = useState(false);
  const del = useDeleteRecording();
  const st = recordingLabel(s);
  return (
    <li className="rounded-xl border border-[#EEF0F3] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[#111827]">
            {fmtAt(s.callStartedAt)} <span className="font-normal text-[#6B7280]">· {s.phoneMasked}</span>
          </p>
          <p className="text-xs text-[#6B7280]">
            {s.employee.name ?? "-"} · {s.employee.userType === "VENDOR" ? "Vendor" : "In-house"} · {s.project.code} · {s.shop.name ?? "-"} #{s.shop.siteCode}
          </p>
        </div>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[st.tone])}>{st.text}</span>
      </div>
      <p className="mt-1 text-xs text-[#374151]">
        Outcome: <b>{s.outcome ? (OUTCOME_LABEL[s.outcome] ?? s.outcome) : "Not recorded"}</b> · Duration: {dur(s.durationSeconds)}
        {s.reccePermission != null && <> · Recce permission: <b>{s.reccePermission ? "Yes" : "No"}</b></>}
        {s.preferredVisitDate && <> · Preferred visit: {fmtAt(s.preferredVisitDate).split(",").slice(0, 2).join(",")} {s.preferredVisitTime ?? ""}</>}
      </p>
      {s.notes && <p className="whitespace-pre-wrap break-words text-xs text-[#374151]">Notes: {s.notes}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {s.recordings.map((r) => (
          <div key={r.id} className="flex items-center gap-1.5">
            <Player rec={r} canPlay={s.can.play} />
            {!r.deleted && s.can.delete && !r.legalHold && (
              <button
                type="button"
                title="Erase this recording"
                aria-label={`Erase ${r.label}`}
                disabled={del.isPending}
                onClick={() => {
                  const reason = window.prompt("Reason for erasing this recording (min 5 characters)");
                  if (reason && reason.trim().length >= 5) del.mutate({ id: r.id, reason: reason.trim() });
                }}
                className="rounded-lg p-1 text-[#B91C1C] hover:bg-[#FEF2F2]"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            )}
            {r.legalHold && <span className="text-[11px] font-semibold text-[#B45309]">On hold</span>}
          </div>
        ))}
        <button type="button" onClick={() => setAudit((v) => !v)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]">
          <History className="size-3.5" aria-hidden /> {audit ? "Hide history" : "History"}
        </button>
      </div>
      {st.tone === "bad" && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-[#B91C1C]">
          <AlertTriangle className="size-3.5" aria-hidden /> The phone could not upload the audio yet; it retries by itself.
        </p>
      )}
      {del.isError && <p className="mt-1 text-xs text-[#B91C1C]">{del.error instanceof Error ? del.error.message : "Could not erase."}</p>}
      {audit && <Audit id={s.id} />}
    </li>
  );
}

/** Call Recordings of one shop (Recce Tracking shop panel). Hidden for people who may not see recordings. */
export function CallRecordingsCard({ siteId }: { siteId: string }) {
  const q = useCallSessions(siteId);
  if (q.isPending) return <Skeleton className="h-16 rounded-2xl" />;
  if (q.isError) {
    if (q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404)) return null; // no access: show nothing
    return <p className="rounded-2xl border border-[#EEF0F3] bg-white p-4 text-xs text-[#B91C1C]">Could not load the call recordings.</p>;
  }
  const rows = q.data.data;
  if (rows.length === 0) return null;
  return (
    <section className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm" aria-label="Call recordings">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#111827]">
        <PhoneCall className="size-4 text-[#2563EB]" aria-hidden /> Call Recordings <span className="font-normal text-[#6B7280]">({q.data.meta.total})</span>
      </h3>
      <ul className="space-y-2">{rows.map((s) => <Session key={s.id} s={s} />)}</ul>
    </section>
  );
}
