"use client";

import { useRef, useState } from "react";
import { CalendarDays, Layers, Radio, RotateCcw, Route, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useRoadScope, type SessionRoadRoute } from "@/lib/api/recceSessions";
import { ALL, EVERYONE, type Selection } from "@/lib/session-selection";

/**
 * Session View of the tracking map: ONE horizontal row  Person | Sessions | Days | Load Estimated Route  above a full-width map, and the
 * person-by-person confirmation used when the selection holds more than one person.
 * Changing a dropdown never sends a road request; only the Load button (and, for several people, each confirmation) does.
 */
export function SessionToolbar({ people, sessions, days, value, onChange, onClear, load, live, lockEveryone = false }: {
  people: { key: string; label: string }[];
  sessions: { id: string; label: string }[];
  days: { key: string; label: string }[];
  value: Selection;
  onChange: (next: Selection) => void;
  onClear?: () => void;
  load: { label: string; disabled: boolean; loading: boolean; onClick: () => void; hint?: string | null };
  /** Live Track (optional): selects the live session(s) and shows the actual GPS path so far. */
  live?: { onClick: () => void; disabled?: boolean; active: boolean; hint?: string | null };
  /** History of one session: no "Everyone" and no "All sessions" (it always shows one chosen session). */
  lockEveryone?: boolean;
}) {
  const field = "flex min-w-[170px] flex-1 basis-0 flex-col gap-1";
  const label = "flex items-center gap-1.5 text-xs font-semibold text-[#374151]";
  return (
    <div className="rounded-2xl border border-[#E0E7FF] bg-white p-3 shadow-sm" role="group" aria-label="Session View">
      <p className="mb-2 text-sm font-bold text-[#102449]">Session View</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className={field}>
          <span className={label}><Users className="size-3.5" aria-hidden />Person</span>
          {/* A new person resets the session (another person's session id is never kept); the day is checked by the parent. */}
          <Select value={value.person} onChange={(e) => onChange({ person: e.target.value, session: ALL, day: value.day })} aria-label="Person">
            {lockEveryone ? null : <option value={EVERYONE}>Everyone</option>}
            {people.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </Select>
        </label>
        <label className={field}>
          <span className={label}><Layers className="size-3.5" aria-hidden />Sessions</span>
          <Select value={value.session} onChange={(e) => onChange({ ...value, session: e.target.value })} aria-label="Sessions">
            {lockEveryone ? null : <option value={ALL}>All sessions</option>}
            {sessions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </label>
        <label className={field}>
          <span className={label}><CalendarDays className="size-3.5" aria-hidden />Days (IST)</span>
          <Select value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value })} aria-label="Days">
            <option value={ALL}>All days</option>
            {days.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </Select>
        </label>
        <div className="flex shrink-0 flex-wrap items-end gap-2">
          {live ? <Button className="h-10" variant={live.active ? "default" : "outline"} disabled={live.disabled} onClick={live.onClick} aria-pressed={live.active} title={live.hint ?? "Show the actual GPS path of the active session(s) so far"}><Radio className="size-4" aria-hidden />Live Track</Button> : null}
          <Button className="h-10" loading={load.loading} disabled={load.disabled} onClick={load.onClick} title={load.hint ?? undefined}><Route className="size-4" aria-hidden />{load.label}</Button>
          {onClear ? <Button className="h-10" variant="outline" onClick={onClear} title="Reset the selection. Routes already loaded in this page stay available."><RotateCcw className="size-4" aria-hidden />Clear</Button> : null}
        </div>
      </div>
      {load.hint ? <p className="mt-2 text-[11px] text-[#6B7280]">{load.hint}</p> : null}
    </div>
  );
}

/**
 * One step of the person-by-person load (Everyone / several people): shows the person, their sessions in scope, the day scope, the server's
 * dry-run upper bound of Google Routes requests and today's remainder (database only, no road request), then waits for a confirmation.
 * Load sends only THIS person's sessions; Skip sends nothing; Cancel stops the rest (results already loaded stay).
 */
export function QueueStep({ projectId, step, total, personLabel, sessions, day, dayText, onDone, onSkip, onCancel }: {
  projectId: string; step: number; total: number; personLabel: string;
  sessions: { id: string; stamp: string }[]; day: string | null; dayText: string;
  onDone: (r: { ids: string[]; loaded: string[]; failed: number; answers: Map<string, SessionRoadRoute> }) => void; onSkip: () => void; onCancel: () => void;
}) {
  const ids = sessions.map((s) => s.id);
  const road = useRoadScope(projectId, ids, sessions, day, true);
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const { plan } = road;
  const nothing = plan.ready && !plan.failed && plan.windows === 0;
  const budgetOut = plan.ready && !plan.failed && plan.windows > 0 && plan.remainingToday === 0;
  const allLoaded = road.asked > 0 && road.loaded === road.asked;
  const run = async () => {
    if (busy.current) return; // duplicate click
    busy.current = true; setSending(true);
    try { onDone(await road.load()); } catch { onDone({ ids: [], loaded: [], failed: 1, answers: new Map() }); } finally { busy.current = false; setSending(false); }
  };
  return (
    <div role="dialog" aria-label={`Confirm road route for ${personLabel}`} className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-sm text-[#78350F] shadow-sm">
      <p className="font-semibold text-[#111827]">Step {step} of {total} — {personLabel}</p>
      <dl className="mt-1 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="text-[#92400E]">Sessions selected</dt><dd className="font-semibold">{sessions.length}{road.overLimit ? ` (first ${road.asked} per load)` : ""}</dd></div>
        <div><dt className="text-[#92400E]">Days</dt><dd className="font-semibold">{dayText}</dd></div>
        <div><dt className="text-[#92400E]">Most Google Routes requests</dt><dd className="font-semibold">{plan.failed ? "Estimate not available" : !plan.ready ? "Estimating…" : allLoaded ? "0 (already loaded)" : plan.upperBound}</dd></div>
        <div><dt className="text-[#92400E]">Left today (server budget)</dt><dd className="font-semibold">{plan.ready && !plan.failed && road.asked > road.loaded ? plan.remainingToday : "-"}</dd></div>
      </dl>
      {nothing ? <p className="mt-1 text-xs">No moving GPS segment for this person in this selection: nothing to request.</p> : null}
      {budgetOut ? <p className="mt-1 text-xs font-semibold text-[#B91C1C]">Today&apos;s request budget is used up. Nothing more can be loaded today; routes already loaded stay on the map.</p> : null}
      {plan.failed ? <p className="mt-1 text-xs text-[#B91C1C]">The request estimate could not be read, so nothing is sent for this person.</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" loading={sending} disabled={sending || !plan.ready || plan.failed || plan.upperBound === 0 || allLoaded} onClick={() => void run()}>Load this person&apos;s route</Button>
        <Button size="sm" variant="outline" disabled={sending} onClick={onSkip}>{nothing || allLoaded || budgetOut ? "Next person" : "Skip"}</Button>
        <Button size="sm" variant="outline" disabled={sending} onClick={onCancel}>Cancel remaining</Button>
      </div>
    </div>
  );
}
