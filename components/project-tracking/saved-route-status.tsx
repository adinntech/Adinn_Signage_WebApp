"use client";
import type { SessionRoadRoute } from "@/lib/api/recceSessions";
import { gapRows, persistenceLabel, type StatusTone } from "@/lib/route-persistence";

const TONE: Record<StatusTone, string> = { ok: "text-[#047857]", info: "text-[#4B5563]", warn: "text-[#92400E]", error: "text-[#B91C1C]" };

/** Saved Estimated Road Route status + GPS gap details per session of one person's selection (server values only). */
export function SavedRouteStatus({ rows, enabled, loading, failed, fmt }: { rows: { id: string; label: string; answer: SessionRoadRoute | null }[]; enabled: boolean; loading: boolean; failed: boolean; fmt: (iso: string) => string }) {
  return (
    <div className="mt-2 space-y-2 text-xs" aria-label="Saved road route status">
      {rows.map(({ id, label, answer }) => {
        const st = persistenceLabel(answer?.persistence, { enabled, loading, failed });
        const p = answer?.persistence;
        const gaps = gapRows(answer?.gapDetails, fmt);
        return (
          <div key={id} className="rounded-lg border border-[#EEF0F3] p-2">
            <p role="status" className={TONE[st.tone]}><span className="font-medium text-[#111827]">{label}:</span> {st.text}
              {p?.generatedAt ? ` Generated ${fmt(p.generatedAt)}.` : ""}{p?.expiresAt ? ` Kept until ${fmt(p.expiresAt)}.` : ""}</p>
            {answer?.diagnostics?.lateArrivals?.late ? <p className="text-[#4B5563]">{answer.diagnostics.lateArrivals.late} GPS reading(s) reached the server more than 10 minutes after capture (late sync).</p> : null}
            {gaps.length ? (
              <table className="mt-1 w-full text-left">
                <caption className="text-left font-medium text-[#B91C1C]">GPS gaps (red dashed on the map: no recorded location, not a travelled road)</caption>
                <thead><tr className="text-[#6B7280]"><th>Start</th><th>End</th><th>Duration</th><th>Reason</th></tr></thead>
                <tbody>{gaps.map((g) => <tr key={g.key}><td>{g.start}</td><td>{g.end}</td><td>{g.duration}</td><td>{g.reason}</td></tr>)}</tbody>
              </table>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
