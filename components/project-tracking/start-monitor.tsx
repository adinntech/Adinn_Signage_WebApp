"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useStartMonitor, type MonitorStatus, type StartMonitorRow } from "@/lib/api/recceSessions";
import { fmtAt } from "./ui";

export const MONITOR_LABEL: Record<MonitorStatus, { text: string; color: string; bg: string }> = {
  NOT_STARTED: { text: "Not Started", color: "#B91C1C", bg: "#FEF2F2" },
  REMINDER_1_SENT: { text: "Reminder 1 Sent", color: "#B45309", bg: "#FFFBEB" },
  REMINDER_2_SENT: { text: "Reminder 2 Sent", color: "#B45309", bg: "#FFFBEB" },
  REMINDER_3_SENT: { text: "Reminder 3 Sent", color: "#B45309", bg: "#FFFBEB" },
  OPERATIONS_ALERT_SENT: { text: "Operations Alert Sent", color: "#B91C1C", bg: "#FEF2F2" },
  IN_PROGRESS: { text: "In Progress", color: "#1D4ED8", bg: "#EFF6FF" },
  MANUALLY_ENDED: { text: "Manually Ended", color: "#475569", bg: "#F1F5F9" },
  AUTO_ENDED: { text: "AUTO ENDED", color: "#6D28D9", bg: "#F5F3FF" },
  FORCE_ENDED: { text: "Force Ended", color: "#475569", bg: "#F1F5F9" },
  COMPLETED: { text: "Completed", color: "#047857", bg: "#ECFDF5" },
};
export const stageText = (s: StartMonitorRow["escalation"]) => (s ? (s.status === "SUBMITTED" ? `Sent ${fmtAt(s.at)}${s.reason === "CATCH_UP" ? " (late, after server downtime)" : ""}` : s.status === "SKIPPED" ? `Skipped${s.reason ? ` (${s.reason.replaceAll("_", " ").toLowerCase()})` : ""}` : "Failed") : "-");
const FILTERS: [string, (r: StartMonitorRow) => boolean][] = [["All", () => true], ["Not started", (r) => !r.startedAt], ["Auto ended", (r) => r.status === "AUTO_ENDED"], ["In progress", (r) => r.status === "IN_PROGRESS"]];

/**
 * Start / End monitor of one business day (IST): who was reminded and escalated, who started, and whether each session was ended by the
 * person, by Operations or automatically at the daily cutoff. "Auto ended" is a work-session End only, never a project completion.
 * Every figure comes from the server; nothing is calculated or invented here.
 */
export function StartMonitorPanel({ projectId }: { projectId: string }) {
  const [date, setDate] = useState<string>("");
  const [flt, setFlt] = useState(0);
  const [type, setType] = useState("");
  const q = useStartMonitor(projectId, date || null);
  const d = q.data;
  const rows = (d?.rows ?? []).filter(FILTERS[flt]![1]).filter((r) => !type || r.person.type === type);
  const th = "bg-[#F9FAFB] px-3 py-2 text-left text-xs font-semibold text-[#4B5563]";
  const tiles: [string, number | undefined][] = [["Assigned", d?.summary.assigned], ["Started", d?.summary.started], ["Not Started", d?.summary.notStarted], ["Operations Alerts", d?.summary.operationsAlerts], ["Manually Ended", d?.summary.manuallyEnded], ["Auto Ended", d?.summary.autoEnded], ["In Progress", d?.summary.inProgress]];
  return (
    <section aria-label="Start and End monitor" className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#111827]">Start / End Monitor{d ? ` · ${d.date}` : ""}</h3>
          <p className="text-xs text-[#6B7280]">{d ? `Reminders ${d.schedule.REMINDER_1} · ${d.schedule.REMINDER_2} · ${d.schedule.REMINDER_3}, escalation ${d.schedule.ESCALATION}, automatic End ${d.schedule.autoEnd} (${d.timezone}). ${d.schedule.remindersEnabled ? "" : "Reminders are switched off on the server. "}${d.schedule.autoEndEnabled ? "" : "Automatic End is switched off on the server."}` : "Business day in Asia/Kolkata."}</p>
        </div>
        <label className="ml-auto text-xs font-semibold text-[#374151]">Business date<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Business date" className="mt-1 h-9" /></label>
        <label className="text-xs font-semibold text-[#374151]">Type<Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Assignment type" className="mt-1"><option value="">All</option><option value="IN_HOUSE">In-house</option><option value="VENDOR">Vendor</option></Select></label>
        <Button variant="outline" onClick={() => { setDate(""); setFlt(0); setType(""); }}>Clear</Button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {tiles.map(([k, v]) => <div key={k} className="rounded-xl border border-[#EEF0F3] p-2"><p className="text-[11px] text-[#6B7280]">{k}</p><p className="text-lg font-bold tabular-nums text-[#111827]">{v ?? "-"}</p></div>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Monitor filter">
        {FILTERS.map(([l], i) => <button key={l} type="button" role="tab" aria-selected={flt === i} onClick={() => setFlt(i)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${flt === i ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{l}</button>)}
      </div>
      {q.isError ? <p className="mt-3 text-sm text-[#B91C1C]">Could not load the monitor.</p> : q.isLoading ? <p className="mt-3 text-sm text-[#6B7280]">Loading…</p> : !rows.length ? <p className="mt-3 text-sm text-[#6B7280]">No person matches this view.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[960px] text-xs">
            <thead><tr><th className={th}>Person</th><th className={th}>Assignment</th><th className={th}>Start</th><th className={th}>Reminder 1</th><th className={th}>Reminder 2</th><th className={th}>Reminder 3</th><th className={th}>Operations alert</th><th className={th}>End</th><th className={th}>Status</th></tr></thead>
            <tbody>{rows.map((r) => { const st = MONITOR_LABEL[r.status]; return (
              <tr key={r.person.id} className="border-t border-[#F3F4F6] align-top">
                <td className="px-3 py-2 font-medium">{r.person.name}</td>
                <td className="px-3 py-2">{r.person.type === "VENDOR" ? `Vendor${r.person.vendorName ? ` · ${r.person.vendorName}` : ""}` : "In-house"}</td>
                <td className="px-3 py-2">{r.startedAt ? fmtAt(r.startedAt) : "Not started"}{r.startedLate ? <span className="block text-[11px] text-[#B45309]">Started late (after the alert)</span> : null}</td>
                <td className="px-3 py-2">{stageText(r.reminders.REMINDER_1)}</td><td className="px-3 py-2">{stageText(r.reminders.REMINDER_2)}</td><td className="px-3 py-2">{stageText(r.reminders.REMINDER_3)}</td>
                <td className="px-3 py-2">{stageText(r.escalation)}</td>
                <td className="px-3 py-2">{r.endedAt ? fmtAt(r.endedAt) : "-"}{r.autoEnd ? <span className="block text-[11px] text-[#6D28D9]">Automatically ended at {fmtAt(r.autoEnd.effectiveAt)}{r.autoEnd.late && r.autoEnd.processedAt ? ` (processed ${fmtAt(r.autoEnd.processedAt)})` : ""}</span> : null}</td>
                <td className="px-3 py-2"><span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: st.color, background: st.bg }}>{st.text}</span></td>
              </tr>); })}</tbody>
          </table>
          <p className="mt-2 text-[11px] text-[#9CA3AF]">&quot;Sent&quot; means the notification was handed to the notification service; it does not prove the phone showed it. Automatic End ends the work session only: shops, drafts, reviews and the project status are unchanged.</p>
        </div>
      )}
    </section>
  );
}
