"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ROAD_DISCLOSURE, roadLabel, type RoadScopeState } from "@/lib/api/recceSessions";
import { ROAD_MAX_SESSIONS } from "@/lib/road-scope";
import { REASON_LABEL } from "@/lib/tracking-segment";
import type { scopeCoverage } from "@/lib/tracking-playback";

const n = (v: number, one: string) => `${v} ${one}${v === 1 ? "" : "s"}`;

/**
 * Estimated Road Route status of the loaded scope: ONE compact line (what is loaded, road coverage, Partial / Complete) plus an on-demand
 * "Coverage details" dialog that keeps every diagnostic (gaps, reasons, travel-mode assumptions, limits). Nothing here sends a request by
 * itself; "Load again" (new GPS points arrived) is the only action and is an explicit click. Unmatched GPS lines are never drawn here.
 */
export function CoverageStatus({ road, cov, scope, outdated, perPerson = false, note = null, sampledOnly = false }: {
  road: RoadScopeState; cov: ReturnType<typeof scopeCoverage>; scope: string; outdated: boolean;
  /** Several people: each is loaded and confirmed separately (toolbar), so "Load again" is not offered here. */
  perPerson?: boolean;
  /** Extra limitation shown in the details (for example the thinned-drawing note). */
  note?: string | null;
  /** The server has road estimation off: the map shows the cleaned GPS samples. */
  sampledOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const answers = [...road.data.values()];
  const issues = [...new Set(answers.flatMap((r) => (r.issue ? [r.issue] : [])))];
  const budget = issues.includes("DAILY_BUDGET_REACHED");
  const missing = road.asked - road.loaded;
  const busy = road.loading;
  const partial = cov.unresolved > 0 || missing > 0;
  const basis = (k: "ASSUMED" | "PUBLIC_TRANSPORT_ESTIMATE") => answers.some((r) => (r.coverage?.roadByBasis?.[k] ?? 0) > 0);
  const skipped = [
    cov.notAttempted.cap ? `${cov.notAttempted.cap} over the limit of one load` : "", cov.notAttempted.budget ? `${cov.notAttempted.budget} daily budget used up` : "",
    cov.notAttempted.stopped ? `${cov.notAttempted.stopped} stopped after a service failure` : "", cov.notAttempted.noBasis ? `${cov.notAttempted.noBasis} no bike travel basis` : "",
  ].filter(Boolean);
  const failed = Object.entries(cov.failed).sort((a, b) => b[1] - a[1]);

  const line = sampledOnly ? "Sampled GPS route · road estimate is off"
    : road.loaded === 0 ? "Estimated route not loaded for this selection"
    : `Estimated route · ${cov.percent != null ? `${cov.percent}% road coverage` : "no moving segment"} · ${partial ? "Partial" : "Complete"}${missing > 0 ? ` · ${road.loaded} of ${road.asked} sessions loaded` : ""}${budget ? " · daily request budget used" : ""}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-[#6B7280]" role="status">
      <span>{line}</span>
      {outdated && !perPerson ? (
        <Button size="sm" variant="outline" loading={busy} disabled={busy || road.againPlan.upperBound === 0} onClick={() => void road.load(true)} title="New GPS points were recorded after this was loaded">Load again (at most {n(road.againPlan.upperBound, "request")})</Button>
      ) : null}
      <button type="button" className="ml-auto font-semibold text-[#2563EB] hover:underline" onClick={() => setOpen(true)}>Coverage details</button>
      <Modal open={open} onOpenChange={setOpen} title="Coverage details" description={scope}>
        <div className="space-y-2 text-xs text-[#374151]">
          {sampledOnly ? <p>The road estimate is switched off on the server, so the map draws the cleaned GPS samples as recorded. Gaps with no GPS are never joined.</p> : road.loaded === 0 ? <p>No estimated road route is loaded for this selection yet. Use <b>Load estimated road route</b> above the map.</p> : (
            <>
              <p><b>{roadLabel(answers)}</b> · {cov.road} of {cov.moving} moving segments matched to roads{cov.percent != null ? ` (${cov.percent}%)` : ""} · {n(cov.gaps, "GPS gap")} (never joined){missing ? ` · ${road.loaded} of ${road.asked} sessions loaded` : ""}</p>
              {basis("ASSUMED") ? <p>Travel mode was not recorded for some segments: a two-wheeler road is assumed.</p> : null}
              {basis("PUBLIC_TRANSPORT_ESTIMATE") ? <p>Ordinary roads are estimated for public transport (not proof of the vehicle).</p> : null}
              {skipped.length ? <p>Not attempted: {skipped.join(" · ")}.</p> : null}
              {failed.length ? <p>Attempted, not matched: {failed.map(([k, v]) => `${REASON_LABEL[k] ?? k} ${v}`).join(" · ")}.</p> : null}
              {cov.unknown ? <p>Not matched, reason not recorded: {cov.unknown}.</p> : null}
              {cov.unresolved ? <p>Segments without a matched road are not drawn on the map (no straight line is shown for them), and a GPS gap is never joined. Hiding them does not change this coverage.</p> : null}
              {issues.map((x) => <p key={x} className="text-[#B45309]">Road service: {x === "DAILY_BUDGET_REACHED" ? "today's request budget is used up" : x}.</p>)}
              {road.overLimit > 0 ? <p className="text-[#B45309]">Only the first {ROAD_MAX_SESSIONS} sessions of a selection can be estimated; {n(road.overLimit, "session")} stay unloaded.</p> : null}
              {outdated ? <p>New GPS points were recorded after this was loaded.</p> : road.failed ? <p>The last reload failed; the earlier result is shown.</p> : null}
              {note ? <p>{note}</p> : null}
            </>
          )}
          <p className="text-[#6B7280]">{ROAD_DISCLOSURE} Replay animates the loaded road lines only; it is not the recorded timing or speed of the journey.</p>
        </div>
      </Modal>
    </div>
  );
}
