"use client";

import { useState } from "react";
import { BellRing, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { Tabs } from "@/components/ui/tabs";
import { useAssignmentFollowUp, useAutoEndHistory, type AutoEndFilters, type FollowUpFilters, type MonitorStatus } from "@/lib/api/recceSessions";
import { MONITOR_LABEL, stageText } from "./start-monitor";
import { fmtAt } from "./ui";

const th = "sticky top-0 bg-[#F9FAFB] px-3 py-2 text-left text-xs font-semibold text-[#4B5563]";
const td = "px-3 py-2";
const pageMeta = (m?: { page: number; limit: number; total: number }) => (m ? { ...m, totalPages: Math.max(1, Math.ceil(m.total / m.limit)) } : undefined);
const typeText = (p: { type: string; vendorName: string | null }) => (p.type === "VENDOR" ? `Vendor${p.vendorName ? ` · ${p.vendorName}` : ""}` : "In-house");

/**
 * Assignment Follow-up (Recce Operations / Coordinator): every assigned field person across the projects the user may see, with the
 * assignment time, today's Start, the 3 reminders, the Operations escalation and how the day's session ended. Plus the history of
 * automatic daily Ends. Every value comes from the server (existing project scope); nothing is calculated here.
 */
export function AssignmentFollowUpPage() {
  const [tab, setTab] = useState("follow-up");
  return (
    <div className="space-y-4">
      <PageHeader title="Assignment Follow-up" subtitle="Start reminders, Operations alerts and automatic session End across your projects (business day in Asia/Kolkata)." />
      <Tabs label="Assignment follow-up view" value={tab} onChange={setTab} tabs={[{ key: "follow-up", label: "Follow-up", icon: BellRing }, { key: "auto-end", label: "Auto-End History", icon: History }]} />
      {tab === "follow-up" ? <FollowUpView /> : <AutoEndView />}
    </div>
  );
}

function FollowUpView() {
  const [f, setF] = useState<FollowUpFilters>({ page: 1, limit: 50 });
  const set = (p: Partial<FollowUpFilters>) => setF((o) => ({ ...o, page: 1, ...p }));
  const q = useAssignmentFollowUp(f);
  const d = q.data;
  const tiles: [string, number | undefined][] = [["Assigned", d?.summary.assigned], ["Started", d?.summary.started], ["Not Started", d?.summary.notStarted], ["Operations Alerts", d?.summary.operationsAlerts], ["Manually Ended", d?.summary.manuallyEnded], ["Auto Ended", d?.summary.autoEnded], ["In Progress", d?.summary.inProgress]];
  return (
    <section aria-label="Assignment follow-up" className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <p className="text-xs text-[#6B7280]">{d ? `${d.date} · reminders ${d.schedule.REMINDER_1} · ${d.schedule.REMINDER_2} · ${d.schedule.REMINDER_3}, Operations alert ${d.schedule.ESCALATION}, automatic End ${d.schedule.autoEnd} (${d.timezone}). ${d.schedule.remindersEnabled ? "" : "Reminders are switched off on the server. "}${d.schedule.autoEndEnabled ? "" : "Automatic End is switched off on the server."}` : "Loading the schedule…"}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-[#374151]">Business date<Input type="date" value={f.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} aria-label="Business date" className="mt-1 h-9" /></label>
        <label className="text-xs font-semibold text-[#374151]">Project<Select value={f.projectId ?? ""} onChange={(e) => set({ projectId: e.target.value || undefined })} aria-label="Project" className="mt-1"><option value="">All projects</option>{d?.projects.map((p) => <option key={p.id} value={p.id}>{p.code}{p.name ? ` · ${p.name}` : ""}</option>)}</Select></label>
        <label className="text-xs font-semibold text-[#374151]">Person<Select value={f.personId ?? ""} onChange={(e) => set({ personId: e.target.value || undefined })} aria-label="Person" className="mt-1"><option value="">All people</option>{d?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
        <label className="text-xs font-semibold text-[#374151]">Type<Select value={f.type ?? ""} onChange={(e) => set({ type: (e.target.value || undefined) as FollowUpFilters["type"] })} aria-label="Assignment type" className="mt-1"><option value="">All</option><option value="IN_HOUSE">In-house</option><option value="VENDOR">Vendor</option></Select></label>
        <label className="text-xs font-semibold text-[#374151]">Started<Select value={f.started ?? ""} onChange={(e) => set({ started: (e.target.value || undefined) as FollowUpFilters["started"] })} aria-label="Started" className="mt-1"><option value="">All</option><option value="true">Started</option><option value="false">Not started</option></Select></label>
        <label className="text-xs font-semibold text-[#374151]">Reminder / status<Select value={f.status ?? ""} onChange={(e) => set({ status: (e.target.value || undefined) as MonitorStatus | undefined })} aria-label="Reminder status" className="mt-1"><option value="">All</option>{(Object.keys(MONITOR_LABEL) as MonitorStatus[]).map((k) => <option key={k} value={k}>{MONITOR_LABEL[k].text}</option>)}</Select></label>
        <Button variant="outline" onClick={() => setF({ page: 1, limit: f.limit ?? 50 })}>Clear</Button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tiles.map(([k, v]) => <div key={k} className="rounded-xl border border-[#EEF0F3] p-2"><p className="text-[11px] text-[#6B7280]">{k}</p><p className="text-lg font-bold tabular-nums text-[#111827]">{v ?? "-"}</p></div>)}
      </div>
      {q.isError ? <ErrorState className="mt-3" error={q.error} title="Could not load the follow-up." onRetry={() => void q.refetch()} /> : q.isLoading ? <RowsSkeleton className="mt-3" /> : !d?.rows.length ? <EmptyState className="mt-3" title="No assigned person matches this view." /> : (
        <div className="mt-3 max-h-[60vh] overflow-auto">
          <table className="w-full min-w-[1200px] text-xs">
            <thead><tr><th className={th}>Project</th><th className={th}>Person</th><th className={th}>Assignment</th><th className={th}>Assigned</th><th className={th}>Start</th><th className={th}>Reminder 1</th><th className={th}>Reminder 2</th><th className={th}>Reminder 3</th><th className={th}>Operations alert</th><th className={th}>End</th><th className={th}>Status</th></tr></thead>
            <tbody>{d.rows.map((r) => { const st = MONITOR_LABEL[r.status]; return (
              <tr key={`${r.project.id}:${r.person.id}`} className="border-t border-[#F3F4F6] align-top">
                <td className={`${td} font-medium`}>{r.project.code}<span className="block text-[11px] font-normal text-[#6B7280]">{r.project.name}</span></td>
                <td className={`${td} font-medium`}>{r.person.name}</td>
                <td className={td}>{typeText(r.person)}</td>
                <td className={td}>{r.assignedShops} shop{r.assignedShops === 1 ? "" : "s"}<span className="block text-[11px] text-[#6B7280]">{r.assignedAt ? fmtAt(r.assignedAt) : "Time not recorded"}</span></td>
                <td className={td}>{r.startedAt ? fmtAt(r.startedAt) : "Not started"}{r.startedLate ? <span className="block text-[11px] text-[#B45309]">Started late (after the alert)</span> : null}</td>
                <td className={td}>{stageText(r.reminders.REMINDER_1)}</td><td className={td}>{stageText(r.reminders.REMINDER_2)}</td><td className={td}>{stageText(r.reminders.REMINDER_3)}</td>
                <td className={td}>{stageText(r.escalation)}</td>
                <td className={td}>{r.endedAt ? fmtAt(r.endedAt) : "-"}{r.autoEnd ? <span className="block text-[11px] text-[#6D28D9]">Automatically ended at {fmtAt(r.autoEnd.effectiveAt)}</span> : null}</td>
                <td className={td}><span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: st.color, background: st.bg }}>{st.text}</span></td>
              </tr>); })}</tbody>
          </table>
        </div>
      )}
      <div className="mt-2"><Pagination meta={pageMeta(d?.meta)} onPage={(page) => setF((o) => ({ ...o, page }))} onLimit={(limit) => setF((o) => ({ ...o, page: 1, limit }))} /></div>
      <p className="mt-2 text-[11px] text-[#9CA3AF]">&quot;Sent&quot; means the notification was handed to the notification service; it does not prove the phone showed it. Closed projects (completed, cancelled, lost) are not listed.</p>
    </section>
  );
}

function AutoEndView() {
  const [f, setF] = useState<AutoEndFilters>({ page: 1, limit: 50 });
  const set = (p: Partial<AutoEndFilters>) => setF((o) => ({ ...o, page: 1, ...p }));
  const q = useAutoEndHistory(f);
  const d = q.data;
  return (
    <section aria-label="Automatic End history" className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <p className="text-xs text-[#6B7280]">{d ? `${d.from} to ${d.to} · automatic End ${d.autoEndTime} (${d.timezone})${d.autoEndEnabled ? "" : " · switched off on the server"}. Ends the work session only; shops, drafts, reviews and the project status are unchanged.` : "Default: the last 7 days."}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-[#374151]">From<Input type="date" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} aria-label="From date" className="mt-1 h-9" /></label>
        <label className="text-xs font-semibold text-[#374151]">To<Input type="date" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} aria-label="To date" className="mt-1 h-9" /></label>
        <Button variant="outline" onClick={() => setF({ page: 1, limit: f.limit ?? 50 })}>Clear</Button>
      </div>
      {q.isError ? <ErrorState className="mt-3" error={q.error} title="Could not load the automatic End history." onRetry={() => void q.refetch()} /> : q.isLoading ? <RowsSkeleton className="mt-3" /> : !d?.rows.length ? <EmptyState className="mt-3" title="No session was ended automatically in this period." /> : (
        <div className="mt-3 max-h-[60vh] overflow-auto">
          <table className="w-full min-w-[960px] text-xs">
            <thead><tr><th className={th}>Business date</th><th className={th}>Project</th><th className={th}>Person</th><th className={th}>Assignment</th><th className={th}>Started</th><th className={th}>Ended at (cutoff)</th><th className={th}>Processed</th></tr></thead>
            <tbody>{d.rows.map((r) => (
              <tr key={r.sessionId} className="border-t border-[#F3F4F6] align-top">
                <td className={td}>{r.businessDate ?? "-"}</td>
                <td className={`${td} font-medium`}>{r.project.code}<span className="block text-[11px] font-normal text-[#6B7280]">{r.project.name}{r.project.status ? ` · ${r.project.status.replaceAll("_", " ").toLowerCase()}` : ""}</span></td>
                <td className={`${td} font-medium`}>{r.person.name}</td>
                <td className={td}>{typeText(r.person)}</td>
                <td className={td}>{fmtAt(r.startedAt)}</td>
                <td className={td}>{fmtAt(r.effectiveEndAt)}</td>
                <td className={td}>{fmtAt(r.processedAt)}{r.late ? <span className="block text-[11px] text-[#B45309]">Processed late (server was down at the cutoff)</span> : null}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <div className="mt-2"><Pagination meta={pageMeta(d?.meta)} onPage={(page) => setF((o) => ({ ...o, page }))} onLimit={(limit) => setF((o) => ({ ...o, page: 1, limit }))} /></div>
    </section>
  );
}
