"use client";

import { Button } from "@/components/ui/button";
import { ROAD_DISCLOSURE, roadLabel, type RoadScopeState } from "@/lib/api/recceSessions";
import { ROAD_MAX_SESSIONS } from "@/lib/road-scope";
import { REASON_LABEL } from "@/lib/tracking-segment";
import type { scopeCoverage } from "@/lib/tracking-playback";

const n = (v: number, one: string) => `${v} ${one}${v === 1 ? "" : "s"}`;

/**
 * Estimated Road Route of the VISIBLE scope (selected sessions and day): load button with the dry-run upper bound, then honest coverage.
 * "Not loaded for this selection" and "Loaded, no road match" are different states. The "Show unmatched GPS lines" switch only changes
 * drawing; it never changes coverage and never sends a request.
 */
export function RoadCoverageNote({ road, cov, scope, outdated, showUnmatched, onShowUnmatched, onView }: {
  road: RoadScopeState; cov: ReturnType<typeof scopeCoverage>; scope: string; outdated: boolean;
  showUnmatched: boolean; onShowUnmatched: (v: boolean) => void; onView: (v: "clean" | "raw") => void;
}) {
  const answers = [...road.data.values()];
  const basis = (k: "ASSUMED" | "PUBLIC_TRANSPORT_ESTIMATE") => answers.some((r) => (r.coverage?.roadByBasis?.[k] ?? 0) > 0);
  const issues = [...new Set(answers.flatMap((r) => (r.issue ? [r.issue] : [])))];
  const missing = road.asked - road.loaded;
  const busy = road.loading;
  const { plan } = road;
  const views = (
    <>
      <button type="button" onClick={() => onView("clean")} className="rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[#374151]">Cleaned GPS</button>
      <button type="button" onClick={() => onView("raw")} className="rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[#374151]">Raw GPS</button>
    </>
  );
  const skipped = [
    cov.notAttempted.cap ? `${cov.notAttempted.cap} over the limit of one load` : "", cov.notAttempted.budget ? `${cov.notAttempted.budget} daily budget used up` : "",
    cov.notAttempted.stopped ? `${cov.notAttempted.stopped} stopped after a service failure` : "", cov.notAttempted.noBasis ? `${cov.notAttempted.noBasis} no travel basis` : "",
  ].filter(Boolean);
  const failed = Object.entries(cov.failed).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-1 text-[11px] text-[#6B7280]">
      {missing > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#EFF6FF] p-2 text-xs text-[#1E3A8A]">
          <span><b>Not loaded for this selection</b> · {scope}{road.loaded ? ` (${missing} of ${road.asked} sessions)` : ""}. Unmatched GPS lines are hidden; switch them on below (dashed sampled GPS), or view the recorded samples:</span>{views}
          {plan.failed ? <span className="text-[#B91C1C]">The request estimate is not available; please reopen this view.</span>
            : !plan.ready ? <span>Estimating requests…</span>
            : plan.windows === 0 ? <span>No road to estimate: no moving GPS segment here{plan.gaps ? ` (${n(plan.gaps, "GPS gap")}, never joined)` : ""}.</span>
            : <>
                <span>{n(plan.eligible, "moving segment")}, {n(plan.gaps, "GPS gap")}. One load sends at most <b>{n(plan.upperBound, "Google Routes request")}</b>{plan.upperBound < plan.windows ? ` of the ${plan.windows} needed` : ""} (limit {plan.buildCap} per session per load, {plan.remainingToday} left today).</span>
                <Button size="sm" loading={busy} disabled={busy || plan.upperBound === 0} onClick={() => void road.load()}>Load estimated road route</Button>
              </>}
          {road.failed && !busy ? <span className="text-[#B91C1C]">The road route could not be loaded.</span> : null}
        </div>
      ) : null}
      {/* Drawing only: never sends a request and never changes coverage. */}
      <label className="inline-flex items-center gap-1 text-[#374151]"><input type="checkbox" checked={showUnmatched} onChange={(e) => onShowUnmatched(e.target.checked)} />Show unmatched GPS lines (dashed)</label>
      {road.overLimit > 0 ? <p className="text-[#B45309]">Only the first {ROAD_MAX_SESSIONS} visible sessions can be estimated; {n(road.overLimit, "session")} stay sampled GPS and are not counted below. Choose one session to estimate it.</p> : null}
      {road.loaded > 0 ? (
        <>
          {!busy && cov.road === 0 && cov.moving > 0 ? <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">Loaded, no road match: no estimated road route available for this selection.{views}</div> : null}
          {!busy && cov.moving === 0 ? <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F9FAFB] p-2 text-xs">Loaded: no moving GPS segment in this selection.{views}</div> : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span><b className="text-[#374151]">{roadLabel(answers)}</b> · {scope}{missing ? ` · ${road.loaded} of ${road.asked} sessions loaded` : ""}: {cov.road} of {cov.moving} moving segments matched to roads{cov.percent != null ? ` (${cov.percent}%)` : ""} · {n(cov.gaps, "GPS gap")} (not joined){basis("ASSUMED") ? " · travel mode not recorded: two-wheeler assumed" : ""}{basis("PUBLIC_TRANSPORT_ESTIMATE") ? " · ordinary roads estimated for public transport (not proof of the vehicle)" : ""}</span>
          </div>
          {skipped.length ? <p>Not attempted: {skipped.join(" · ")}.</p> : null}
          {failed.length ? <p>Attempted, not matched: {failed.map(([k, v]) => `${REASON_LABEL[k]} ${v}`).join(" · ")}.</p> : null}
          {cov.unknown ? <p>Not matched, reason not recorded: {cov.unknown}.</p> : null}
          {cov.unresolved ? <p>Unmatched lines are hidden unless the switch is on; hiding them does not change coverage. A GPS gap is never joined.</p> : null}
          {issues.map((x) => <p key={x} className="text-[#B45309]">Road service: {x === "DAILY_BUDGET_REACHED" ? "today's request budget is used up" : x}.</p>)}
          {outdated || issues.length || (road.failed && missing === 0) ? (
            <p className="flex flex-wrap items-center gap-2">{outdated ? "New GPS points were recorded after this was loaded. " : road.failed ? "The last reload failed; the earlier result is shown. " : ""}<Button size="sm" variant="outline" loading={busy} disabled={busy || road.againPlan.upperBound === 0} onClick={() => void road.load(true)}>Load again (at most {n(road.againPlan.upperBound, "request")})</Button></p>
          ) : null}
        </>
      ) : null}
      <p>{ROAD_DISCLOSURE}</p>
    </div>
  );
}
