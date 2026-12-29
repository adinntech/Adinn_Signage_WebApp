"use client";

import { useRouteMatchEvents } from "@/lib/use-route-match";
import { useMemo, useState } from "react";
import { AlertTriangle, MapPinned, Route as RouteIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useRequestEstimate, useRequestRoadMatch, useReviewGap, useRouteVerification, type RouteGap, type RouteVerification } from "@/lib/api/recceSessions";
import {
  apiStatusText, autoMatchText, defaultLayers, distanceRows, durationText, GAP_REASON_TEXT, GAP_STATUS_TEXT, gapNeedsReview, gapReviewBody, gapReviewProblem, km,
  hasRoadMatch, LAYER_COLOR, LAYER_SHORT, LAYER_TEXT, matchQualityRows, rawRuns, reasonText, UNCERTAIN_COLOR, uncertainRuns, verificationLines, type GapReviewInput, type VerifyLayer, type VerifyLine,
} from "@/lib/route-verify";
import { recordedPoints } from "@/lib/recorded-points";
import { CHECKPOINT_STATUS_TEXT, checkpointStatus } from "@/lib/stationary-checkpoints";
import { TrackingMap, type MapCheckpoint, type MapCommand, type MapPerson, type MapRoute, type MapStationary } from "./tracking-map";

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-");
const NOOP = () => {};
/** Verification lines as map routes. Every point carries the same time, so the map never splits or orders them again. */
export const asMapRoutes = (lines: VerifyLine[], at: string): MapRoute[] => lines.map((l) => ({ id: l.id, color: l.color, label: l.label, dashed: l.dashed, arrows: l.arrows, pointMarkers: false, start: null, end: null, points: l.path.map((p) => ({ ...p, accuracy: 0, at })) }));

/** Independent on / off buttons of the map layers. */
export function LayerBar({ keys, layers, onToggle, disabled }: { keys: VerifyLayer[]; layers: Record<VerifyLayer, boolean>; onToggle: (k: VerifyLayer, on: boolean) => void; disabled?: Partial<Record<VerifyLayer, string>> }) {
  const line = (k: VerifyLayer) => (k === "roads" ? { borderColor: LAYER_COLOR.roads } : k === "estimate" ? { borderColor: LAYER_COLOR.estimate, borderStyle: "dashed" } : k === "gaps" ? { borderColor: LAYER_COLOR.gap, borderStyle: "dashed" } : null);
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Map layers">
      {keys.map((k) => {
        const why = disabled?.[k];
        const mark = line(k);
        return (
          <label key={k} title={why ?? LAYER_TEXT[k]} className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${why ? "cursor-not-allowed border-[#E5E7EB] text-[#9CA3AF]" : layers[k] ? "cursor-pointer border-[#93C5FD] bg-[#EFF6FF] text-[#102449]" : "cursor-pointer border-[#E5E7EB] text-[#374151]"}`}>
            <input type="checkbox" checked={layers[k] && !why} disabled={!!why} onChange={(e) => onToggle(k, e.target.checked)} />
            {mark ? <span className="inline-block h-0 w-4 border-t-[3px]" style={mark} aria-hidden /> : k === "raw" ? <span className="inline-block size-2 rounded-full" style={{ background: LAYER_COLOR.raw }} aria-hidden /> : null}
            {LAYER_SHORT[k]}
          </label>
        );
      })}
    </div>
  );
}
export const UncertainKey = () => <span className="inline-flex items-center gap-1 text-[11px] text-[#4B5563]"><span className="inline-block h-0 w-4 border-t-[3px] border-dashed" style={{ borderColor: UNCERTAIN_COLOR }} aria-hidden />Uncertain road (raw GPS shown)</span>;
export const TRAFFIC_NOTE = "Traffic shows Google's conditions right now where Google has data. It is not the traffic during the recce and not evidence of the route.";

const NEVER_SPLIT = Number.MAX_SAFE_INTEGER; // the layers below are already split at gaps (raw) or are provider geometry

/**
 * Route Verification (Operations / Coordinator / Super Admin). Reads only cached server data when opened; Google is called only by the two
 * explicit buttons (server idempotent + daily budget). Each geometry is its own layer; nothing is merged or invented.
 */
/** `canRecompute` false = read-only (Client Service): the layers and results are shown, the Google request and gap review buttons are not. The server refuses them too. */
export function RouteVerificationModal({ projectId, sessionId, title, onClose, canRecompute = true }: { projectId: string; sessionId: string; title: string; onClose: () => void; canRecompute?: boolean }) {
  const q = useRouteVerification(projectId, sessionId);
  useRouteMatchEvents(projectId, sessionId);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Route verification · ${title}`} description="Raw GPS, Google road-matched and estimated routes are shown separately. Route gaps are never drawn as travel." className="max-w-6xl">
      {q.isLoading ? <Skeleton className="h-[520px] w-full" /> : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Body projectId={projectId} sessionId={sessionId} v={q.data} canRecompute={canRecompute} />}
    </Modal>
  );
}

function Body({ projectId, sessionId, v, canRecompute }: { projectId: string; sessionId: string; v: RouteVerification; canRecompute: boolean }) {
  const toast = useToast();
  const matched = hasRoadMatch(v);
  const [picked, setPicked] = useState<Partial<Record<VerifyLayer, boolean>>>({}); // only what the user changed; the rest follows the data
  const layers = useMemo(() => ({ ...defaultLayers(matched), ...picked }), [matched, picked]);
  const [trafficError, setTrafficError] = useState<string | null>(null);
  const uncertain = uncertainRuns(v);
  const roads = useRequestRoadMatch(projectId, sessionId);
  const estimate = useRequestEstimate(projectId, sessionId);
  const roadsCfg = apiStatusText(v.config.roads);
  const estCfg = apiStatusText(v.config.estimate);

  const routes = useMemo<MapRoute[]>(() => {
    const out: MapRoute[] = [];
    // The thin line between raw readings only helps while no matched route is drawn; the readings themselves are markers.
    if (layers.raw && !(layers.roads && matched)) rawRuns(v.raw.points, v.gaps).forEach((run, i) => out.push({ id: `raw-${i}`, color: LAYER_COLOR.raw, label: LAYER_TEXT.raw, points: run, start: null, end: null, pointMarkers: false }));
    return [...out, ...asMapRoutes(verificationLines(v, layers), v.startedAt)];
  }, [layers, matched, v]);
  const recorded = useMemo(() => (layers.raw ? recordedPoints([{ id: v.sessionId, personName: "Recorded GPS", sessionLabel: "this session", points: v.raw.points.map((p) => ({ ...p, source: "PERIODIC" })) }], null, () => LAYER_COLOR.raw).points : []), [layers.raw, v]);
  const checkpoints = useMemo<MapCheckpoint[]>(() => {
    const seen = new Set<string>();
    return (v.stationaryCheckpoints ?? []).flatMap((c) => {
      if (c.status !== "CAPTURED" || c.lat == null || c.lng == null) return []; // no location = no marker
      const first = !seen.has(c.episodeId);
      seen.add(c.episodeId);
      return [{ id: `${c.episodeId}:${c.checkpointSeq}`, lat: c.lat, lng: c.lng, label: String(c.checkpointSeq), warn: c.outsideRadius, radiusM: first && layers.radius ? (v.stationaryRadiusM ?? 25) : null, title: `Stationary checkpoint #${c.checkpointSeq} · ${fmt(c.capturedAt)} · ±${Math.round(c.accuracy ?? 0)} m · ${CHECKPOINT_STATUS_TEXT[checkpointStatus(c)]}` }];
    });
  }, [layers.radius, v]);
  const stationary = useMemo<MapStationary[]>(() => (layers.stationary ? v.stationary.filter((s) => s.anchor).map((s, i) => ({ id: `st-${i}`, lat: s.anchor!.lat, lng: s.anchor!.lng, radiusM: layers.radius ? (v.stationaryRadiusM ?? 25) : 0, color: "#475569", title: `Stationary ${fmt(s.from)} – ${fmt(s.to)} · ${durationText(s.durationMs)}`, label: "S" })) : []), [layers.stationary, layers.radius, v.stationary, v.stationaryRadiusM]);
  const persons = useMemo<MapPerson[]>(() => {
    const out: MapPerson[] = [];
    if (v.start && layers.start) out.push({ id: "start", name: "Session start", color: "#16A34A", lat: v.start.lat, lng: v.start.lng, stale: false, live: false });
    if (v.end && layers.end) out.push({ id: "end", name: "Session end", color: "#DC2626", lat: v.end.lat, lng: v.end.lng, stale: false, live: false });
    return out;
  }, [layers.start, layers.end, v.start, v.end]);
  const [command, setCommand] = useState<MapCommand>(() => ({ kind: "area", points: [...v.raw.points, ...(v.start ? [v.start] : []), ...(v.end ? [v.end] : [])], token: 1 }));
  const show = (path: [number, number][]) => setCommand((c) => ({ kind: "area", points: path.map(([lat, lng]) => ({ lat, lng })), token: c.token + 1 }));

  const run = async (kind: "roads" | "estimate") => {
    try {
      const r = kind === "roads" ? await roads.mutateAsync() : await estimate.mutateAsync(undefined);
      if (r.status === "CONFIGURATION_REQUIRED") toast(r.setup ?? "Configuration required on the server.", "error");
      else if (r.status === "DISABLED") toast("This Google API is disabled on the server.", "error");
      else if (r.status === "BUDGET_EXCEEDED") toast("Daily request limit reached. Try again tomorrow.", "error");
      else toast(r.cached ? "Cached result shown (no new Google request)." : `Request finished: ${r.status}.`);
      setPicked((l) => ({ ...l, [kind]: true }));
    } catch (e) { toast(errorMessage(e), "error"); }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-3">
        <LayerBar keys={Object.keys(LAYER_TEXT) as VerifyLayer[]} layers={layers} onToggle={(k, on) => setPicked((l) => ({ ...l, [k]: on }))} disabled={v.estimate ? undefined : { estimate: "No estimated route was requested for this session" }} />
        {!matched ? <p role="status" className="rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">No verified road match for this session, so the recorded GPS readings are shown. Straight lines between readings are not the road travelled.</p> : null}
        {v.roadMatch?.outdated ? <p role="status" className="rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">New readings arrived or the matching rules changed after this road match. Match again to update it.</p> : null}
        {layers.traffic ? <p className="text-[11px] text-[#6B7280]">{trafficError ?? TRAFFIC_NOTE}</p> : null}
        <TrackingMap persons={persons} shops={[]} route={[]} routeColor={LAYER_COLOR.raw} selectedPersonId={null} selectedShopId={null} command={command} onPickPerson={NOOP} onPickShop={NOOP} height={480} routes={routes} gapMs={NEVER_SPLIT} stationary={stationary} recorded={recorded} recordedKey={v.sessionId} checkpoints={layers.checkpoints ? checkpoints : []} traffic={layers.traffic} onTrafficError={setTrafficError} />
        {uncertain.length ? <UncertainKey /> : null}
        <p className="text-[11px] text-[#6B7280]">Map data and road results © {v.config.attribution}. {v.notes.cache}</p>
        {v.raw.thinned ? <p className="text-xs text-[#92400E]">Raw GPS is thinned for drawing ({v.raw.points.length} of {v.raw.total} readings shown); distances use every reading.</p> : null}
        {uncertain.length ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold text-[#111827]">Uncertain road sections ({uncertain.length})</h3>
            <p className="mb-2 text-[11px] text-[#6B7280]">The recorded GPS does not support one road here. These sections are not counted in the road-matched distance.</p>
            <ul className="max-h-56 divide-y divide-[#F3F4F6] overflow-auto rounded-lg border border-[#E5E7EB] text-xs">
              {uncertain.map((r, i) => (
                <li key={`${r.from}-${i}`} className="flex items-start gap-2 px-2 py-1.5">
                  <div className="min-w-0 flex-1"><p className="text-[#111827]">{fmt(r.from)} – {fmt(r.to)} · {r.readings} readings</p><p className="text-[#6B7280]">{reasonText(r.reasons)}</p></div>
                  <Button size="sm" variant="outline" disabled={!r.path.length} onClick={() => show(r.path)}>Show</Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <GapList projectId={projectId} sessionId={sessionId} gaps={v.gaps} note={v.notes.gaps} readOnly={!canRecompute} />
      </div>
      <aside className="space-y-3">
        <section className="rounded-lg border border-[#E5E7EB] p-3">
          <h3 className="mb-2 text-sm font-semibold text-[#111827]">Distances (kept separate)</h3>
          <dl className="space-y-1.5 text-xs">
            {distanceRows(v).map((r) => (
              <div key={r.key}><div className="flex justify-between gap-2"><dt className="text-[#4B5563]">{r.label}</dt><dd className="font-semibold tabular-nums text-[#111827]">{r.value}</dd></div><p className="text-[11px] text-[#9CA3AF]">{r.hint}</p></div>
            ))}
          </dl>
          <h3 className="mb-1 mt-3 text-sm font-semibold text-[#111827]">Road match quality</h3>
          <dl className="space-y-1 text-xs">
            {matchQualityRows(v).map((r) => <div key={r.label} className="flex justify-between gap-2"><dt className="text-[#4B5563]">{r.label}</dt><dd className="font-semibold tabular-nums text-[#111827]">{r.value}</dd></div>)}
            <div className="flex justify-between gap-2"><dt className="text-[#4B5563]">Last road matching</dt><dd className="text-right font-semibold text-[#111827]">{v.roadMatch ? fmt(v.roadMatch.finishedAt ?? v.roadMatch.startedAt) : "Not requested"}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-[#4B5563]">Automatic matching</dt><dd className="text-right font-semibold text-[#111827]">{autoMatchText(v.autoMatch)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-[#4B5563]">Last Google request</dt><dd className="text-right font-semibold text-[#111827]">{v.lastAttempt ? `${v.lastAttempt.status}${v.lastAttempt.error ? ` (${v.lastAttempt.error})` : ""}` : "None"}</dd></div>
          </dl>
          <p className="mt-2 text-[11px] text-[#6B7280]">Gaps: {v.counts.gaps} · needing review: {v.counts.unresolved} · missing in received sequence: {v.sync.missingSequence} · distance rules v{v.distanceVersion}</p>
        </section>
        <ApiCard
          icon={<RouteIcon className="size-4" aria-hidden />} title={LAYER_TEXT.roads} cfg={roadsCfg} usage={v.usage.roads}
          detail={v.roadMatch ? `${v.roadMatch.status} · ${v.roadMatch.matchedPoints}/${v.roadMatch.inputPoints} readings matched · ${v.roadMatch.requests} request(s) · ${km(v.roadMatch.distanceM)} · processing v${v.roadMatch.processingVersion}${v.roadMatch.error ? ` · ${v.roadMatch.error}` : ""} · ${fmt(v.roadMatch.startedAt)}` : "Not requested for this session."}
          note={v.notes.roads} busy={roads.isPending} disabled={roadsCfg.tone !== "ok" && v.config.roads.status !== "MOCK"} action="Match recorded GPS to roads" onRun={() => run("roads")} readOnly={!canRecompute}
        />
        <ApiCard
          icon={<MapPinned className="size-4" aria-hidden />} title={LAYER_TEXT.estimate} cfg={estCfg} usage={v.usage.estimate}
          detail={v.estimate ? `${v.estimate.status} · ${v.estimate.travelMode} · ${v.estimate.points.length} point(s) · path ${km(v.estimate.pathLengthM)}${v.estimate.google?.distanceM != null ? ` · Google ${km(v.estimate.google.distanceM)}` : ""}${v.estimate.error ? ` · ${v.estimate.error}` : ""} · ${fmt(v.estimate.startedAt)}` : "Not requested for this session."}
          note={v.notes.estimate} busy={estimate.isPending} disabled={estCfg.tone !== "ok" && v.config.estimate.status !== "MOCK"} action="Estimate route (start → opened shops → end)" onRun={() => run("estimate")} readOnly={!canRecompute}
        />
      </aside>
    </div>
  );
}

function ApiCard({ icon, title, cfg, usage, detail, note, busy, disabled, action, onRun, readOnly }: {
  icon: React.ReactNode; title: string; cfg: ReturnType<typeof apiStatusText>; usage: { requests: number; dailyLimit: number }; detail: string; note: string;
  busy: boolean; disabled: boolean; action: string; onRun: () => void; readOnly?: boolean;
}) {
  const tone = cfg.tone === "ok" ? "text-[#047857]" : cfg.tone === "warn" ? "text-[#B45309]" : "text-[#6B7280]";
  return (
    <section className="rounded-lg border border-[#E5E7EB] p-3 text-xs">
      <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-[#111827]">{icon}{title}</h3>
      <p className={tone}>{cfg.label} · today {usage.requests}/{usage.dailyLimit} requests</p>
      {cfg.setup ? <p className="mt-1 flex gap-1 rounded bg-[#FFFBEB] p-2 text-[#92400E]"><AlertTriangle className="size-3.5 shrink-0" aria-hidden />{cfg.setup}</p> : null}
      <p className="mt-1 text-[#374151]">{detail}</p>
      <p className="mt-1 text-[11px] text-[#9CA3AF]">{note}</p>
      {readOnly ? <p className="mt-2 text-[11px] text-[#6B7280]">View only. Recce Operations or Admin can request a new match.</p> : <Button size="sm" variant="outline" className="mt-2 w-full" loading={busy} disabled={disabled || busy} onClick={onRun}>{action}</Button>}
    </section>
  );
}

function GapList({ projectId, sessionId, gaps, note, readOnly }: { projectId: string; sessionId: string; gaps: RouteGap[]; note: string; readOnly?: boolean }) {
  const [open, setOpen] = useState<RouteGap | null>(null);
  if (!gaps.length) return <p className="text-xs text-[#6B7280]">No route gaps in this session.</p>;
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-[#111827]">Route gaps</h3>
      <p className="mb-2 text-[11px] text-[#6B7280]">{note}</p>
      <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
        <table className="w-full text-xs">
          <thead className="bg-[#F9FAFB] text-left text-[#6B7280]"><tr><th className="px-2 py-1.5">From – To</th><th className="px-2 py-1.5">Duration</th><th className="px-2 py-1.5">Reason</th><th className="px-2 py-1.5 text-right">Straight line</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5" /></tr></thead>
          <tbody>
            {gaps.map((g) => (
              <tr key={g.id} className="border-t border-[#F3F4F6] align-top">
                <td className="px-2 py-1.5">{fmt(g.from)} – {fmt(g.to)}</td>
                <td className="px-2 py-1.5 tabular-nums">{durationText(g.durationMs)}</td>
                <td className="px-2 py-1.5">{GAP_REASON_TEXT[g.reason]}{g.heartbeats ? <span className="block text-[11px] text-[#9CA3AF]">{g.heartbeats} heartbeat(s)</span> : null}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{km(g.straightM)}</td>
                <td className="px-2 py-1.5">{GAP_STATUS_TEXT[g.status]}{g.review ? <span className="block text-[11px] text-[#6B7280]">{g.review.distanceM != null ? `${km(g.review.distanceM)} · ` : ""}{g.review.note} · {g.review.role ?? ""} {fmt(g.review.at)}</span> : null}</td>
                <td className="px-2 py-1.5">{g.reason !== "STATIONARY" && !readOnly ? <Button size="sm" variant={gapNeedsReview(g) ? "default" : "outline"} onClick={() => setOpen(g)}>{gapNeedsReview(g) ? "Review" : "Change"}</Button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && <GapReviewModal key={open.id} projectId={projectId} sessionId={sessionId} gap={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function GapReviewModal({ projectId, sessionId, gap, onClose }: { projectId: string; sessionId: string; gap: RouteGap; onClose: () => void }) {
  const toast = useToast();
  const save = useReviewGap(projectId, sessionId);
  const [i, setI] = useState<GapReviewInput>({ status: "", distanceKm: "", note: "" });
  const problem = gapReviewProblem(i);
  const submit = async () => {
    if (problem || !i.status) return;
    try { await save.mutateAsync({ gapId: gap.id, ...gapReviewBody(i) }); toast("Gap review saved. Earlier decisions stay in the history."); onClose(); } catch (e) { toast(errorMessage(e), "error"); }
  };
  return (
    <Modal open onOpenChange={(o) => !o && !save.isPending && onClose()} title="Review route gap" description={`${fmt(gap.from)} – ${fmt(gap.to)} · ${GAP_REASON_TEXT[gap.reason]} · straight line ${km(gap.straightM)}`} className="max-w-md" persistent
      footer={<><Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button><Button onClick={submit} loading={save.isPending} disabled={!!problem}>Save review</Button></>}>
      <div className="space-y-3 text-sm">
        <label className="block space-y-1 text-xs font-medium text-[#4B5563]">Decision
          <Select value={i.status} onChange={(e) => setI({ ...i, status: e.target.value as GapReviewInput["status"] })} aria-label="Decision">
            <option value="">Select</option>
            <option value="VERIFIED_TRAVEL">Verified travel (enter the distance you accept)</option>
            <option value="NOT_TRAVEL">Not travel</option>
            <option value="UNRESOLVED">Unresolved</option>
          </Select>
        </label>
        {i.status === "VERIFIED_TRAVEL" ? (
          <label className="block space-y-1 text-xs font-medium text-[#4B5563]">Accepted distance (km)
            <input type="number" min={0} max={500} step="0.01" inputMode="decimal" value={i.distanceKm} onChange={(e) => setI({ ...i, distanceKm: e.target.value })} className="h-9 w-full rounded-md border border-[#D1D5DB] px-2 text-sm" aria-label="Accepted distance in km" />
            <span className="block font-normal text-[#9CA3AF]">The straight line ({km(gap.straightM)}) is a reference only, never filled in for you.</span>
          </label>
        ) : null}
        <label className="block text-xs font-medium text-[#4B5563]">Note <span className="text-[#DC2626]">*</span>
          <Textarea value={i.note} maxLength={500} rows={3} onChange={(e) => setI({ ...i, note: e.target.value })} className="mt-1" />
        </label>
        {problem && (i.status || i.note) ? <p className="text-xs text-[#B42318]">{problem}</p> : null}
      </div>
    </Modal>
  );
}
