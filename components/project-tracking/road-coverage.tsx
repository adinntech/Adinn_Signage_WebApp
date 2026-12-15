"use client";

import { ROAD_DISCLOSURE } from "@/lib/api/recceSessions";
import { REASON_LABEL } from "@/lib/tracking-segment";
import type { scopeCoverage } from "@/lib/tracking-playback";

/**
 * Coverage of the VISIBLE scope (selected sessions and day) in the Estimated Road Route view, with the unmatched pairs by their recorded
 * reason and GPS gaps kept separate. The "Show unmatched GPS lines" switch only changes drawing; it never changes coverage.
 */
export function RoadCoverageNote({ cov, scope, label, assumed, publicTransport, loading, showUnmatched, onShowUnmatched, onView, children }: {
  cov: ReturnType<typeof scopeCoverage>; scope: string; label: string; assumed: boolean; publicTransport: boolean; loading: boolean;
  showUnmatched: boolean; onShowUnmatched: (v: boolean) => void; onView: (v: "clean" | "raw") => void; children?: React.ReactNode;
}) {
  const reasons = Object.entries(cov.reasons).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-1 text-[11px] text-[#6B7280]">
      {!loading && cov.road === 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">
          No estimated road route available for this selection.
          <button type="button" onClick={() => onView("clean")} className="rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[#374151]">Cleaned GPS</button>
          <button type="button" onClick={() => onView("raw")} className="rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[#374151]">Raw GPS</button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span><b className="text-[#374151]">{label}</b> · {scope}: {loading ? "loading…" : `${cov.road} of ${cov.moving} moving segments matched to roads${cov.percent != null ? ` (${cov.percent}%)` : ""}`}{cov.gaps ? ` · ${cov.gaps} GPS Gap${cov.gaps > 1 ? "s" : ""} (not joined)` : ""}{assumed ? " · travel mode not recorded: two-wheeler assumed" : ""}{publicTransport ? " · ordinary roads estimated for public transport (not proof of the vehicle)" : ""}</span>
        <label className="inline-flex items-center gap-1 text-[#374151]"><input type="checkbox" checked={showUnmatched} onChange={(e) => onShowUnmatched(e.target.checked)} />Show unmatched GPS lines (dashed)</label>
      </div>
      {cov.unresolved ? <p>Unmatched ({cov.unresolved}): {reasons.map(([k, n]) => `${REASON_LABEL[k] ?? REASON_LABEL.UNKNOWN} ${n}`).join(" · ")}. Hidden unless “Show unmatched GPS lines” is on; hiding them does not change coverage.</p> : null}
      {children}
      <p>{ROAD_DISCLOSURE}</p>
    </div>
  );
}
