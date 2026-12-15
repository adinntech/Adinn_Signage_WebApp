"use client";

import { memo, useCallback, useMemo, useState } from "react";
import { ArrowLeft, Eye, EyeOff, LocateFixed, Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { roadLabel, useLiveView, useOverallRoute, useSessionRoadRoutes, useSessionVisits, type LiveShop, type OverallSession, type SessionFilters, type ShopStatus } from "@/lib/api/recceSessions";
import { HEALTH, hms, Pill } from "./recce-sessions";
import { ShopCard } from "./session-tracking";
import { TrackingMap, type MapCommand, type MapPerson, type MapRoute, type MapShop } from "./tracking-map";
import { DaySelector, RoutePlayback, TotalTravel, useMapInstance } from "./route-playback";
import { segmentDetails } from "@/lib/tracking-segment";
import { SegmentCard } from "./segment-card";
import { RoadCoverageNote } from "./road-coverage";
import { allSampled, buildDays, dayColorOf, roadScope, scopeCoverage, scopeDistance, scopeRuns, splitTracksByDay, withRoadPath, type Track } from "@/lib/tracking-playback";
import { intervalPoints, stayGroups, stayMarkers, StayCard, TravelTimeline, type AnalysedSession, type PickedInterval } from "./travel-timeline";
import { fmtAt } from "./ui";

/** Twelve distinguishable colours; with the dashed variant that makes 24 styles. Picked from the session id: never changes on refresh. */
const PALETTE = ["#2563EB", "#16A34A", "#F97316", "#9333EA", "#DB2777", "#0D9488", "#CA8A04", "#4F46E5", "#DC2626", "#0891B2", "#65A30D", "#7C2D12"];
function styleOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const u = h >>> 0;
  return { color: PALETTE[u % PALETTE.length]!, dashed: Math.floor(u / PALETTE.length) % 2 === 1 };
}
const SHOP_COLOR: Record<ShopStatus, string> = { SUBMITTED: "#16A34A", PENDING: "#F59E0B", REWORK: "#DC2626", NOT_STARTED: "#94A3B8" };
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
const mins = (ms: number) => (ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
const labelOf = (s: OverallSession) => `${s.person.name} · Session ${s.number ?? "?"}`;
/** Points drawn for a session: the cleaned path (stationary jitter at one place, single outliers left out) unless Raw GPS is chosen. */
const drawnOf = (s: OverallSession, raw: boolean): MapRoute["points"] => (!raw && s.analysis ? s.analysis.path : s.points);
type Sub = "details" | "route" | "visits" | "alerts";
/** Most sessions one open Track Overall page may ask the road service for (cost protection; the rest stay cleaned GPS). */
const ROAD_MAX_SESSIONS = 12;

const MapBlock = memo(function MapBlock(props: React.ComponentProps<typeof TrackingMap>) { return <TrackingMap {...props} />; });

/** Track Overall: every session matching the Recce Sessions filters (all pages) on one map, each with its own colour and route. */
export function OverallTracking({ projectId, projectCode, filters, personName, onBack }: { projectId: string; projectCode: string; filters: SessionFilters; personName: string | null; onBack: () => void }) {
  const q = useOverallRoute(projectId, filters);
  const [shopId, setShopId] = useState<string | null>(null);
  const [shopIds, setShopIds] = useState<string[]>([]);
  const live = useLiveView(projectId, shopId); // shops + distance from each person to the chosen shop
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [picked, setSelected] = useState<string | null>(null);
  const [sub, setSub] = useState<Sub>("details");
  const [command, setCommand] = useState<MapCommand>({ kind: "fit", token: 0 });
  const issue = useCallback((kind: MapCommand["kind"], id?: string) => setCommand((c) => ({ kind, ...(id ? { id } : {}), token: c.token + 1 })), []);
  const d = q.data;
  const sessions = d?.sessions;
  // A new answer that no longer holds the chosen session means nothing is selected (no stale selection).
  const sel = sessions?.find((s) => s.id === picked) ?? null;
  const selected = sel ? sel.id : null;

  const [day, setDay] = useState<string | null>(null);
  const [gmap, onMap] = useMapInstance();
  const [replay, setReplay] = useState<string | null>(null);
  // Route view: estimated road (confirmed bike journeys only, when the server offers it), cleaned GPS or raw accepted GPS.
  const [view, setView] = useState<"road" | "clean" | "raw">("road");
  const raw = view === "raw";
  const [stayId, setStayId] = useState<string | null>(null);
  const [seg, setSeg] = useState<{ routeId: string; at: string } | null>(null);
  const [hl, setHl] = useState<PickedInterval | null>(null);
  // Estimated road route per visible session: asked once per session / point count (never on a timer, frame, zoom, pan or day change).
  const roadSessions = useMemo(() => (view === "road" ? (sessions ?? []).filter((s) => !hidden.has(s.id)).slice(0, ROAD_MAX_SESSIONS) : []), [view, sessions, hidden]);
  const roadQs = useSessionRoadRoutes(projectId, roadSessions.map((s) => ({ id: s.id, pointsKey: `${s.acceptedPoints}|${s.points[s.points.length - 1]?.at ?? ""}` })), view === "road");
  const roadStamp = roadQs.map((x) => x.dataUpdatedAt).join(",");
  const roadData = useMemo(() => {
    const m = new Map<string, NonNullable<(typeof roadQs)[number]["data"]>>();
    roadSessions.forEach((s, i) => { const r = roadQs[i]?.data; if (r && r.sessionId === s.id && r.enabled) m.set(s.id, r); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadSessions, roadStamp]);
  const roadLoading = view === "road" && roadQs.some((x) => x.isFetching);
  const roadOn = view === "road" && [...roadData.values()].some((r) => r.segments.some((x) => x.kind === "ROAD"));
  // Drawn points per session: cleaned / raw points, plus the road vertices between recorded points when the road view has them.
  const drawnFor = useCallback((s: OverallSession) => { const base = drawnOf(s, raw); if (view !== "road") return base; const r = roadData.get(s.id); return r ? withRoadPath(base, r.segments) : allSampled(base); }, [raw, view, roadData]);
  // Days come from every LOADED session (hidden ones included) so a day's colour never changes when sessions are hidden.
  const allTracks = useMemo<(Track & { personId: string })[]>(() => (sessions ?? []).map((s) => ({ id: s.id, personId: `${s.person.id}:${s.person.type}`, label: labelOf(s), color: styleOf(s.id).color, points: drawnOf(s, raw), distanceM: !raw && s.analysis ? s.analysis.summary.travelDistanceM : s.distanceM, thinned: s.points.length < s.acceptedPoints })), [sessions, raw]);
  const days = useMemo(() => buildDays(allTracks), [allTracks]);
  const dayInfo = days.find((x) => x.key === day) ?? null; // a day no longer in the data falls back to All Days
  const dayKey = dayInfo?.key ?? null;
  // Scope = visible sessions (or the chosen one) on the chosen day. Each session stays its own track (never joined).
  const scoped = useMemo(() => allTracks.filter((t) => !hidden.has(t.id) && (!selected || t.id === selected)), [allTracks, hidden, selected]);
  // Coverage of what is VISIBLE: visible (or the selected) sessions on the selected day; sessions without a road answer are counted below.
  const [showUnmatched, setShowUnmatched] = useState(false);
  const cov = useMemo(() => scopeCoverage(scoped.flatMap((t) => { const r = roadData.get(t.id); return r ? [{ segments: r.segments, gaps: r.gaps }] : []; }), dayKey), [scoped, roadData, dayKey]);
  const noRoadAnswer = scoped.filter((t) => !roadData.has(t.id)).length;
  // All Days: each session is split into its day parts so playback keeps every day in its own colour.
  const playBase = useMemo<Track[]>(() => scoped.map((t) => { const s = sessions?.find((x) => x.id === t.id); return s ? { ...t, points: drawnFor(s) } : t; }), [scoped, sessions, drawnFor]);
  const playTracks = useMemo<Track[]>(() => (dayInfo ? playBase.map((t) => ({ ...t, color: dayInfo.color })) : splitTracksByDay(playBase, days)), [playBase, dayInfo, days]);
  const travel = useMemo(() => scopeDistance(scoped, dayKey), [scoped, dayKey]);
  const roadTravel = useMemo(() => {
    if (!roadOn) return null;
    const parts = scoped.map((t) => roadScope(roadData.get(t.id)?.segments, dayKey));
    return { metres: parts.reduce((n, x) => n + x.metres, 0), roadPairs: parts.reduce((n, x) => n + x.roadPairs, 0), movingPairs: parts.reduce((n, x) => n + x.movingPairs, 0), complete: parts.every((x) => x.complete) };
  }, [roadOn, scoped, roadData, dayKey]);
  const combined = !filters.personId && new Set(scoped.map((t) => t.personId)).size > 1;
  const scopeKey = JSON.stringify([projectId, filters.personId ?? "", filters.type ?? "", filters.status ?? "", filters.from ?? "", filters.to ?? "", dayKey, selected, [...hidden].sort(), view, roadOn]);
  const replayOn = replay === scopeKey;

  // All Days: every segment in the colour of its day (END point rule); a chosen day: only that day's segments. Dash keeps sessions apart.
  const dayKeyList = days.map((x) => `${x.key}:${x.color}`).join(",");
  const routes = useMemo<MapRoute[]>(() => (sessions ?? []).filter((s) => !hidden.has(s.id)).flatMap((s): MapRoute[] => {
    const st = styleOf(s.id);
    if (!dayInfo) return [{ id: s.id, ...st, label: labelOf(s), points: drawnFor(s), start: s.start, end: s.end, colorOf: dayColorOf(days, st.color), colorKey: dayKeyList, hideSampled: view === "road" && !showUnmatched, pointMarkers: view !== "road" }];
    const pts = scopeRuns(drawnFor(s), dayInfo.key).flat();
    return pts.length ? [{ id: s.id, color: dayInfo.color, dashed: styleOf(s.id).dashed, label: `${labelOf(s)} · ${dayInfo.short}`, points: pts, start: null, end: null, hideSampled: view === "road" && !showUnmatched, pointMarkers: view !== "road" }] : [];
  }), [sessions, hidden, dayInfo, drawnFor, days, dayKeyList, view, showUnmatched]);
  // Stationary places of the visible sessions (or the chosen one) in scope; hidden during a replay and in Raw GPS view.
  const analysed = useMemo<AnalysedSession[]>(() => (sessions ?? []).filter((s) => s.analysis && !hidden.has(s.id) && (!selected || s.id === selected)).map((s) => ({ id: s.id, label: labelOf(s), personName: s.person.name, analysis: s.analysis! })), [sessions, hidden, selected]);
  const groups = useMemo(() => (raw ? [] : stayGroups(analysed, dayKey)), [analysed, dayKey, raw]);
  const stationary = useMemo(() => (replayOn ? [] : stayMarkers(groups)), [groups, replayOn]);
  const stay = groups.find((g) => g.id === stayId) ?? null;
  const pickStay = useCallback((id: string) => { setStayId(id); setShopId(null); setShopIds([]); }, []);
  // A clicked timeline row: a travel interval is drawn on top in yellow, a stay opens its card; the map moves to it (explicit action).
  const hlSession = hl ? analysed.find((s) => s.id === hl.sessionId) ?? null : null;
  const hlRoute = useMemo<MapRoute | null>(() => {
    if (!hl || !hlSession || hl.iv.kind !== "TRAVEL" || raw) return null;
    const pts = intervalPoints(hlSession.analysis, hl.iv);
    return pts.length > 1 ? { id: "__highlight", color: "#FACC15", label: "Selected travel interval", points: pts, start: null, end: null } : null;
  }, [hl, hlSession, raw]);
  // Clicked segment: its session's recorded pair (never another session), with that session's road segments when the road view is on.
  const segment = useMemo(() => { const s = seg ? sessions?.find((x) => x.id === seg.routeId) : null; return seg && s ? segmentDetails({ at: seg.at, points: drawnFor(s), segments: view === "road" ? roadData.get(s.id)?.segments : null, person: s.person.name, session: labelOf(s), days }) : null; }, [seg, sessions, drawnFor, view, roadData, days]);
  const pickSegment = useCallback((p: { routeId: string; at: string }) => { setSeg(p); setStayId(null); }, []);
  const mapRoutes = useMemo(() => (hlRoute ? [...routes, hlRoute] : routes), [routes, hlRoute]);
  const pickInterval = useCallback((p: PickedInterval | null) => {
    setHl(p);
    if (!p) return;
    const s = analysed.find((x) => x.id === p.sessionId);
    if (!s) return;
    if (p.iv.kind === "STATIONARY") { const id = p.iv.episodeId; const g = groups.find((x) => x.visits.some((v) => v.episode.id === id)); if (g) pickStay(g.id); }
    const pts = intervalPoints(s.analysis, p.iv);
    if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((x) => ({ lat: x.lat, lng: x.lng })), token: c.token + 1 }));
  }, [analysed, groups, pickStay]);
  const persons = useMemo<MapPerson[]>(() => (replayOn ? [] : sessions ?? []).filter((s) => !hidden.has(s.id) && s.lastLocation && s.status === "ACTIVE").map((s) => ({ id: s.id, name: s.person.name, color: styleOf(s.id).color, lat: s.lastLocation!.lat, lng: s.lastLocation!.lng, accuracy: s.lastLocation!.accuracy, stale: !s.lastLocation!.live, live: s.lastLocation!.live, interrupted: s.tracking.health === "INTERRUPTED" })), [sessions, hidden, replayOn]);
  const shopRows = live.data?.shops;
  const shops = useMemo<MapShop[]>(() => (shopRows ?? []).map((x) => ({ id: x.id, code: x.code, name: x.name, lat: x.lat, lng: x.lng, color: SHOP_COLOR[x.status] })), [shopRows]);
  const shop: LiveShop | null = shopRows?.find((x) => x.id === shopId) ?? null;
  const pickRoute = useCallback((id: string) => { setSelected(id); }, []);
  const pickShop = useCallback((ids: string[]) => { setShopIds(ids); setShopId(ids[0] ?? null); }, []);
  const people = useMemo(() => (live.data?.persons ?? []).filter((p) => (sessions ?? []).some((s) => s.person.id === p.person.id)), [live.data, sessions]);

  const range = filters.from || filters.to ? `${filters.from || "…"} → ${filters.to || "…"}` : "All dates";
  const visits = useSessionVisits(projectId, sub === "visits" ? selected : null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden />Recce Sessions</Button>
        <div>
          <h2 className="text-base font-bold text-[#111827]">Overall Tracking · {projectCode}{d?.project.name ? ` · ${d.project.name}` : ""}</h2>
          <p className="text-xs text-[#6B7280]">{personName ?? "Everyone"} · {range}{filters.type ? ` · ${filters.type === "VENDOR" ? "Vendor" : "In-house"}` : ""}{filters.status ? ` · ${filters.status === "ACTIVE" ? "Active" : "Ended"}` : ""}</p>
        </div>
      </div>
      {q.isError ? <p className="text-sm text-[#B91C1C]">Could not load the overall tracking.</p> : null}
      {d ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[["Matching sessions", String(d.totals.sessions)], ["Persons", String(d.totals.persons)], ["Combined session time", hms(d.totals.combinedApplicableMs)], ["Estimated travel", km(d.totals.distanceM)], ["Estimated stationary", mins(d.totals.stationaryMs)]].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm"><p className="text-xs text-[#6B7280]">{k}</p><p className="text-lg font-bold tabular-nums text-[#111827]">{v}</p></div>
          ))}
        </div>
      ) : null}
      {d && d.totals.persons > 1 ? <p className="text-xs text-[#6B7280]">Combined session time adds every person&apos;s session time together (two people working one hour = 2 h); it is not the elapsed project time. {d.totals.combinedApplicableMs !== d.totals.combinedFullMs ? `Full length of these sessions: ${hms(d.totals.combinedFullMs)}.` : ""}</p> : null}
      {d?.truncated ? <p className="rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">Only the latest {d.maxSessions} sessions (or a bounded number of GPS points) are drawn. Narrow the dates to see the rest.</p> : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => issue("fit")}><Maximize className="size-4" aria-hidden />Fit all</Button>
            <Button size="sm" variant="outline" disabled={!sel} onClick={() => sel && issue("route", sel.id)}><LocateFixed className="size-4" aria-hidden />Locate session</Button>
            <div role="group" aria-label="Route view" className="inline-flex overflow-hidden rounded-lg border border-[#E5E7EB] text-xs">
              {(["road", "clean", "raw"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-2.5 py-1.5 ${view === v ? "bg-[#111827] text-white" : "bg-white text-[#374151]"}`}>{v === "road" ? roadLabel([...roadData.values()]) : v === "clean" ? "Cleaned GPS" : "Raw GPS"}</button>)}
            </div>
            <span className="text-xs text-[#6B7280]">Zoom with the + / − buttons, the mouse wheel or a pinch; drag to move; full screen at the top right. The map stays where you leave it.</span>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
            <MapBlock key={projectId} persons={persons} shops={shops} route={[]} routeColor="#2563EB" routes={mapRoutes} selectedRouteId={selected} selectedPersonId={selected} selectedShopId={shopId} command={command} onPickPerson={pickRoute} onPickShop={pickShop} height={520} onMap={onMap} faded={replayOn} stationary={stationary} onPickStationary={pickStay} onPickSegment={pickSegment} />
            {segment && !stay && !shop ? (
              <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]"><div className="pointer-events-auto"><SegmentCard d={segment} onClose={() => setSeg(null)} /></div></div>
            ) : null}
            {stay && !shop ? (
              <div className="pointer-events-none absolute left-3 top-3 w-[min(380px,calc(100%-24px))]"><div className="pointer-events-auto"><StayCard group={stay} onClose={() => setStayId(null)} /></div></div>
            ) : null}
            {shop ? (
              <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]">
                <div className="pointer-events-auto"><ShopCard shops={shopRows?.filter((x) => shopIds.includes(x.id)) ?? [shop]} selected={shop} onSelect={(id) => setShopId(id)} onClose={() => { setShopId(null); setShopIds([]); }} people={people} /></div>
              </div>
            ) : null}
          </div>
          <DaySelector days={days} value={dayKey} onChange={setDay} />
          {view === "road" ? (
            <RoadCoverageNote cov={cov} scope={`${dayInfo ? dayInfo.label : "All days"} · ${scoped.length} visible session${scoped.length === 1 ? "" : "s"}`} label={roadLabel([...roadData.values()])} assumed={[...roadData.values()].some((r) => (r.coverage?.roadByBasis?.ASSUMED ?? 0) > 0)} publicTransport={[...roadData.values()].some((r) => (r.coverage?.roadByBasis?.PUBLIC_TRANSPORT_ESTIMATE ?? 0) > 0)} loading={roadLoading} showUnmatched={showUnmatched} onShowUnmatched={setShowUnmatched} onView={setView}>
              {noRoadAnswer && !roadLoading ? <span className="block text-[#B45309]">{noRoadAnswer} visible session{noRoadAnswer === 1 ? " has" : "s have"} no road answer ({roadQs.some((x) => x.isError) ? "road service could not be reached" : roadSessions.length < scoped.length ? `only the first ${ROAD_MAX_SESSIONS} visible sessions are routed` : "not enabled on the server"}); their GPS lines count as unmatched and are not in the totals above.</span> : null}
              {[...roadData.values()].find((r) => r.issue)?.issue ? <span className="block text-[#B45309]">Road service: {[...roadData.values()].find((r) => r.issue)!.issue === "DAILY_BUDGET_REACHED" ? "today's request budget is used up" : [...roadData.values()].find((r) => r.issue)!.issue}.</span> : null}
            </RoadCoverageNote>
          ) : null}
          <RoutePlayback map={gmap} tracks={playTracks} day={dayKey} scopeKey={scopeKey} onActiveChange={setReplay} road={roadOn} />
          <div className="flex flex-wrap items-center gap-2"><TotalTravel metres={travel.metres} combined={combined} approximate={travel.approximate} estimatedRoad={roadTravel} />{dayInfo ? <span className="inline-flex items-center gap-1 text-xs text-[#6B7280]"><span className="size-2.5 rounded-full" style={{ background: dayInfo.color }} aria-hidden />{dayInfo.label} only</span> : null}</div>
          <p className="text-xs text-[#6B7280]">S / E = each session&apos;s own Start and End. A session&apos;s route is never joined to another session, and a gap with no GPS is left open. Grey person = location not recent; orange ring = tracking interrupted. Points and accuracy circles are shown for the selected session. All Days colours each segment by its day (Day 01 orange, Day 02 blue, Day 03 green, Day 04 purple…). Cleaned GPS draws stationary jitter as one place (grey square + circle of the detection radius; a number = repeated visits) and leaves out single outliers; Raw GPS shows every accepted point. Estimated Road Route is a two-wheeler estimate between recorded samples (confirmed journey, declared bike, or an explicitly labelled assumption); public transport and unrouted intervals are sampled GPS joined by straight lines. Neither is proof of the road actually taken.</p>
        </div>
        <aside className="max-h-[600px] overflow-auto rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" aria-label="Sessions">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#111827]">Sessions</h3>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setHidden(new Set())}><Eye className="size-3.5" aria-hidden />Show all</Button>
            <Button size="sm" variant="outline" onClick={() => setHidden(new Set((sessions ?? []).map((s) => s.id)))}><EyeOff className="size-3.5" aria-hidden />Hide all</Button>
          </div>
          {q.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !sessions?.length ? <EmptyState title="No sessions" description="No session matches these filters." /> : (
            <ul className="space-y-2">
              {sessions.map((s) => {
                const st = styleOf(s.id);
                const on = !hidden.has(s.id);
                return (
                  <li key={s.id} className={`rounded-xl border p-2.5 ${s.id === selected ? "border-[#2563EB] bg-[#EFF6FF]" : "border-[#EEF0F3]"}`}>
                    <div className="flex items-start gap-2">
                      <input type="checkbox" checked={on} onChange={() => setHidden((h) => { const n = new Set(h); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} aria-label={`Show ${labelOf(s)}`} className="mt-1" />
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setSelected(s.id); if (on) issue("route", s.id); }}>
                        <span className="flex items-center gap-2"><span className="inline-block h-1 w-6 rounded" style={st.dashed ? { backgroundImage: `repeating-linear-gradient(90deg, ${st.color} 0 6px, transparent 6px 10px)` } : { background: st.color }} aria-hidden /><span className="truncate text-sm font-semibold text-[#111827]">{labelOf(s)}</span></span>
                        <span className="block text-xs text-[#6B7280]">{s.person.type === "VENDOR" ? `Vendor${s.person.vendorName ? ` · ${s.person.vendorName}` : ""}` : "In-house"} · <Pill s={s.status === "ACTIVE" ? HEALTH[s.tracking.health] : HEALTH.STOPPED} /></span>
                        <span className="block text-xs text-[#6B7280]">{fmtAt(s.startedAt)} → {s.endedAt ? fmtAt(s.endedAt) : "still running"}</span>
                        <span className="block text-xs text-[#6B7280]">{hms(s.durationMs)}{s.applicableMs !== s.durationMs ? ` (${hms(s.applicableMs)} in range)` : ""} · {s.acceptedPoints ? km(s.distanceM) : "No route data available"}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>

      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        <div role="tablist" aria-label="Overall tracking views" className="mb-3 flex flex-wrap items-center gap-2">
          {([["details", "Tracking Details"], ["route", "Route & Travel"], ["visits", "Shop Visits"], ["alerts", "Alerts"]] as const).map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={sub === k} onClick={() => setSub(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${sub === k ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{l}</button>)}
          <label className="ml-auto text-xs text-[#4B5563]">Session&nbsp;
            <select value={selected ?? ""} onChange={(e) => setSelected(e.target.value || null)} className="h-8 rounded-lg border border-[#E5E7EB] px-2 text-sm" aria-label="Session">
              <option value="">All matching sessions</option>
              {sessions?.map((s) => <option key={s.id} value={s.id}>{labelOf(s)}</option>)}
            </select>
          </label>
        </div>
        {!d ? null : sub === "details" ? (
          <div className="overflow-auto">
            <table className="w-full min-w-[900px] text-xs">
              <thead><tr className="bg-[#F9FAFB] text-left">{["Session", "Type", "Start", "End", "Duration", "In range", "Travel (est.)", "Stationary (est.)", "Last GPS", "Accuracy", "Tracking"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
              <tbody>{(sel ? [sel] : d.sessions).map((s) => (
                <tr key={s.id} className="border-t border-[#F3F4F6]">
                  <td className="px-2 py-1 font-medium">{labelOf(s)}</td><td className="px-2 py-1">{s.person.type === "VENDOR" ? "Vendor" : "In-house"}</td>
                  <td className="px-2 py-1">{fmtAt(s.startedAt)}</td><td className="px-2 py-1">{s.endedAt ? fmtAt(s.endedAt) : "Running"}</td>
                  <td className="px-2 py-1">{hms(s.durationMs)}</td><td className="px-2 py-1">{hms(s.applicableMs)}</td>
                  <td className="px-2 py-1">{s.acceptedPoints ? km(s.distanceM) : "No route data"}</td><td className="px-2 py-1">{mins(s.stationaryMs)}</td>
                  <td className="px-2 py-1">{s.lastLocation ? `${s.lastLocation.lat.toFixed(5)}, ${s.lastLocation.lng.toFixed(5)}${s.lastLocation.at ? ` · ${fmtAt(s.lastLocation.at)}` : ""}${s.lastLocation.live ? "" : " (not recent)"}` : "Not available"}</td>
                  <td className="px-2 py-1">{s.lastLocation ? `±${Math.round(s.lastLocation.accuracy)} m` : "-"}</td>
                  <td className="px-2 py-1">{s.status === "ACTIVE" ? s.tracking.health : "STOPPED"}{s.tracking.failure ? ` · ${s.tracking.failure.reason}` : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : sub === "route" ? (
          <div className="space-y-2 text-xs">
            <TravelTimeline sessions={analysed} day={dayKey} picked={hlSession ? hl!.key : null} onPick={pickInterval} />
            <p className="text-[#6B7280]">{d.note} Distances are calculated from every accepted point; the map may draw fewer points for long sessions.</p>
            <div className="max-h-80 overflow-auto rounded-xl border border-[#EEF0F3]">
              <table className="w-full min-w-[800px]">
                <thead><tr className="bg-[#F9FAFB] text-left">{["Session", "Captured", "Coordinates", "Accuracy", "Quality", "Leg (est.)", "Sync"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
                <tbody>{(sel ? [sel] : d.sessions).flatMap((s) => s.points.map((p, i) => (
                  <tr key={`${s.id}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{labelOf(s)}</td><td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</td><td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{p.quality === "PREFERRED" ? "Preferred" : p.quality === "ACCEPTABLE" ? "Acceptable" : p.quality === "LOW" ? "Low accuracy" : "-"}</td><td className="px-2 py-1">{i === 0 ? "-" : `${p.legM} m`}</td><td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : "On time"}</td></tr>
                )))}</tbody>
              </table>
            </div>
            {(sel ? [sel] : d.sessions).filter((s) => s.skippedPoints || s.missingIntervals.length).map((s) => (
              <p key={s.id} className="rounded-lg bg-[#FFFBEB] p-2 text-[#92400E]">{labelOf(s)}: {s.skippedPoints} point(s) not used ({s.skippedBy.poorAccuracy} low accuracy, {s.skippedBy.jump} impossible jump, {s.skippedBy.duplicate} repeated, {s.skippedBy.invalid} invalid){s.missingIntervals.length ? `; ${s.missingIntervals.length} gap(s) without GPS: ${s.missingIntervals.slice(-3).map((g) => `${fmtAt(g.from)} → ${fmtAt(g.to)}`).join("; ")}` : ""}.</p>
            ))}
          </div>
        ) : sub === "visits" ? (
          !sel ? <p className="text-sm text-[#6B7280]">Choose a session above to see its shop visits (interaction time in the app, not a confirmed physical visit).</p>
            : visits.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !visits.data?.visits.length ? <p className="text-sm text-[#6B7280]">No shop was opened during this session.</p> : (
              <div className="overflow-auto"><table className="w-full min-w-[700px] text-xs">
                <thead><tr className="bg-[#F9FAFB] text-left">{["Shop", "Assigned to", "Opened", "Exited", "Interaction (est.)", "Recce status"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
                <tbody>{visits.data.visits.map((v, i) => { const row = shopRows?.find((x) => x.id === v.siteId); return (
                  <tr key={i} className="border-t border-[#F3F4F6]"><td className="px-2 py-1"><button type="button" className="text-[#2563EB] hover:underline" onClick={() => { setShopId(v.siteId); setShopIds([v.siteId]); issue("shop", v.siteId); }}>{v.shopName || v.siteCode}</button></td><td className="px-2 py-1">{row?.assignedName ?? "-"}</td><td className="px-2 py-1">{fmtAt(v.openedAt)}</td><td className="px-2 py-1">{v.exitedAt ? fmtAt(v.exitedAt) : "Unknown"}</td><td className="px-2 py-1">{v.interactionMs ? mins(v.interactionMs) : "-"}</td><td className="px-2 py-1">{row?.status ?? "-"}</td></tr>
                ); })}</tbody>
              </table><p className="mt-1 text-[11px] text-[#9CA3AF]">{visits.data.note} Click a shop for its card and report PDF.</p></div>
            )
        ) : (
          <div className="overflow-auto"><table className="w-full min-w-[600px] text-xs">
            <thead><tr className="bg-[#F9FAFB] text-left">{["Session", "Alert", "Reason", "Opened", "Resolved", "Status"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
            <tbody>{(sel ? [sel] : d.sessions).flatMap((s) => s.alerts.map((a, i) => (
              <tr key={`${s.id}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{labelOf(s)}</td><td className="px-2 py-1">{a.type === "TRACKING_INTERRUPTED" ? "GPS not updated" : "Long session"}</td><td className="px-2 py-1">{a.reason.replaceAll("_", " ").toLowerCase()}</td><td className="px-2 py-1">{fmtAt(a.openedAt)}</td><td className="px-2 py-1">{a.resolvedAt ? fmtAt(a.resolvedAt) : "-"}</td><td className="px-2 py-1">{a.status === "OPEN" ? "Open" : "Resolved"}</td></tr>
            )))}</tbody>
          </table>{!(sel ? [sel] : d.sessions).some((s) => s.alerts.length) ? <p className="mt-2 text-sm text-[#6B7280]">No tracking alerts.</p> : null}</div>
        )}
      </div>
    </div>
  );
}
