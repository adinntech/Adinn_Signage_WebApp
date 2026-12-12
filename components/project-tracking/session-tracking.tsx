"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, OctagonX } from "lucide-react";
import { AllocationMap } from "@/components/allocation/map-loader";
import type { MapPin, MapRoute } from "@/components/allocation/map-view";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/states";
import { useForceEnd, useLiveView, useRecceSessions, useSessionRoute, useSessionVisits, useTrackingAlerts, type LivePerson } from "@/lib/api/recceSessions";
import { HEALTH, hms, Pill, useNow } from "./recce-sessions";
import { fmtAt } from "./ui";

const COLORS = ["#2563EB", "#9333EA", "#F97316", "#DB2777", "#0D9488", "#CA8A04", "#4F46E5", "#E11D48"];
type Sub = "details" | "route" | "visits" | "alerts";
const SUBS: { key: Sub; label: string }[] = [{ key: "details", label: "Tracking Details" }, { key: "route", label: "Route & Travel" }, { key: "visits", label: "Shop Visits" }, { key: "alerts", label: "Alerts" }];
const km = (m: number) => `${(m / 1000).toFixed(2)} km`;
const ago = (iso: string | null, now: number) => { if (!iso) return "-"; const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };

/** Project Live Tracking: where each person is (Live View) or where they went (History), on a map. Only this project's sessions. */
export function SessionTracking({ projectId, projectCode, initialSessionId, canForceEnd, onBack }: { projectId: string; projectCode: string; initialSessionId: string; canForceEnd: boolean; onBack: () => void }) {
  const now = useNow();
  const live = useLiveView(projectId);
  const sessions = useRecceSessions(projectId, { page: 1, limit: 100 });
  const [mode, setMode] = useState<"live" | "history">("live");
  const [filter, setFilter] = useState<"ALL" | "IN_HOUSE" | "VENDOR">("ALL");
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [sub, setSub] = useState<Sub>("details");
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState("");
  const force = useForceEnd(projectId);
  const current = sessions.data?.items.find((s) => s.id === sessionId);
  const route = useSessionRoute(projectId, sessionId, current?.status === "ACTIVE");
  const visits = useSessionVisits(projectId, sub === "visits" ? sessionId : null);
  const alerts = useTrackingAlerts(projectId, sub === "alerts" ? sessionId : null);

  const persons = useMemo(() => (live.data?.persons ?? []).filter((p) => filter === "ALL" || p.person.type === filter), [live.data, filter]);
  const colorOf = (id: string) => COLORS[Math.max(0, (live.data?.persons ?? []).findIndex((p) => p.person.id === id)) % COLORS.length]!;
  const selected: LivePerson | undefined = live.data?.persons.find((p) => p.sessionId === sessionId);

  const pins: MapPin[] = [];
  const routes: MapRoute[] = [];
  if (mode === "live") {
    for (const p of persons) if (p.lastLocation) pins.push({ id: `p-${p.sessionId}`, name: p.person.name, sub: `${p.lastLocation.stale ? "Last known (stale)" : "Live"} · ${ago(p.lastLocation.at, now)}`, lat: p.lastLocation.lat, lng: p.lastLocation.lng, color: p.lastLocation.stale ? "#94A3B8" : colorOf(p.person.id), label: p.person.name.slice(0, 1).toUpperCase() });
  } else if (route.data) {
    const pts = route.data.points;
    if (pts.length) {
      routes.push({ color: colorOf(selected?.person.id ?? ""), coords: pts.map((p) => [p.lat, p.lng] as [number, number]) });
      pins.push({ id: "start", name: "Start", sub: fmtAt(pts[0]!.at), lat: pts[0]!.lat, lng: pts[0]!.lng, color: "#16A34A", label: "S" });
      if (route.data.status === "ENDED") pins.push({ id: "end", name: "End", sub: fmtAt(pts[pts.length - 1]!.at), lat: pts[pts.length - 1]!.lat, lng: pts[pts.length - 1]!.lng, color: "#DC2626", label: "E" });
    }
  }
  for (const s of live.data?.shops ?? []) pins.push({ id: `s-${s.id}`, name: s.name || s.code, sub: s.code, lat: s.lat, lng: s.lng, color: "#64748B" });
  const stale = route.data?.tracking.stale;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden />Recce Sessions</Button>
        <h2 className="text-base font-bold text-[#111827]">Project Live Tracking · {projectCode}</h2>
        <div role="group" aria-label="View" className="ml-auto inline-flex overflow-hidden rounded-lg border border-[#E5E7EB]">
          {(["live", "history"] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`px-3 py-1.5 text-sm font-medium ${mode === m ? "bg-[#2563EB] text-white" : "bg-white text-[#374151]"}`}>{m === "live" ? "Live View" : "History"}</button>)}
        </div>
        <div role="group" aria-label="Team" className="inline-flex overflow-hidden rounded-lg border border-[#E5E7EB]">
          {(["ALL", "IN_HOUSE", "VENDOR"] as const).map((m) => <button key={m} type="button" onClick={() => setFilter(m)} aria-pressed={filter === m} className={`px-3 py-1.5 text-sm font-medium ${filter === m ? "bg-[#111827] text-white" : "bg-white text-[#374151]"}`}>{m === "ALL" ? "All" : m === "IN_HOUSE" ? "In-house" : "Vendor"}</button>)}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-2">
          <div className="overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm"><AllocationMap pins={pins} routes={routes} height={460} /></div>
          <p className="text-xs text-[#6B7280]">Grey pins are shops. {mode === "live" ? "Each person's pin is the last location the phone sent; a grey person pin is older than " + (live.data?.staleAfterMinutes ?? 15) + " minutes and is not live." : "The line joins the GPS samples of the selected session (estimated, not road distance)."}</p>
        </div>
        <aside className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" aria-label="People on this project">
          <h3 className="mb-2 text-sm font-semibold text-[#111827]">Assigned people</h3>
          {live.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : persons.length === 0 ? <p className="text-sm text-[#6B7280]">No sessions yet.</p> : (
            <ul className="space-y-2">
              {persons.map((p) => (
                <li key={p.sessionId}>
                  <button type="button" onClick={() => { setSessionId(p.sessionId); setSub("details"); }} className={`w-full rounded-xl border p-2.5 text-left ${p.sessionId === sessionId ? "border-[#2563EB] bg-[#EFF6FF]" : "border-[#EEF0F3] hover:bg-[#FAFAFB]"}`}>
                    <span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: colorOf(p.person.id) }} aria-hidden /><span className="text-sm font-semibold text-[#111827]">{p.person.name}</span><Pill s={p.status === "ACTIVE" ? HEALTH[p.tracking.health] : HEALTH.STOPPED} /></span>
                    <span className="mt-1 block text-xs text-[#6B7280]">{p.person.type === "VENDOR" ? `Vendor${p.person.vendorName ? ` · ${p.person.vendorName}` : ""}` : "In-house"} · {p.status === "ACTIVE" ? hms(p.durationMs + Math.max(0, now - new Date(live.data!.generatedAt).getTime())) : hms(p.durationMs)}</span>
                    <span className="block text-xs text-[#6B7280]">{p.lastLocation ? `Last location ${ago(p.lastLocation.at, now)}${p.lastLocation.stale ? " (stale)" : ""}` : "Location not available"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        <div role="tablist" aria-label="Tracking views" className="mb-3 flex gap-2 overflow-x-auto">
          {SUBS.map((s) => <button key={s.key} role="tab" type="button" aria-selected={sub === s.key} onClick={() => setSub(s.key)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${sub === s.key ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{s.label}</button>)}
          {canForceEnd && current?.status === "ACTIVE" ? <Button className="ml-auto" variant="outline" size="sm" onClick={() => setConfirm(true)}><OctagonX className="size-4" aria-hidden />Force End</Button> : null}
        </div>
        {!current ? <EmptyState title="Pick a person" description="Select a person on the right to see their session." /> : sub === "details" ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-[#6B7280]">Person</dt><dd className="font-semibold">{current.person.name}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Started</dt><dd>{fmtAt(current.start.at)}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Ended</dt><dd>{current.end ? fmtAt(current.end.at) : "Still running"}{current.forced ? ` (force ended: ${current.forced.reason})` : ""}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Duration</dt><dd className="tabular-nums">{hms(current.status === "ACTIVE" ? Math.max(0, now - new Date(current.start.at).getTime()) : current.durationMs)}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Tracking</dt><dd><Pill s={current.status === "ACTIVE" ? HEALTH[current.tracking.health] : HEALTH.STOPPED} /></dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last GPS</dt><dd>{current.tracking.lastFixAt ? `${fmtAt(current.tracking.lastFixAt)} (${ago(current.tracking.lastFixAt, now)})` : "Not available"}{stale ? <span className="ml-1 font-semibold text-[#B45309]">stale</span> : null}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last sync</dt><dd>{current.tracking.lastSyncAt ? fmtAt(current.tracking.lastSyncAt) : "-"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last problem</dt><dd>{current.tracking.failure ? `${current.tracking.failure.reason.replaceAll("_", " ").toLowerCase()} · ${fmtAt(current.tracking.failure.at)}` : "None reported"}</dd></div>
          </dl>
        ) : sub === "route" ? (
          route.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !route.data ? <p className="text-sm text-[#B91C1C]">Could not load the route.</p> : (
            <div className="space-y-2 text-sm">
              <p><strong className="tabular-nums">{km(route.data.distanceM)}</strong> travelled, estimated from GPS samples · {route.data.totalPoints} points{route.data.skippedPoints ? `, ${route.data.skippedPoints} ignored${route.data.skippedBy ? ` (${route.data.skippedBy.poorAccuracy} low accuracy, ${route.data.skippedBy.jump} impossible jump, ${route.data.skippedBy.duplicate} repeated, ${route.data.skippedBy.invalid} invalid)` : ""}` : ""}</p>
              <p className="text-xs text-[#6B7280]">{route.data.distanceNote}</p>
              <div className="max-h-64 overflow-auto rounded-xl border border-[#EEF0F3]"><table className="w-full text-xs"><thead><tr className="bg-[#F9FAFB] text-left"><th className="px-2 py-1.5">Time</th><th className="px-2 py-1.5">Source</th><th className="px-2 py-1.5">Accuracy</th><th className="px-2 py-1.5">Leg</th><th className="px-2 py-1.5">Sync</th></tr></thead>
                <tbody>{route.data.points.map((p, i) => <tr key={i} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1">{p.source}</td><td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{Math.round(p.legM)} m</td><td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : "On time"}</td></tr>)}</tbody></table></div>
            </div>
          )
        ) : sub === "visits" ? (
          visits.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !visits.data || visits.data.visits.length === 0 ? <EmptyState title="No shop visits recorded" description="A visit is recorded when the person opens a shop in the app while the project is started." /> : (
            <div className="space-y-2"><p className="text-xs text-[#6B7280]">{visits.data.note}</p>
              <table className="w-full text-sm"><thead><tr className="bg-[#F9FAFB] text-left text-xs"><th className="px-2 py-1.5">Shop</th><th className="px-2 py-1.5">Opened in app</th><th className="px-2 py-1.5">Exited</th><th className="px-2 py-1.5">Interaction time (estimated)</th><th className="px-2 py-1.5">GPS evidence (≤{visits.data.visits[0]!.gpsEvidence.radiusM} m)</th></tr></thead>
                <tbody>{visits.data.visits.map((v, i) => <tr key={`${v.siteId}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1.5 font-medium">{v.shopName || v.siteCode}<span className="block text-xs text-[#6B7280]">{v.siteCode}</span></td><td className="px-2 py-1.5">{fmtAt(v.openedAt)}</td><td className="px-2 py-1.5">{v.exitedAt ? fmtAt(v.exitedAt) : <span className="text-[#9CA3AF]">Unknown</span>}</td><td className="px-2 py-1.5 tabular-nums">{v.interactionMs > 0 ? `${Math.round(v.interactionMs / 60000)} min${v.interactionComplete ? "" : " + unknown"}` : <span className="text-[#9CA3AF]">Unknown</span>}{v.segments > 1 ? <span className="block text-[11px] text-[#9CA3AF]">{v.segments} app sessions</span> : null}</td><td className="px-2 py-1.5 text-xs">{!v.gpsEvidence.shopHasLocation ? "Shop has no saved location" : v.gpsEvidence.fixesNearby ? `${v.gpsEvidence.fixesNearby} nearby fix(es) · supporting only` : "No nearby fix"}</td></tr>)}</tbody></table></div>
          )
        ) : alerts.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !alerts.data || alerts.data.length === 0 ? <EmptyState title="No alerts" description="Tracking interruptions and long-running warnings appear here." /> : (
          <ul className="space-y-2 text-sm">{alerts.data.map((a) => <li key={a.id} className="rounded-xl border border-[#EEF0F3] p-2.5"><Pill s={a.status === "OPEN" ? { label: "Open", color: "#B91C1C", bg: "#FEF2F2" } : { label: "Resolved", color: "#047857", bg: "#ECFDF5" }} /> <strong className="ml-1">{a.type === "LONG_RUNNING" ? "Long-running session" : "Tracking interrupted"}</strong> · {a.person}<span className="block text-xs text-[#6B7280]">Opened {fmtAt(a.openedAt)}{a.resolvedAt ? ` · resolved ${fmtAt(a.resolvedAt)}` : ""}{a.reason ? ` · ${a.reason.replaceAll("_", " ").toLowerCase()}` : ""} · last GPS {fmtAt(a.lastFixAt)}</span></li>)}</ul>
        )}
      </div>
      <ConfirmDialog open={confirm} onOpenChange={(o) => { setConfirm(o); if (!o) setReason(""); }} title="Force End this session?" description="Force End" destructive confirmLabel="Force End" loading={force.isPending}
        onConfirm={async () => { if (reason.trim().length < 5) return; await force.mutateAsync({ sessionId, reason: reason.trim() }); setConfirm(false); setReason(""); }}>
        <p className="text-sm text-[#4B5563]">{current?.person.name}&apos;s session ends now. It is not marked Completed, no end location is recorded, and nothing on the phone is deleted. The phone stops tracking this project the next time it connects.</p>
        <label className="mt-3 block text-xs font-medium text-[#4B5563]">Reason (required, at least 5 characters)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-[#E5E7EB] p-2 text-sm" aria-label="Force End reason" />
        </label>
        {force.isError ? <p className="mt-2 text-xs text-[#B91C1C]">Could not end the session. Try again.</p> : null}
      </ConfirmDialog>
    </div>
  );
}
