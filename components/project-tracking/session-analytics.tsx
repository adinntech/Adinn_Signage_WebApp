"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState } from "@/components/ui/states";
import type { AnalyticsPerson, AnalyticsSession, SessionAnalytics } from "@/lib/api/recceSessions";
import { AVAILABILITY_TEXT, CONFIDENCE_TEXT, END_TEXT, kmText } from "@/lib/session-analytics";
import { HEALTH, hms, Pill } from "./recce-sessions";
import { fmtAt } from "./ui";

export type AnalyticsView = "distance" | "active" | "ended" | "total";
const TITLE: Record<AnalyticsView, string> = { distance: "Total Travel Distance", active: "Active Persons", ended: "Ended Sessions", total: "Total Sessions" };
const th = "px-2 py-2 text-left text-xs font-semibold text-[#4B5563]";
const td = "px-2 py-2 align-top text-sm text-[#111827]";

/** Sessions of one person in the chosen view (active only / ended only / all). */
const pick = (p: AnalyticsPerson, v: AnalyticsView) => p.sessionsList.filter((s) => (v === "active" ? s.status === "ACTIVE" : v === "ended" ? s.status === "ENDED" : true));

function SessionTable({ rows, view }: { rows: AnalyticsSession[]; view: AnalyticsView }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[#EEF0F3]">
      <table className="w-full min-w-[760px]">
        <thead className="bg-[#F9FAFB]"><tr>
          <th className={th}>Session</th><th className={th}>Start</th><th className={th}>End</th><th className={th}>Duration</th><th className={th}>Status</th>
          <th className={th}>Recorded GPS distance</th>{view === "distance" ? <><th className={th}>Road-estimated</th><th className={th}>GPS points</th><th className={th}>Sparse / gaps</th><th className={th}>Confidence</th></> : <th className={th}>Last GPS · health</th>}
        </tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-t border-[#F3F4F6]">
              <td className={td} title={s.id}>#{s.ref}</td>
              <td className={td}>{fmtAt(s.startedAt)}</td>
              <td className={td}>{s.endedAt ? fmtAt(s.endedAt) : "Running"}</td>
              <td className={`${td} tabular-nums`}>{hms(s.durationMs)}</td>
              <td className={td}>{s.status === "ACTIVE" ? "Active" : END_TEXT[s.endGroup ?? "MANUAL"]}</td>
              <td className={`${td} tabular-nums`}>{kmText(s.recordedM)}<div className="text-[11px] text-[#6B7280]">{AVAILABILITY_TEXT[s.availability]}</div></td>
              {view === "distance" ? <>
                <td className={`${td} text-[#6B7280]`}>{s.roadEstimatedM === null ? "Not stored" : kmText(s.roadEstimatedM)}</td>
                <td className={`${td} tabular-nums`}>{s.points}{s.excluded ? <div className="text-[11px] text-[#6B7280]">{s.excluded} excluded</div> : null}</td>
                <td className={`${td} tabular-nums`}>{s.sparseLegs} / {s.gaps}{s.lowAccuracyLegs ? <div className="text-[11px] text-[#B45309]">{s.lowAccuracyLegs} low-accuracy leg(s) not counted</div> : null}</td>
                <td className={td}>{CONFIDENCE_TEXT[s.confidence]}</td>
              </> : <td className={td}>{s.lastFixAt ? fmtAt(s.lastFixAt) : "No GPS yet"}<div className="mt-1"><Pill s={HEALTH[s.health] ?? HEALTH.UNKNOWN} /></div></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PersonRow({ p, view, indent = false }: { p: AnalyticsPerson; view: AnalyticsView; indent?: boolean }) {
  const [open, setOpen] = useState(false);
  const rows = pick(p, view);
  if (!rows.length) return null;
  const dist = view === "distance" || view === "ended" ? rows.reduce<number | null>((n, s) => (s.recordedM === null ? n : (n ?? 0) + s.recordedM), null) : null;
  return (
    <div className={`rounded-xl border border-[#EEF0F3] ${indent ? "ml-4" : ""}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-left hover:bg-[#F9FAFB]">
        {open ? <ChevronDown className="size-4 text-[#6B7280]" aria-hidden /> : <ChevronRight className="size-4 text-[#6B7280]" aria-hidden />}
        <span className="font-semibold text-[#111827]">{p.name}</span>
        <span className="text-xs text-[#6B7280]">{p.type === "VENDOR" ? "Vendor login" : "In-house"}{p.login ? ` · ${p.login}` : ""}</span>
        <span className="ml-auto text-sm tabular-nums text-[#374151]">{rows.length} session{rows.length === 1 ? "" : "s"}{view === "distance" || view === "ended" ? ` · ${kmText(dist)}` : ""}</span>
      </button>
      {open ? <div className="border-t border-[#EEF0F3] p-2"><SessionTable rows={rows} view={view} /></div> : null}
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: string; children: React.ReactNode }) {
  return <section className="space-y-2"><h3 className="flex items-center justify-between text-sm font-bold text-[#102449]"><span>{title}</span><span className="text-xs font-semibold text-[#6B7280]">{count}</span></h3>{children}</section>;
}

/** Four-card popup: every figure comes from the server's analytics answer; nothing is computed from coordinates here. */
export function SessionAnalyticsModal({ view, data, loading, error, onClose }: { view: AnalyticsView | null; data: SessionAnalytics | undefined; loading: boolean; error: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"IN_HOUSE" | "VENDOR">("IN_HOUSE");
  if (!view) return null;
  const s = data?.summary;
  const has = (p: AnalyticsPerson) => pick(p, view).length > 0;
  const inHouse = (data?.inHouse ?? []).filter(has);
  const vendors = (data?.vendors ?? []).map((v) => ({ ...v, logins: v.logins.filter(has) })).filter((v) => v.logins.length);
  const stat = (label: string, value: string) => <div className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-[11px] font-medium text-[#6B7280]">{label}</p><p className="text-base font-bold tabular-nums text-[#111827]">{value}</p></div>;
  const head = s ? (view === "distance" ? [stat("Recorded GPS distance", kmText(s.recordedM)), stat("In-house", kmText(s.inHouseM)), stat("Vendor", kmText(s.vendorM)), stat("Sessions without distance", String(s.sessionsWithoutDistance)), stat("Partial sessions", String(s.partialSessions)), stat("Low-accuracy legs (not counted)", String(s.lowAccuracyLegs))]
    : view === "active" ? [stat("Active persons", String(s.activePersons)), stat("In-house", String(s.activeInHouse)), stat("Vendor", String(s.activeVendor)), stat("Active sessions", String(s.activeSessions))]
    : view === "ended" ? [stat("Ended sessions", String(s.ended)), stat("Manually ended", String(s.endedManual)), stat("Complete & End", String(s.endedComplete)), stat("Automatically ended", String(s.endedAuto)), stat("Force ended", String(s.endedForce))]
    : [stat("Total sessions", String(s.total)), stat("In-house", String(s.totalInHouse)), stat("Vendor", String(s.totalVendor)), stat("Active / ended", `${s.activeSessions} / ${s.ended}`)]) : [];
  const inHouseCount = view === "active" ? `${s?.activeInHouse ?? 0} person(s)` : `${inHouse.reduce((n, p) => n + pick(p, view).length, 0)} session(s)`;
  const vendorCount = view === "active" ? `${s?.activeVendor ?? 0} person(s)` : `${vendors.reduce((n, v) => n + v.logins.reduce((m, p) => m + pick(p, view).length, 0), 0)} session(s)`;
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title={TITLE[view]} className="max-w-5xl"
      description={view === "distance" ? "Recorded GPS distance = straight lines between accepted GPS points of each session. It is not the exact road travelled; GPS gaps over 30 minutes are not counted." : "Current page filters apply."}>
      {loading && !data ? <p className="py-8 text-center text-sm text-[#6B7280]">Loading…</p> : error && !data ? <ErrorState title="Could not load the analytics. Please try again." /> : !data ? null : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{head}</div>
          {view === "distance" ? <p className="text-xs text-[#6B7280]">Sparse leg = more than {data.rules.sparseSeconds} s or {data.rules.sparseMetres} m between two points (low confidence, counted as recorded straight distance). Accuracy: up to {data.rules.highAccuracyM} m = high confidence, up to {data.rules.lowAccuracyM} m = accepted; a leg with a point between {data.rules.lowAccuracyM} and {data.rules.maxAccuracyM} m is NOT counted (low-accuracy leg), so the distance is partial. {data.rules.roadEstimate}</p> : null}
          {data.truncated ? <p className="text-xs font-semibold text-[#B45309]">Only the newest {data.maxSessions} sessions are included; narrow the filters to see the rest.</p> : null}
          <div role="tablist" aria-label="Assignment type" className="flex gap-2">
            {(["IN_HOUSE", "VENDOR"] as const).map((k) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === k ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{k === "IN_HOUSE" ? "In-house" : "Vendor"}</button>)}
          </div>
          {tab === "IN_HOUSE" ? (
            <Section title="In-house" count={inHouseCount}>
              {inHouse.length ? inHouse.map((p) => <PersonRow key={p.id} p={p} view={view} />) : <EmptyState title="Nothing here" description="No in-house session for this view and these filters." />}
            </Section>
          ) : (
            <Section title="Vendor" count={vendorCount}>
              {vendors.length ? vendors.map((v) => (
                <div key={v.vendorId ?? "none"} className="space-y-2 rounded-xl border border-[#E9D5FF] p-2">
                  <p className="flex justify-between px-1 text-sm font-bold text-[#6B21A8]"><span>{v.name}</span><span className="text-xs font-semibold text-[#6B7280]">{v.logins.length} login(s){view === "distance" ? ` · ${kmText(v.recordedM)}` : ""}</span></p>
                  {v.logins.map((p) => <PersonRow key={p.id} p={p} view={view} indent />)}
                </div>
              )) : <EmptyState title="Nothing here" description="No vendor session for this view and these filters." />}
            </Section>
          )}
        </div>
      )}
    </Modal>
  );
}
