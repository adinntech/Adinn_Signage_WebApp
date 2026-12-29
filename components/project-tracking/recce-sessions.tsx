"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, Download, MapPin, Route, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { downloadSessionsExcel, useRecceSessions, useSessionAnalytics, type RecceSession, type SessionFilters, type TrackingHealth } from "@/lib/api/recceSessions";
import { OverallTracking } from "./overall-tracking";
import { RouteVerificationModal } from "./route-verification";
import { StartMonitorPanel } from "./start-monitor";
import { useSessionEndedEvents } from "@/lib/use-session-ended";
import { endLocationNote } from "@/lib/end-location";
import { fmtAt } from "./ui";
import { stateView, syncView } from "@/lib/tracking-state";
import { durationHms } from "@/lib/route-replay";
import { kmText } from "@/lib/session-analytics";
import { SessionAnalyticsModal, type AnalyticsView } from "./session-analytics";

export const hms = durationHms; // HH:MM:SS, hours never wrapped (lib/route-replay.ts)
export const HEALTH: Record<TrackingHealth, { label: string; color: string; bg: string }> = {
  TRACKING: { label: "Tracking", color: "#047857", bg: "#ECFDF5" },
  DELAYED: { label: "Delayed", color: "#B45309", bg: "#FFFBEB" },
  INTERRUPTED: { label: "Interrupted", color: "#B91C1C", bg: "#FEF2F2" },
  STOPPED: { label: "Stopped", color: "#475569", bg: "#F1F5F9" },
  UNKNOWN: { label: "Unknown", color: "#64748B", bg: "#F1F5F9" },
};
export const Pill = ({ s }: { s: { label: string; color: string; bg: string } }) => (
  <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: s.color, background: s.bg }}>{s.label}</span>
);
/** One-second clock for the running timers only; every stored time comes from the server. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}
const reason: Record<string, string> = { GPS_DISABLED: "GPS was off", PERMISSION_DENIED: "Permission denied", TIMEOUT: "No GPS fix in time", POOR_ACCURACY: "Poor accuracy", SERVICE_INTERRUPTED: "Tracking service interrupted", MONITORING_STALLED: "GPS not updating (service running)", FORCE_ENDED: "Ended by Operations", NOT_SENT: "Not sent", UNKNOWN: "Unknown" };
const gpsText = (g: { lat: number; lng: number; accuracy: number }) => `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)} (±${Math.round(g.accuracy)} m)`;
const Place = ({ g, none }: { g: { lat: number; lng: number; accuracy: number } | null | undefined; none?: string }) =>
  g ? <a href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#2563EB] hover:underline"><MapPin className="size-3.5 shrink-0" aria-hidden />{gpsText(g)}</a> : <span className="text-[#9CA3AF]">{none ?? "-"}</span>;

const Card = ({ icon: Icon, label, value, tone, onClick, hint }: { icon: typeof Clock3; label: string; value: string; tone: string; onClick?: () => void; hint?: string }) => (
  <button type="button" onClick={onClick} title={hint} className="flex items-center gap-3 rounded-2xl border border-[#EEF0F3] bg-white p-4 text-left shadow-sm transition hover:border-[#BFDBFE] hover:shadow-md focus-visible:outline-2 focus-visible:outline-[#2563EB]">
    <span className="grid size-10 place-items-center rounded-xl" style={{ background: `${tone}1A`, color: tone }}><Icon className="size-5" aria-hidden /></span>
    <div className="min-w-0"><p className="text-xs font-medium text-[#6B7280]">{label}</p><p className="text-xl font-bold tabular-nums text-[#111827]">{value}</p></div>
    <span className="ml-auto text-[11px] font-semibold text-[#2563EB]">View</span>
  </button>
);

/** Recce Sessions tab of /recce-tracking: one row per Start-to-End session of the selected project. */
export function RecceSessionsPanel({ projectId, projectCode, canForceEnd, canViewRoute = canForceEnd, onOpenShop }: { projectId: string; projectCode: string; canForceEnd: boolean; canViewRoute?: boolean; onOpenShop?: (siteId: string, siteCode: string | null) => void }) {
  const [f, setF] = useState<SessionFilters>({ page: 1, limit: 20 });
  const [overall, setOverall] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = useRecceSessions(projectId, f);
  const a = useSessionAnalytics(projectId, f);
  const [view, setView] = useState<AnalyticsView | null>(null);
  const [verify, setVerify] = useState<RecceSession | null>(null); // Route verification (Operations / Coordinator / Super Admin)
  useSessionEndedEvents(projectId); // automatic End etc.: re-read sessions + monitor when the server closes a session
  const now = useNow();
  const set = (p: Partial<SessionFilters>) => setF((c) => ({ ...c, ...p, page: 1 }));
  const d = q.data;
  const th = "bg-[#F9FAFB] px-3 py-2.5 text-left text-xs font-semibold text-[#4B5563]";

  if (overall) return <OverallTracking projectId={projectId} projectCode={projectCode} onOpenShop={onOpenShop} filters={f} canForceEnd={canForceEnd} canViewRoute={canViewRoute} personName={f.personId ? (d?.persons.find((p) => p.id === f.personId)?.name ?? null) : null} onBack={() => setOverall(false)} />;

  const drift = d ? Math.max(0, now - new Date(d.generatedAt).getTime()) : 0; // the active sessions kept running since the answer
  const shown = (r: RecceSession) => (r.status === "ACTIVE" ? r.applicableMs + drift : r.applicableMs);
  const filtered = !!(f.personId || f.type || f.status || f.from || f.to);

  return (
    <div className="space-y-4">
      <StartMonitorPanel projectId={projectId} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card icon={Route} label="Total Travel Distance (recorded GPS)" value={a.data ? kmText(a.data.summary.recordedM) : a.isError ? "Not available" : "…"} tone="#2563EB" onClick={() => setView("distance")} hint="In-house + vendor; straight lines between accepted GPS points, not the exact road" />
        <Card icon={Users} label="Active Persons" value={a.data ? String(a.data.summary.activePersons) : "…"} tone="#B45309" onClick={() => setView("active")} hint="People with at least one active session (a person is counted once)" />
        <Card icon={CheckCircle2} label="Ended Sessions" value={String(d?.summary.ended ?? 0)} tone="#047857" onClick={() => setView("ended")} />
        <Card icon={Clock3} label="Total Sessions" value={String(d?.summary.total ?? 0)} tone="#7C3AED" onClick={() => setView("total")} />
      </div>
      <SessionAnalyticsModal view={view} data={a.data} loading={a.isLoading} error={a.isError} onClose={() => setView(null)} />
      {verify ? <RouteVerificationModal key={verify.id} projectId={projectId} sessionId={verify.id} title={`${verify.person.name} · ${fmtAt(verify.start.at)}`} onClose={() => setVerify(null)} canRecompute={canForceEnd} /> : null}
      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">Person
            <Select value={f.personId ?? ""} onChange={(e) => set({ personId: e.target.value })} aria-label="Person">
              <option value="">Everyone</option>
              {d?.persons.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.type === "VENDOR" ? "Vendor" : "In-house"}</option>)}
            </Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">Type
            <Select value={f.type ?? ""} onChange={(e) => set({ type: e.target.value as SessionFilters["type"] })} aria-label="Type"><option value="">All</option><option value="IN_HOUSE">In-house</option><option value="VENDOR">Vendor</option></Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">Status
            <Select value={f.status ?? ""} onChange={(e) => set({ status: e.target.value as SessionFilters["status"] })} aria-label="Status"><option value="">All</option><option value="ACTIVE">Active</option><option value="ENDED">Ended</option></Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">From
            <DateInput aria-label="From date" allowPast clearable wrapperClassName="w-44" {...(f.to ? { max: f.to } : {})} value={f.from ?? ""} onChange={(v) => set({ from: v })} />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">To
            <DateInput aria-label="To date" allowPast clearable wrapperClassName="w-44" {...(f.from ? { min: f.from } : {})} value={f.to ?? ""} onChange={(v) => set({ to: v })} />
          </label>
          <Button variant="outline" disabled={!filtered} onClick={() => setF({ page: 1, limit: f.limit ?? 20 })}>Clear Filter</Button>
          {/* Same filters as the table and Excel; every matching session across all pages. */}
          <Button className="ml-auto" variant="outline" disabled={!d || d.summary.total === 0} onClick={() => setOverall(true)}><Route className="size-4" aria-hidden />Track</Button>
          <Button loading={busy} onClick={async () => { setBusy(true); try { await downloadSessionsExcel(projectId, projectCode, f); } finally { setBusy(false); } }}><Download className="size-4" aria-hidden />Export Excel</Button>
        </div>
        {(f.from || f.to) && d ? <p className="mb-2 text-xs text-[#6B7280]">Dates are UTC days. A session counts when it overlaps the range; only the time inside the range is added to the total and the Duration column, and the full session length is shown below it when different. Excel uses the same filters.</p> : null}
        {q.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the recce sessions" /> : !d || d.items.length === 0 ? (
          <EmptyState title="No recce sessions" description={filtered ? "No session matches these filters." : "A session appears here when a person presses Start on this project in the mobile app."} />
        ) : (
          <>
            <div className="overflow-auto rounded-xl border border-[#EEF0F3]">
              <table className="w-full min-w-[1100px] text-sm">
                <thead><tr><th className={th}>#</th><th className={th}>Person</th><th className={th}>Type</th><th className={`${th} text-right`}>Assigned Shops</th><th className={th}>Status</th><th className={th}>Start Time &amp; Location</th><th className={th}>End Time &amp; Location</th><th className={th}>Duration</th>{canViewRoute ? <th className={th}>Route</th> : null}</tr></thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {d.items.map((r, i) => (
                    <tr key={r.id} className="align-top hover:bg-[#FAFAFB]">
                      <td className="px-3 py-2.5 tabular-nums text-[#6B7280]">{(d.meta.page - 1) * d.meta.limit + i + 1}</td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">{r.person.name}{r.person.vendorName ? <span className="block text-xs font-normal text-[#6B7280]">{r.person.vendorName}</span> : null}</td>
                      <td className="px-3 py-2.5">{r.person.type === "VENDOR" ? "Vendor" : "In-house"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums" title="At start / at end / now">{r.assignedShops.current}<span className="block text-[11px] text-[#9CA3AF]">{r.assignedShops.atStart ?? "-"} → {r.assignedShops.atEnd ?? "-"}</span></td>
                      <td className="px-3 py-2.5"><Pill s={r.status === "ACTIVE" ? { label: "Active", color: "#B45309", bg: "#FFFBEB" } : { label: r.endKind === "AUTO_END" ? "AUTO ENDED" : r.endKind === "FORCE_END" ? "Force ended" : r.endKind === "COMPLETE_END" ? "Completed" : "Ended", color: "#475569", bg: "#F1F5F9" }} />
                        {r.status === "ACTIVE" ? <TrackingStateCell t={r.tracking} /> : null}
                        {r.longRunning ? <span className="mt-1 block text-[11px] font-semibold text-[#B45309]">Running for a long time</span> : null}</td>
                      <td className="px-3 py-2.5"><div>{fmtAt(r.start.at)}</div><Place g={r.start.gps} none="Location not available" /></td>
                      <td className="px-3 py-2.5">{r.end ? <><div>{fmtAt(r.end.at)}</div>{!r.end.locationInfo ? (r.end.gps ? <Place g={r.end.gps} /> : <span className="text-xs text-[#9CA3AF]">Location not available{r.end.locationUnavailable ? ` (${reason[r.end.locationUnavailable.reason] ?? r.end.locationUnavailable.reason})` : ""}</span>) : (() => { const n = endLocationNote(r.end); return <>{n.showGps ? <Place g={r.end.gps} /> : <span className="text-xs text-[#9CA3AF]">{n.fallback}</span>}{n.note ? <span className="block text-xs text-[#6B7280]">{n.note}</span> : null}</>; })()}</> : <span className="text-[#9CA3AF]">-</span>}</td>
                      <td className="px-3 py-2.5 tabular-nums font-medium">{hms(shown(r))}{(f.from || f.to) && r.durationMs !== r.applicableMs ? <span className="block text-[11px] font-normal text-[#9CA3AF]">full {hms(r.status === "ACTIVE" ? r.durationMs + drift : r.durationMs)}</span> : null}</td>
                      {canViewRoute ? <td className="px-3 py-2.5"><Button size="sm" variant="outline" onClick={() => setVerify(r)}><Route className="size-3.5" aria-hidden />Verify route</Button></td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-[#6B7280]">
              <span>{d.meta.total} session{d.meta.total === 1 ? "" : "s"}</span>
              <span className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={d.meta.page <= 1} onClick={() => setF({ ...f, page: d.meta.page - 1 })}>Previous</Button>
                Page {d.meta.page} of {Math.max(1, Math.ceil(d.meta.total / d.meta.limit))}
                <Button size="sm" variant="outline" disabled={d.meta.page * d.meta.limit >= d.meta.total} onClick={() => setF({ ...f, page: d.meta.page + 1 })}>Next</Button>
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Phase 3: the server's tracking state (kept apart from Active / Ended), with the last GPS evidence and the last heartbeat shown
 * separately, and pending sync. Older servers send no state: the earlier health pill is shown unchanged.
 */
function TrackingStateCell({ t }: { t: RecceSession["tracking"] }) {
  const v = stateView(t);
  const sync = syncView(t);
  return (
    <span className="mt-1 block space-y-0.5">
      {v ? <span title={v.hint}><Pill s={v} /></span> : <Pill s={HEALTH[t.health]} />}
      {v ? (
        <span className="block text-[11px] text-[#6B7280]">
          Last GPS: {t.lastGpsEvidenceAt ? fmtAt(t.lastGpsEvidenceAt) : "none yet"}
          <span className="block">Last heartbeat: {t.lastHeartbeatAt ? fmtAt(t.lastHeartbeatAt) : "not reported"}</span>
        </span>
      ) : null}
      {sync ? <span className={`block text-[11px] font-semibold ${sync.tone === "warn" ? "text-[#B45309]" : sync.tone === "ok" ? "text-[#047857]" : "text-[#9CA3AF]"}`}>{sync.label}</span> : null}
    </span>
  );
}
