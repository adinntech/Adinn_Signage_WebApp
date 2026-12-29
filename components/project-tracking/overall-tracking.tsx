"use client";

import { useRouteMatchEvents } from "@/lib/use-route-match";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize, OctagonX } from "lucide-react";
import { CurrentLocationButton } from "./current-location";
import { manualTitle } from "@/lib/capture-status";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { roadDisabledText, useForceEnd, useLiveView, type SessionRoadRoute, useOverallRoute, useRoadRouteStates, useRoadScope, useRouteVerification, useSessionVisits, type LiveShop, type OverallSession, type SessionFilters } from "@/lib/api/recceSessions";
import { hms } from "./recce-sessions";
import { ShopCard } from "./session-tracking";
import { shopPinColor } from "@/lib/shop-visit";
import { pickRecorded, recordedPoints } from "@/lib/recorded-points";
import { PROVISIONAL_ROUTE_COLOR, TrackingMap, UNCERTAIN_ROUTE_COLOR, type MapCommand, type MapPerson, type MapRoute, type MapShop } from "./tracking-map";
import { useMapInstance } from "./route-playback";
import { QueueStep, SessionToolbar } from "./session-view";
import { LoadedRoutes } from "./loaded-routes";
import { routeEntry, type RouteEntry, type RouteMode } from "@/lib/route-replay";
import { JOURNEY_REASON_TEXT, splitJourneys } from "@/lib/route-journeys";
import { sessionsOfPerson, advanceQueue, liveQueryFilters, ALL, assignColors, cancelQueue, groupKey, groupKeysOldestFirst, dayOptions, EMPTY_SELECTION, EVERYONE, normalizeSelection, peopleOf, personKeyOf, personOptions, queuePerson, queueValid, routeGroups, scopedSessions, sessionName, sessionOfGroup, sessionOptions, startQueue, type LoadQueue, type QueueOutcome, type Selection } from "@/lib/session-selection";
import { segmentDetails } from "@/lib/tracking-segment";
import { SegmentCard } from "./segment-card";
import { CoverageStatus } from "./road-coverage";
import { SavedRouteStatus } from "./saved-route-status";
import { gapChords, GAP_COLOR, pickRoadAnswer } from "@/lib/route-persistence";
import { buildDays, dayKeyIST, dayLabel, GAP_MS, roadScope, runsDistanceM, scopeCoverage, scopeRuns, segmentsOf, timelineTotals, type Track } from "@/lib/tracking-playback";
import { confirmedRoadPath, DEFAULT_CONFIRM_BUFFER, missingPairs, provisionalCut, provisionalTail } from "@/lib/route-confirmation";
import { intervalPoints, stayGroups, stayMarkers, StayCard, TravelTimeline, type AnalysedSession, type PickedInterval } from "./travel-timeline";
import { SessionCapture } from "./session-periods";
import { StationaryEpisodes, type EpisodeSession } from "./stationary-episodes";
import { anchorMarkers, episodesInDay, pendingRaw } from "@/lib/stationary-episodes";
import { StationaryCheckpoints, type CheckpointSession } from "./stationary-checkpoints";
import { CHECKPOINT_STATUS_TEXT, checkpointStatus, checkpointSummary, checkpointsInDay } from "@/lib/stationary-checkpoints";
import type { MapCheckpoint } from "./tracking-map";
import { asMapRoutes, LayerBar, RouteVerificationModal, TRAFFIC_NOTE, UncertainKey } from "./route-verification";
import { autoMatchText, defaultLayers, hasRoadMatch, uncertainRuns, verificationLines, type VerifyLayer } from "@/lib/route-verify";
import { fmtAt } from "./ui";
import { ACCURACY_TEXT, actualFix, ageText, classifyAccuracy, FRESHNESS_TEXT, gpsFreshness, manualIsRecent, newestPerPerson, pickLocation, RAW_STATE_TEXT, STATIONARY_CIRCLE_STYLE, UNVERIFIED_COLOR } from "@/lib/gps-location";
import { LocationStatusPanel, type LocationRow } from "./location-status";
import { liveMetaOf, mergeLive, referenceTime } from "@/lib/tracking-live";
import { useTrackingSocket } from "@/lib/use-tracking-socket";
import { useRouteState } from "@/lib/use-route-state";
import { RouteGenerationStatus, RouteJobStatus } from "./route-generation";
import { parseRouteJobs, type RouteJobs } from "@/lib/route-state";
import { useRouteJobEvents } from "@/lib/use-route-jobs";
import { applyTrackingFilters, captureModeOf, dashboardSummary, distanceFromLastAccepted, jobsOf, NO_TRACKING_FILTERS, serverHealthOf, stationaryNow, type JobCounts, type TrackingFilters } from "@/lib/tracking-dashboard";
import { TrackingFiltersRow, TrackingSummary } from "./tracking-dashboard";

/** Twelve distinguishable colours; with the dashed variant that makes 24 styles. Picked from the session id: never changes on refresh. */
const PALETTE = ["#2563EB", "#16A34A", "#F97316", "#9333EA", "#DB2777", "#0D9488", "#CA8A04", "#4F46E5", "#DC2626", "#0891B2", "#65A30D", "#7C2D12"];
function styleOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const u = h >>> 0;
  return { color: PALETTE[u % PALETTE.length]!, dashed: Math.floor(u / PALETTE.length) % 2 === 1 };
}
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
const mins = (ms: number) => (ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
/** Key of an explicitly loaded answer: one session for one day scope (a day and All days are separate scopes). */
const shownKey = (id: string, day: string | null) => `${id}|${day ?? "ALL"}`;
const labelOf = (s: OverallSession) => `${s.person.name} · Session ${s.number ?? "?"}`;
/** Points drawn for a session: the cleaned path (stationary jitter at one place, single outliers left out); raw points only for older servers. */
const drawnOf = (s: OverallSession): MapRoute["points"] => (s.analysis ? s.analysis.path : s.points);
/** Start / End markers of a route group: its first and last RECORDED point (estimated road vertices are never a marker). */
const recordedEnds = (pts: MapRoute["points"]) => { const rec = pts.filter((p) => !(p as { estimated?: boolean }).estimated); return { start: rec[0] ?? null, end: rec.length > 1 ? rec[rec.length - 1]! : null }; };
/** Live Track draws the ACTUAL accepted GPS points exactly as recorded: no cleaning, no road estimate, nothing inferred. */
const livePath = (s: OverallSession): MapRoute["points"] => s.points;
const istText = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const OUTCOME: Record<QueueOutcome, string> = { LOADED: "loaded", PARTIAL: "partly loaded", FAILED: "could not be loaded", SKIPPED: "skipped", NOTHING: "nothing to request" };
type Sub = "details" | "route" | "visits" | "alerts";

const NO_RECORDED: ReturnType<typeof pickRecorded> = [];
const NO_STAYS: ReturnType<typeof stayMarkers> = [];
const MapBlock = memo(function MapBlock(props: React.ComponentProps<typeof TrackingMap>) { return <TrackingMap {...props} />; });

/**
 * Track Overall: every session matching the Recce Sessions filters (all pages) on one full-width map. The Session View row (Name | Sessions |
 * Days | Load Estimated Route) narrows what is drawn; each person + session + IST day is one route group with its own stable colour,
 * listed in the Loaded Routes table below the map (with its Start / End route replay) once its estimated road route is loaded.
 */
/**
 * Manual (ON_DEMAND) readings of the sessions on screen as map markers; separate from every route and figure. A reading older than
 * MANUAL_RECENT_MS (by capture time, against the server time) is history: drawn faded with "(history)", and left out of Live Track.
 */
function manualMarkers(sessions: OverallSession[], refIso: string | null, recentOnly: boolean) {
  return sessions.flatMap((s) => (s.manualPoints ?? []).flatMap((p) => {
    const recent = manualIsRecent(p.at, refIso);
    if (recentOnly && !recent) return [];
    return [{ id: p.id, lat: p.lat, lng: p.lng, recent, title: `${manualTitle(p, s.person.name, fmtAt)}${recent ? "" : " · (history: not a current location)"}` }];
  }));
}

/** What the line styles, markers and the two different circles mean. Road classes appear once a road route was loaded. */
function MapLegend({ road }: { road: boolean }) {
  const dash = (color: string) => <svg width="26" height="6" aria-hidden><line x1="0" y1="3" x2="26" y2="3" stroke={color} strokeWidth="3" strokeDasharray="5 4" /></svg>;
  const solid = (color: string, w = 3, o = 1) => <svg width="26" height="6" aria-hidden><line x1="0" y1="3" x2="26" y2="3" stroke={color} strokeWidth={w} strokeOpacity={o} /></svg>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4B5563]" aria-label="Map legend">
      <span className="flex items-center gap-1">{dash(PROVISIONAL_ROUTE_COLOR)}Provisional (newest GPS points, waiting for more)</span>
      {road ? <span className="flex items-center gap-1">{solid("#2563EB", 4)}Road-aligned (dense GPS)</span> : <span className="flex items-center gap-1">{solid("#2563EB")}Recorded GPS (cleaned)</span>}
      {road ? <span className="flex items-center gap-1">{solid("#2563EB", 4, 0.45)}Suggested road (sparse GPS) — LOW</span> : null}
      {road ? <span className="flex items-center gap-1">{dash(UNCERTAIN_ROUTE_COLOR)}Uncertain</span> : null}
      {road ? <span className="flex items-center gap-1">{solid("#2563EB", 1.5, 0.7)}Not loaded (recorded line)</span> : null}
      <span className="flex items-center gap-1"><svg width="26" height="6" aria-hidden><line x1="0" y1="3" x2="8" y2="3" stroke="#9CA3AF" strokeWidth="3" /><line x1="18" y1="3" x2="26" y2="3" stroke="#9CA3AF" strokeWidth="3" /></svg>No line = GPS gap over 30 min</span>
      <span className="flex items-center gap-1"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7" fill="#2563EB" fillOpacity="0.16" stroke="#2563EB" strokeWidth="2" /><circle cx="8" cy="8" r="3" fill="#2563EB" /></svg>Last validated location + GPS accuracy circle (reported metres)</span>
      <span className="flex items-center gap-1"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7" fill={UNVERIFIED_COLOR} fillOpacity="0.16" stroke={UNVERIFIED_COLOR} strokeWidth="2" /><text x="8" y="11.5" textAnchor="middle" fontSize="9" fontWeight="700" fill={UNVERIFIED_COLOR}>!</text></svg>Newer reading, not trusted (low accuracy / unverified)</span>
      <span className="flex items-center gap-1"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7" fill="none" stroke={STATIONARY_CIRCLE_STYLE.color} strokeWidth="1" /><rect x="5" y="5" width="6" height="6" fill={STATIONARY_CIRCLE_STYLE.color} /></svg>Stationary place (detection radius, not GPS accuracy)</span>
      <span className="flex items-center gap-1"><svg width="14" height="14" viewBox="-12 -12 24 24" aria-hidden><path d="M 0,-11 11,0 0,11 -11,0 z" fill="#7C3AED" stroke="#fff" strokeWidth="2" /></svg>Manual capture (Current Location; faded = history)</span>
    </span>
  );
}

export function OverallTracking({ projectId, projectCode, filters, personName, canForceEnd, canViewRoute = canForceEnd, onBack, onOpenShop }: { projectId: string; projectCode: string; onOpenShop?: (siteId: string, siteCode: string | null) => void; filters: SessionFilters; personName: string | null; canForceEnd: boolean; canViewRoute?: boolean; onBack: () => void }) {
  // Force End from the Live Track panel (Operations / Coordinator; the server checks the role and the project scope again).
  const force = useForceEnd(projectId);
  const [forceId, setForceId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // Live Track has its OWN query: every currently active session of the project (+ only the chosen person), whatever the Session / Date /
  // Status / Type filters of the Recce Sessions page say. The page filters and this screen's Session View selection are never changed by it;
  // pressing Live Track again (or Back) restores the selection that was there before. Polling (30 s) runs only while it is on.
  const [liveOn, setLiveOn] = useState(false);
  const [livePerson, setLivePerson] = useState<string | null>(null);
  const prevSel = useRef<Selection | null>(null);
  const drawn = useCallback((s: OverallSession): MapRoute["points"] => (liveOn ? livePath(s) : drawnOf(s)), [liveOn]);
  const liveFilters = useMemo<SessionFilters>(() => ({ status: "ACTIVE", ...(livePerson ? { personId: livePerson } : {}) }), [livePerson]);
  const liveQ = useOverallRoute(projectId, liveFilters, { poll: liveOn ? 30_000 : false, enabled: liveOn, keep: false });
  // keep:false: after a person / date / type / status filter change the previous answer is NOT shown while the new one loads ("Loading…"),
  // so one person's markers can never appear under another person's filter. A refresh of the same filters keeps its data (no flicker).
  const q = useOverallRoute(projectId, filters, { enabled: !liveOn, poll: liveOn ? false : undefined, keep: false });
  const src = liveOn ? liveQ : q;
  const [shopId, setShopId] = useState<string | null>(null);
  const [shopIds, setShopIds] = useState<string[]>([]);
  const live = useLiveView(projectId, shopId); // shops + distance from each person to the chosen shop
  const [sub, setSub] = useState<Sub>("details");
  const [command, setCommand] = useState<MapCommand>({ kind: "fit", token: 0 });
  const issue = useCallback((kind: MapCommand["kind"], id?: string) => setCommand((c) => ({ kind, ...(id ? { id } : {}), token: c.token + 1 })), []);
  const d = src.data;
  // Real-time GPS (Socket.IO `/tracking`): readings the server stored after this REST answer are laid over it until REST holds them.
  // Opened only while a session on screen is active; REST + the existing polling stay the source of truth and the fallback.
  const restSessions = d?.sessions;
  const sock = useTrackingSocket(projectId, restSessions, !!restSessions?.some((s) => s.status === "ACTIVE"));
  const sessions = useMemo(() => (restSessions ? mergeLive(restSessions, sock.state) : restSessions), [restSessions, sock.state]);
  // Live: only what the server says is active right now (a stale cached row of an ended session is dropped).
  const baseList = useMemo(() => (liveOn ? (sessions ?? []).filter((s) => s.status === "ACTIVE" && !s.endedAt) : sessions ?? []), [sessions, liveOn]);
  // Phase 3d: route-job state (metadata only) of up to 12 sessions, active first. REST read, refreshed by `tracking:route-job` events
  // (debounced) and after a reconnect; never polled and never a road-route request. Independent of the paid road service.
  const routing = d?.routing ?? null;
  const jobsOn = !!routing?.routeJobsEnabled;
  const jobIds = useMemo(() => [...baseList].sort((a, b) => (a.status === b.status ? 0 : a.status === "ACTIVE" ? -1 : 1)).slice(0, 12).map((s) => s.id), [baseList]);
  const jobStates = useRoadRouteStates(projectId, jobIds, jobsOn && !liveOn);
  const fresher = useCallback((id: string): RouteJobs | null => parseRouteJobs(jobStates.get(id)), [jobStates]);
  const jobsLive = jobsOn && !liveOn && baseList.some((s) => s.status === "ACTIVE" || (jobsOf(s, fresher(s.id))?.pending ?? 0) + (jobsOf(s, fresher(s.id))?.processing ?? 0) + (jobsOf(s, fresher(s.id))?.retryPending ?? 0) > 0);
  useRouteJobEvents(projectId, jobIds, jobsLive);
  // Capture mode / GPS status / route-job filters: applied ONCE here, so map, person list, summary and details use the same sessions.
  // Live Track keeps its own rule (every active session; the page filters are ignored there).
  const [tf, setTf] = useState<TrackingFilters>(NO_TRACKING_FILTERS);
  const list = useMemo(() => (liveOn ? baseList : applyTrackingFilters(baseList, tf, fresher)), [baseList, liveOn, tf, fresher]);

  // Session View selection, always made valid for the current data (a gone person / another person's session / an empty day falls back).
  const [rawSel, setRawSel] = useState<Selection>(EMPTY_SELECTION);
  const sel = useMemo(() => normalizeSelection(rawSel, list, drawn), [rawSel, list, drawn]);
  const scopedList = useMemo(() => scopedSessions(list, sel), [list, sel]);
  const selSession = sel.session !== ALL ? list.find((s) => s.id === sel.session) ?? null : null;
  const selected = selSession?.id ?? null;
  const dayKey = sel.day !== ALL ? sel.day : null;
  const choose = useCallback((v: Selection) => { setLiveOn(false); setRawSel(v); }, []);

  const [gmap, onMap] = useMapInstance();
  const [stayId, setStayId] = useState<string | null>(null);
  // Independent map layers for stationary checkpoints (config v3): markers and the stationary radius around each stop's anchor.
  const [showCheckpoints, setShowCheckpoints] = useState(true);
  const [showRadius, setShowRadius] = useState(true);
  const [cpPicked, setCpPicked] = useState<string | null>(null);
  const [seg, setSeg] = useState<{ routeId: string; at: string } | null>(null);
  const [hl, setHl] = useState<PickedInterval | null>(null);
  // Scope = selected person / session, with at least one point on the chosen day. Each session stays its own track (never joined).
  const inScope = useMemo(() => scopedList.filter((s) => scopeRuns(drawn(s), dayKey).length > 0), [scopedList, dayKey, drawn]);
  const scoped = useMemo<(Track & { personId: string })[]>(() => inScope.map((s) => ({ id: s.id, personId: personKeyOf(s.person), label: labelOf(s), color: styleOf(s.id).color, points: drawn(s), distanceM: s.analysis ? s.analysis.summary.travelDistanceM : s.distanceM, thinned: s.points.length < s.acceptedPoints })), [inScope, drawn]);
  const people = useMemo(() => peopleOf(inScope), [inScope]);
  const multi = people.length > 1;
  const inScopeIds = useMemo(() => inScope.map((s) => s.id), [inScope]);
  // One person: the dry run of this selection (database only) drives the Load button. Several people: answers are only READ here (every
  // selected session counted); each person's load is confirmed in the queue below.
  const road = useRoadScope(projectId, inScopeIds, inScope.map((s) => ({ id: s.id, stamp: String(s.acceptedPoints) })), dayKey, !multi && inScope.length > 0, multi ? Number.POSITIVE_INFINITY : undefined);
  const roadView = !road.disabled;
  // Answers the user has explicitly loaded (or confirmed from this page) for the CURRENT day scope. Answers that merely sit in the query
  // cache are not drawn until Load is pressed; Clear forgets them, so the default view is always Cleaned GPS and never an old route.
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const markShown = useCallback((ids: string[], day: string | null) => setShown((cur) => { const n = new Set(cur); for (const id of ids) n.add(shownKey(id, day)); return n; }), []);
  const cached = road.data;
  // A day view prefers its own answer; otherwise it is drawn from the All-days answer already loaded in this page (no request). A day that
  // answer does not cover keeps its Cleaned GPS (mode is decided per day by roadScope below) and Load asks the server for that day.
  const whole = road.whole;
  // Road route answers are drawn ONLY after the user pressed "Load Road Route" (Track and Live Track). Nothing loads by itself: opening the
  // page, a refresh, polling and socket GPS events never ask the road service. Confirmation buffer from the server (older: 2).
  const buffer = routing?.confirmBuffer ?? DEFAULT_CONFIRM_BUFFER;
  const roadData = useMemo(() => {
    const m = new Map<string, SessionRoadRoute>();
    for (const [id, r] of cached) if (shown.has(shownKey(id, dayKey))) m.set(id, r);
    if (dayKey) for (const [id, r] of whole) if (!m.has(id) && shown.has(shownKey(id, null))) m.set(id, r);
    // A saved Estimated Road Route of exactly this session + day (database read, no road request) is drawn without pressing Load.
    for (const [id, r] of road.saved) if (!m.has(id)) { const pick = pickRoadAnswer(undefined, r, id, dayKey); if (pick) m.set(id, pick); }
    return m;
  }, [cached, whole, shown, dayKey, road.saved]);
  /** Pair END time after which a running session's newest points are provisional (null = ended, nothing provisional). */
  const cutOf = useCallback((s: OverallSession) => provisionalCut(drawn(s), s.status === "ACTIVE" && !s.endedAt, buffer), [drawn, buffer]);
  const coveredTo = useCallback((id: string) => { const rs = roadData.get(id)?.routeState; return { coveredTo: rs?.coveredTo ?? null, builtAt: rs?.builtAt ?? null }; }, [roadData]);
  // Route-state socket events update the status lines only; they never fetch a road route (manual Load only).
  const onOutstanding = useCallback(() => undefined, []);
  const routeIds = useMemo(() => inScopeIds.slice(0, 12), [inScopeIds]);
  const routeGen = useRouteState(projectId, routeIds, road.enabled && !liveOn, coveredTo, onOutstanding);
  const cov = useMemo(() => scopeCoverage(inScope.flatMap((s) => { const r = roadData.get(s.id); return r ? [{ segments: r.segments, gaps: r.gaps }] : []; }), dayKey), [inScope, roadData, dayKey]);

  // Colours: one per person + session + IST day over ALL loaded sessions (not only the selection), kept for the life of the page.
  const colors = useMemo(() => assignColors(new Map(), groupKeysOldestFirst(list, drawn)), [list, drawn]);
  const colorOf = useCallback((key: string) => colors.get(key) ?? { color: "#2563EB", dashed: false }, [colors]);
  // One group per person + session + IST day on the CLEANED path. A group is drawn as an Estimated Road Route only when its day really got
  // road geometry; otherwise (not loaded yet, road off, budget used, nothing matched) its cleaned GPS is drawn: never an empty map.
  const groups = useMemo(() => routeGroups(inScope, drawn, sel.day), [inScope, sel.day, drawn]);
  const thinnedLoaded = inScope.some((s) => roadData.has(s.id) && s.analysis?.thinned);
  const [clearN, setClearN] = useState(0); // Clear stops a running replay even when the selection was already empty
  const resetKey = JSON.stringify([projectId, filters.personId ?? "", filters.type ?? "", filters.status ?? "", filters.from ?? "", filters.to ?? "", sel, road.stamp, clearN, shown.size]);
  const single = groups.length === 1; // Outbound / Return only for one person + session + day

  const sets = useMemo(() => {
    const bySession = new Map(inScope.map((s) => [s.id, s]));
    return groups.flatMap((g) => {
      const s = bySession.get(g.sessionId);
      if (!s) return [];
      const r = roadData.get(g.sessionId) ?? null;
      const rs = r ? roadScope(r.segments, g.day) : null;
      const mode: RouteMode = r && rs && rs.roadPairs > 0 ? "ROAD" : "CLEANED";
      // After an explicit Load (and always in Live Track): each pair in its class (road-aligned / suggested / uncertain / not loaded /
      // provisional). Otherwise the cleaned GPS as before, with only the provisional tail of a running session dashed.
      const cut = cutOf(s);
      const useRoad = !!r || liveOn;
      const display = (pts: typeof g.points) => (useRoad ? confirmedRoadPath(pts, r?.segments ?? [], { provisionalAfter: cut }) : provisionalTail(pts, cut));
      // Authoritative per-day distance of the cleaned GPS (server intervals); the drawn geometry only as a fallback.
      const server = s.analysis ? timelineTotals(s.analysis.intervals, g.day).travelM : 0;
      const geo = runsDistanceM(segmentsOf(g.points, GAP_MS));
      const journey = single ? splitJourneys(g.points) : null;
      const legs = journey?.split ? journey.legs.map((l, i) => ({ id: `${g.key}#${i === 0 ? "out" : "ret"}`, kind: l.label, color: l.color, dashed: false, base: l.points, shown: display(l.points) })) : [{ id: g.key, kind: null as string | null, ...colorOf(g.key), base: g.points, shown: display(g.points) }];
      return [{ g, s, mode, useRoad, rs, road: r, legs, serverM: server || geo, split: !!journey?.split, unsplitReason: journey && !journey.split ? journey.reason : null }];
    });
  }, [groups, inScope, roadData, single, colorOf, cutOf, liveOn]);

  // Loaded Routes: one entry per person + session + day (an Outbound / Return pair for a clear round trip). Listed once the user has loaded.
  const entries = useMemo<RouteEntry[]>(() => sets.filter((x) => !roadView || roadData.has(x.g.sessionId)).flatMap((x) => x.legs.map((l) => {
    const ends = recordedEnds(l.shown);
    return routeEntry({ id: l.id, groupKey: x.g.key, sessionId: x.g.sessionId, dayKey: x.g.day, personName: x.g.personName, sessionLabel: x.g.sessionLabel, status: x.s.status, durationMs: x.s.durationMs,
      routeType: l.kind === "Outbound" || l.kind === "Return" ? l.kind : single ? "Complete Route" : x.mode === "ROAD" ? "Estimated Road Route" : "Cleaned GPS",
      color: l.color, dashed: false, mode: x.mode, travelM: x.split ? runsDistanceM(segmentsOf(l.base, GAP_MS)) : x.serverM, travelApproximate: false, road: x.rs, points: l.shown,
      startAt: ends.start?.at ?? null, endAt: ends.end?.at ?? null,
      // Recorded samples of this day only (a run may start with the previous day's last point, which belongs to that day's row).
      pointCount: new Set(l.base.filter((p) => !(p as { estimated?: boolean }).estimated && dayKeyIST(p.at) === x.g.day).map((p) => p.at)).size });
  })), [sets, roadView, roadData, single]);

  // Isolation: one entry shown alone on the map (display only; scope-checked so an old choice never survives a changed selection).
  const focusScope = JSON.stringify([sel, inScopeIds]);
  const [focus, setFocus] = useState<{ id: string; scope: string } | null>(null);
  const focusId = focus && focus.scope === focusScope && entries.some((e) => e.id === focus.id) ? focus.id : null;

  // One displayed Start (first recorded point) and one End (last) per session; a running session's last point is not drawn as a stopped one.
  const routes = useMemo<MapRoute[]>(() => {
    const first = new Map<string, string>(), last = new Map<string, string>();
    for (const x of sets) { if (!first.has(x.g.sessionId)) first.set(x.g.sessionId, x.g.key); last.set(x.g.sessionId, x.g.key); }
    const out: MapRoute[] = [];
    for (const x of sets) {
      const who = `${x.g.personName} · ${x.g.sessionLabel}`;
      const running = x.s.status === "ACTIVE";
      x.legs.forEach((l, i) => {
        // Markers stand on the ACTUAL recorded fix of that time, never on a stationary episode's averaged centre (the line is unchanged).
        const drawnEnds = recordedEnds(l.shown);
        const ends = { start: actualFix(drawnEnds.start, x.s.points), end: actualFix(drawnEnds.end, x.s.points) };
        const isFirst = first.get(x.g.sessionId) === x.g.key && i === 0, isLast = last.get(x.g.sessionId) === x.g.key && i === x.legs.length - 1;
        const alone = focusId === l.id;
        out.push({ id: l.id, color: l.color, dashed: false, label: `${who} · ${x.g.dayLabel}${l.kind ? ` · ${l.kind}` : ""}`, points: l.shown, arrows: x.mode === "ROAD",
          // A session whose last day holds a single recorded point still gets its End there (never on another day's point).
          start: alone || isFirst ? ends.start : null, end: alone || isLast ? (ends.end ?? (isFirst ? null : ends.start)) : null,
          startTitle: liveOn && ends.start ? `Start · ${who} · ${istText(ends.start.at)} IST` : `${x.mode === "ROAD" ? "Displayed route" : "Recorded GPS"} start · ${who}`,
          endTitle: running ? `Last loaded point · ${who} (session still running)` : `${x.mode === "ROAD" ? "Displayed route" : "Recorded GPS"} end · ${who}`, endTone: running ? "last" : "stop",
          hideSampled: false, pointMarkers: liveOn, numbered: liveOn });
      });
    }
    // GPS gaps: red dashed chord between the two real recorded points that bound the gap (visibly unverified; never a travelled road).
    if (!liveOn && !focusId) for (const s of inScope) {
      const r = roadData.get(s.id);
      for (const c of gapChords(s.points, r?.gapDetails)) out.push({ id: `gap|${s.id}|${c.key}`, color: GAP_COLOR, dashed: true, label: `GPS gap (no recorded location) · ${s.person.name}`, points: [{ ...c.from }, { ...c.to }], arrows: false, start: null, end: null, hideSampled: false, pointMarkers: false });
    }
    return focusId ? out.filter((r) => r.id === focusId) : out;
  }, [sets, focusId, liveOn, inScope, roadData]);
  const modeCount = useMemo(() => ({ road: sets.filter((x) => x.mode === "ROAD").length, cleaned: sets.filter((x) => x.mode === "CLEANED").length }), [sets]);
  const viewLabel = !sets.length ? null : modeCount.cleaned === 0 ? "Estimated Road Route" : modeCount.road === 0 ? "Cleaned GPS — Recorded Location Data" : "Estimated Road Route · some routes show Cleaned GPS";
  const split = sets.find((x) => x.unsplitReason);

  // Stationary places of the selection; hidden during a replay.
  const analysed = useMemo<AnalysedSession[]>(() => inScope.filter((s) => s.analysis).map((s) => ({ id: s.id, label: labelOf(s), personName: s.person.name, analysis: s.analysis!, captureMode: captureModeOf(s).mode, manualPoints: s.manualPoints?.length ?? 0 })), [inScope]);
  const stays = useMemo(() => stayGroups(analysed, dayKey), [analysed, dayKey]);
  const stationary = useMemo(() => stayMarkers(stays), [stays]);
  const stay = stays.find((g) => g.id === stayId) ?? null;
  // Same sessions as Period View, so the checkpoint panel and the state-based times agree with that table.
  const periodScope = useMemo(() => (selSession ? [selSession] : scopedList), [selSession, scopedList]);
  const cpSessions = useMemo<CheckpointSession[]>(() => periodScope.map((s) => ({ id: s.id, label: labelOf(s), status: s.status, configVersion: s.trackingConfigVersion ?? 1, radiusM: s.stationaryRadiusM ?? 25, checkpoints: s.stationaryCheckpoints ?? [] })), [periodScope]);
  const epSessions = useMemo<EpisodeSession[]>(() => periodScope.map((s) => ({ id: s.id, label: labelOf(s), configVersion: s.trackingConfigVersion ?? 1, episodes: s.stationaryEpisodes ?? [] })), [periodScope]);
  const rawWaiting = useMemo(() => (epSessions.some((s) => s.configVersion >= 4) ? pendingRaw(epSessions.flatMap((s) => episodesInDay(s.episodes, dayKey))) : undefined), [epSessions, dayKey]);
  const cpTotals = useMemo(() => {
    const v3 = cpSessions.filter((s) => s.configVersion >= 3);
    if (!v3.length) return undefined;
    const all = v3.flatMap((s) => checkpointsInDay(s.checkpoints, dayKey));
    const sum = checkpointSummary(all);
    return { captured: sum.captured, total: sum.total };
  }, [cpSessions, dayKey]);
  const cpMarkers = useMemo<MapCheckpoint[]>(() => {
    if (liveOn || !showCheckpoints) return [];
    const out: MapCheckpoint[] = [];
    for (const s of cpSessions) {
      const marks = anchorMarkers(s.id, s.label, episodesInDay(epSessions.find((x) => x.id === s.id)?.episodes ?? [], dayKey), showRadius);
      const anchors = new Set(marks.map((m) => m.episodeId)); // the circle stands on the anchor when it is known, else on the first checkpoint
      out.push(...marks);
      for (const c of checkpointsInDay(s.checkpoints, dayKey)) {
        if (c.status !== "CAPTURED" || c.lat == null || c.lng == null) continue; // no location = no marker (never invented)
        const first = !anchors.has(c.episodeId);
        anchors.add(c.episodeId);
        out.push({ id: `${s.id}:${c.episodeId}:${c.checkpointSeq}`, lat: c.lat, lng: c.lng, label: String(c.checkpointSeq), warn: c.outsideRadius,
          radiusM: first && showRadius ? s.radiusM : null,
          title: `${s.label} · Stationary checkpoint #${c.checkpointSeq} · scheduled ${fmtAt(c.scheduledAt)} · captured ${fmtAt(c.capturedAt)} · ±${Math.round(c.accuracy ?? 0)} m · ${CHECKPOINT_STATUS_TEXT[checkpointStatus(c)]}` });
      }
    }
    return out;
  }, [cpSessions, epSessions, dayKey, liveOn, showCheckpoints, showRadius]);
  const cpCard = cpMarkers.find((m) => m.id === cpPicked) ?? null;
  const pickStay = useCallback((id: string) => { setStayId(id); setShopId(null); setShopIds([]); }, [setStayId, setShopId, setShopIds]);
  const hlSession = hl ? analysed.find((s) => s.id === hl.sessionId) ?? null : null;
  const hlRoute = useMemo<MapRoute | null>(() => {
    if (!hl || !hlSession || hl.iv.kind !== "TRAVEL") return null;
    const pts = intervalPoints(hlSession.analysis, hl.iv);
    return pts.length > 1 ? { id: "__highlight", color: "#FACC15", label: "Selected travel interval", points: pts, start: null, end: null } : null;
  }, [hl, hlSession]);
  // Clicked segment: the recorded pair of ITS session (route id = person | session | day), shown in that group's colour.
  const days = useMemo(() => buildDays(scoped), [scoped]);
  const segment = useMemo(() => {
    if (!seg) return null;
    const s = list.find((x) => x.id === sessionOfGroup(seg.routeId));
    const dd = s ? segmentDetails({ at: seg.at, points: drawn(s), segments: roadView ? roadData.get(s.id)?.segments : null, person: s.person.name, session: labelOf(s), days }) : null;
    return dd ? { ...dd, dayColor: colorOf(seg.routeId.split("#")[0]!).color } : null;
  }, [seg, list, roadView, roadData, days, colorOf, drawn]);
  const pickSegment = useCallback((p: { routeId: string; at: string }) => { setSeg(p); setStayId(null); }, [setSeg, setStayId]);
  // Verification layers of ONE session (Operations / Coordinator / Super Admin). Reads the server's stored results; never calls Google.
  const verifyId = canViewRoute && !liveOn ? (selected ?? (scopedList.length === 1 ? scopedList[0]!.id : null)) : null;
  const verifyQ = useRouteVerification(projectId, verifyId);
  useRouteMatchEvents(projectId, verifyId);
  const verify = verifyId && verifyQ.data?.sessionId === verifyId ? verifyQ.data : null;
  const matched = hasRoadMatch(verify);
  const [picked, setPicked] = useState<Partial<Record<VerifyLayer, boolean>>>({});
  const layers = useMemo(() => ({ ...defaultLayers(matched), ...picked }), [matched, picked]);
  const [trafficError, setTrafficError] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const roadLead = matched && layers.roads; // the matched route replaces the recorded / estimated line; Start / End markers stay
  const mapRoutes = useMemo(() => {
    const base = liveOn ? routes : routes.map((r) => ({ ...r, points: roadLead ? [] : r.points, start: layers.start ? r.start : null, end: layers.end ? r.end : null }));
    const extra = verify ? asMapRoutes(verificationLines(verify, layers, dayKey), verify.startedAt) : [];
    return [...base, ...extra, ...(hlRoute ? [hlRoute] : [])];
  }, [routes, hlRoute, liveOn, roadLead, layers, verify, dayKey]);
  const layerKeys: VerifyLayer[] = liveOn ? ["traffic"] : ["raw", ...(verify ? (["roads", "estimate"] as const) : []), "traffic", "stationary", ...(verify ? (["gaps"] as const) : []), "start", "end"];
  const layerOff: Partial<Record<VerifyLayer, string>> = verify ? { ...(verify.roadMatch ? {} : { roads: "No road match yet. Open Route comparison to request one." }), ...(verify.estimate ? {} : { estimate: "No estimated route yet. Open Route comparison to request one." }) } : {};
  const pickInterval = useCallback((p: PickedInterval | null) => {
    setHl(p);
    if (!p) return;
    const s = analysed.find((x) => x.id === p.sessionId);
    if (!s) return;
    if (p.iv.kind === "STATIONARY") { const id = p.iv.episodeId; const g = stays.find((x) => x.visits.some((v) => v.episode.id === id)); if (g) pickStay(g.id); }
    const pts = intervalPoints(s.analysis, p.iv);
    if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((x) => ({ lat: x.lat, lng: x.lng })), token: c.token + 1 }));
  }, [analysed, stays, pickStay]);
  // Current-location markers: one per person (newest of that person's active sessions in scope), on the latest VALIDATED point. A newer
  // reading that is not trusted gets its own amber marker; with no validated point the raw reading is shown as unverified, never as valid.
  // Server time of the REST answer, moved forward to the server receive time of a newer socket reading (never the browser clock).
  const genAt = d?.generatedAt ?? null;
  const refIso = referenceTime(genAt, sock.state);
  const projectLabel = d?.project ? `${d.project.code} · ${d.project.name}` : null;
  const locRows = useMemo<LocationRow[]>(() => newestPerPerson(inScope.filter((s) => s.status === "ACTIVE").map((s) => ({ s, personKey: personKeyOf(s.person), pick: pickLocation(s) }))).filter((r) => r.pick.raw || r.pick.trusted)
    .map(({ s, pick }) => ({ sessionId: s.id, label: labelOf(s), personName: s.person.name, pick, health: s.tracking.health, trackingState: s.tracking, failure: s.tracking.failure?.reason ?? null, lastInterval: s.analysis?.intervals.length ? s.analysis.intervals[s.analysis.intervals.length - 1]!.kind : null,
      live: liveMetaOf(sock.state, s.id), manualAt: (s.manualPoints ?? []).reduce<string | null>((m, p) => (m === null || Date.parse(p.at) > Date.parse(m) ? p.at : m), null),
      route: road.enabled ? routeGen.summaries.get(s.id) ?? null : null,
      persistedAt: liveMetaOf(sock.state, s.id)?.receivedAt ? { at: liveMetaOf(sock.state, s.id)!.receivedAt!, via: "socket" as const } : genAt ? { at: genAt, via: "refresh" as const } : null,
      ownership: { review: !!s.ownershipReview, otherPoints: s.otherDevicePoints ?? 0 },
      details: { type: s.person.type, vendorName: s.person.vendorName, projectLabel, startedAt: s.startedAt, endedAt: s.endedAt,
        captureMode: captureModeOf(s).mode, configVersion: s.trackingConfigVersion, captureSource: captureModeOf(s).source, health: serverHealthOf(s), lastHeartbeatAt: s.tracking.lastHeartbeatAt ?? null, lastGpsAt: s.tracking.lastGpsAt, acceptedPoints: s.acceptedPoints,
        jobs: jobsOn ? jobsOf(s, fresher(s.id)) : null, fromAcceptedM: distanceFromLastAccepted(pick), stationaryMs: stationaryNow(s) } })), [inScope, sock.state, road.enabled, routeGen, genAt, projectLabel, jobsOn, fresher]);
  const persons = useMemo<MapPerson[]>(() => locRows.flatMap((r) => {
    const out: MapPerson[] = [];
    const interrupted = r.health === "INTERRUPTED";
    const shown = r.pick.trusted ?? r.pick.raw!;
    const f = gpsFreshness(shown.at, refIso);
    const when = shown.at ? `${fmtAt(shown.at)} IST (${ageText(f.ageMs)})` : "capture time unavailable";
    if (r.pick.trusted) {
      out.push({ id: r.sessionId, name: r.personName, color: styleOf(r.sessionId).color, lat: shown.lat, lng: shown.lng, accuracy: shown.accuracy, accuracyCircle: true, tone: "trusted", stale: f.status !== "FRESH", live: f.status === "FRESH", interrupted,
        title: `${r.personName} · Last validated location · ±${Math.round(shown.accuracy)} m · ${when} · ${FRESHNESS_TEXT[f.status]}` });
    }
    const raw = r.pick.raw;
    if (raw && (!r.pick.trusted || RAW_STATE_TEXT[r.pick.rawState])) {
      const rf = gpsFreshness(raw.at, refIso);
      out.push({ id: r.pick.trusted ? `${r.sessionId}#raw` : r.sessionId, name: r.personName, color: UNVERIFIED_COLOR, lat: raw.lat, lng: raw.lng, accuracy: raw.accuracy, accuracyCircle: true, tone: "unverified", stale: rf.status !== "FRESH", live: false, interrupted,
        title: `${r.personName} · ${r.pick.trusted ? "Newer reading, not trusted" : "Unverified reading (no validated location)"} · ${ACCURACY_TEXT[classifyAccuracy(raw.accuracy)]}${classifyAccuracy(raw.accuracy) === "UNKNOWN" ? "" : ` ±${Math.round(raw.accuracy)} m`} · ${raw.at ? `${fmtAt(raw.at)} IST (${ageText(rf.ageMs)})` : "capture time unavailable"}` });
    }
    return out;
  }), [locRows, refIso]);
  const shopRows = live.data?.shops;
  const shops = useMemo<MapShop[]>(() => (shopRows ?? []).map((x) => ({ id: x.id, code: x.code, name: x.name, lat: x.lat, lng: x.lng, color: shopPinColor(x) })), [shopRows]);
  const shop: LiveShop | null = shopRows?.find((x) => x.id === shopId) ?? null;
  // A person marker (route id = session id) chooses that person's session; the day stays when it still applies.
  const pickRoute = useCallback((id: string) => { const sid = id.split("#")[0]; const s = list.find((x) => x.id === sid); if (s) choose({ person: personKeyOf(s.person), session: s.id, day: rawSel.day }); }, [list, choose, rawSel.day]);
  const pickShop = useCallback((ids: string[]) => { setShopIds(ids); setShopId(ids[0] ?? null); }, []);

  // Fit to the routes of the selection (explicit actions only: Load, a Loaded Routes click, All Routes). Never on a timer.
  const fitPoints = (pts: { lat: number; lng: number }[]) => { if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((p) => ({ lat: p.lat, lng: p.lng })), token: c.token + 1 })); };
  // After a load: computed from the answers the load just returned (plus those already shown), so it never waits for a re-render.
  const fitLoaded = (fresh: Map<string, SessionRoadRoute>) => {
    fitPoints(inScope.flatMap((s) => {
      const r = fresh.get(s.id) ?? roadData.get(s.id);
      const run = scopeRuns(r ? confirmedRoadPath(drawn(s), r.segments, { provisionalAfter: cutOf(s) }) : drawn(s), dayKey).flat();
      const ends = recordedEnds(run);
      return [...run, ...(ends.start ? [ends.start] : []), ...(ends.end ? [ends.end] : [])];
    }).concat(recorded)); // recorded points too, so an isolated / outlying sample is never outside the view
  };
  const [notice, setNotice] = useState<{ scope: string; text: string } | null>(null);
  const say = (text: string) => setNotice({ scope: focusScope, text });
  const shownNotice = notice && notice.scope === focusScope ? notice.text : null;

  // One person: direct load (duplicate clicks ignored). Several people: a confirmation queue, one person at a time.
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const loadOne = async (fit = true) => {
    if (busy.current) return;
    busy.current = true; setSending(true);
    try {
      const r = await road.load();
      markShown(r.loaded, dayKey);
      if (r.loaded.length && fit) fitLoaded(r.answers);
      if (r.failed > 0 || r.loaded.length < r.ids.length) say("Some road routes could not be loaded (server or connection problem). Their recorded GPS line stays on the map; nothing is drawn as a road for them. You can press Load again.");
      else if (r.loaded.length) say("Estimated road route loaded successfully.");
    } catch { say("The road route could not be loaded. The recorded GPS line stays on the map; please try again."); } finally { busy.current = false; setSending(false); }
  };
  // "Load again (N new pairs)": only pairs that became eligible since the last load (or whose recorded endpoints changed) are asked.
  const fresh = useMemo(() => {
    const m = new Map<string, string>();
    let n = 0;
    for (const s of inScope) {
      const r = roadData.get(s.id);
      if (!r) continue;
      const all = drawn(s);
      // Pairs whose END is on the chosen day (the point before the day's first point starts its first pair).
      const pts = dayKey ? all.filter((p, i) => dayKeyIST(p.at) === dayKey || (i + 1 < all.length && dayKeyIST(all[i + 1]!.at) === dayKey)) : all;
      const miss = missingPairs(pts, r.segments, cutOf(s));
      if (miss.count && miss.fromAt) { m.set(s.id, miss.fromAt); n += miss.count; }
    }
    return { bySession: m, count: n };
  }, [inScope, roadData, drawn, dayKey, cutOf]);
  const loadAgain = async () => {
    if (busy.current || !fresh.bySession.size) return;
    busy.current = true; setSending(true);
    try {
      const r = await road.loadNew(fresh.bySession);
      markShown(r.loaded, dayKey);
      if (r.failed > 0) say("Some new pairs could not be loaded (server or connection problem). Their recorded GPS line stays; press Load again to retry.");
    } catch { say("The new pairs could not be loaded. The recorded GPS line stays on the map; please try again."); } finally { busy.current = false; setSending(false); }
  };
  const queueScope = JSON.stringify([sel, inScopeIds]);
  const [queue, setQueue] = useState<LoadQueue | null>(null);
  const qToken = useRef(0);
  const activeQueue = queueValid(queue, queueScope) ? queue : null; // a changed selection invalidates the rest of the queue
  const qPerson = queuePerson(activeQueue);
  const nameOf = useMemo(() => new Map(personOptions(list).map((p) => [p.key, p.label])), [list]);
  const dayText = dayKey ? dayLabel(dayKey) : "All days";
  // Recorded GPS layer: every accepted point of the selected sessions / day, whatever cleaning, gaps or the road estimate did to the lines.
  const focusEntry = entries.find((e) => e.id === focusId) ?? null;
  const focusSid = focusEntry ? focusEntry.sessionId : null;
  const focusDay = focusEntry ? focusEntry.dayKey : null;
  const recordedAll = useMemo(() => recordedPoints(
    scopedList.map((s) => ({ id: s.id, personName: s.person.name, sessionLabel: sessionName(s), points: s.points })), dayKey,
    (sid, day) => { const s = scopedList.find((x) => x.id === sid); return s ? colorOf(groupKey(personKeyOf(s.person), s.id, day)).color : "#2563EB"; }), [scopedList, dayKey, colorOf]);
  const recorded = liveOn || layers.raw ? pickRecorded(recordedAll.points, liveOn, focusSid, focusDay) : NO_RECORDED;
  const serverThinned = useMemo(() => scopedList.reduce((n, s) => n + Math.max(0, s.acceptedPoints - s.points.length), 0), [scopedList]);

  const toolbarPeople = useMemo(() => personOptions(list), [list]);
  const toolbarSessions = useMemo(() => sessionOptions(list, sel.person), [list, sel.person]);
  const toolbarDays = useMemo(() => dayOptions(scopedList, drawn), [scopedList, drawn]);
  const allCached = inScope.length > 0 && inScope.every((s) => cached.has(s.id));
  const allShown = inScope.length > 0 && inScope.every((s) => roadData.has(s.id));
  // The button is enabled for every VALID selection (one that holds recorded GPS). Pressing it never sends a request when the server's own
  // dry run says nothing can be requested: the Cleaned GPS view stays and the reason is shown.
  const onLoad = () => {
    setNotice(null);
    if (!inScope.length) return;
    if (road.disabled) { say(roadDisabledText(routing?.roadDisabledReason)); return; }
    if (allShown && fresh.count > 0 && !multi) { void loadAgain(); return; }
    if (allShown) { say("Not enough confirmed GPS points yet. The newest points stay provisional until more GPS points arrive."); return; }
    if (allCached) { markShown(inScopeIds, dayKey); fitLoaded(new Map(cached)); return; } // already answered earlier: show it again, no request
    if (multi) {
      markShown(inScope.filter((s) => cached.has(s.id)).map((s) => s.id), dayKey);
      qToken.current += 1;
      setQueue(startQueue(qToken.current, queueScope, people.filter((p) => inScope.some((s) => personKeyOf(s.person) === p && !cached.has(s.id)))));
      return;
    }
    const plan = road.plan;
    if (plan.ready && !plan.failed && plan.upperBound === 0) { say(plan.windows === 0 ? "Not enough valid GPS points are available to generate an estimated road route. The map shows the Cleaned GPS." : "The Google Routes request could not be sent because today's configured request budget is used. The map shows the Cleaned GPS."); return; }
    void loadOne();
  };
  const load = {
    label: road.loading || sending ? "Loading road routes..." : allShown && fresh.count > 0 && !multi ? `Load again (${fresh.count} new pair${fresh.count === 1 ? "" : "s"})` : "Load Road Route",
    disabled: !inScope.length || road.loading || sending || !!qPerson, loading: road.loading || sending, onClick: onLoad,
    hint: !inScope.length ? "Choose a person, session or date that has recorded GPS to load its route." : shownNotice
      ?? (multi ? `${people.length} people selected: each person is confirmed separately before any request.`
        : allShown ? (fresh.count ? `${fresh.count} new eligible pair${fresh.count === 1 ? "" : "s"} since the last load.` : null) : road.plan.failed ? "The request estimate is not available; the server decides when you press Load." : !road.plan.ready ? "Estimating requests…"
        : road.plan.windows === 0 ? "No moving GPS segment in this selection: nothing to request." : road.plan.remainingToday === 0 ? "Daily request budget used — Load keeps the Cleaned GPS view."
        : `At most ${road.plan.upperBound} Google Routes request${road.plan.upperBound === 1 ? "" : "s"} (limit ${road.plan.buildCap} per session per load, ${road.plan.remainingToday} left today).`),
  };

  // Clear: back to the default Cleaned GPS view (Everyone / All sessions / All days). Forgets what was loaded in this page, stops a replay,
  // drops the confirmation queue and any isolation. No request; nothing is deleted on the server; unrelated page filters are kept.
  const clear = () => { prevSel.current = null; choose(EMPTY_SELECTION); setQueue(null); setClearN((n) => n + 1); setSeg(null); setStayId(null); setHl(null); setShown(new Set()); setFocus(null); setNotice(null); };

  // Loaded Routes click: show only that route (fit to it); the same row again, or "All Routes", shows every route of the selection again.
  const pickEntry = useCallback((row: RouteEntry | null) => {
    if (!row) { setFocus(null); fitPoints(routes.flatMap((r) => r.points)); return; }
    setFocus({ id: row.id, scope: focusScope });
    fitPoints(row.model.runs.flatMap((r) => r.pts));
  }, [routes, focusScope]);

  // Live Track: Person is respected, Session / Date / Status / Type are ignored (the server is asked for active sessions only). Pressing it
  // again leaves Live Track and restores the selection it started from. Nothing is requested from Google.
  const onLive = () => {
    setNotice(null); setQueue(null); setFocus(null); setSeg(null); setStayId(null); setHl(null);
    if (liveOn) { setLiveOn(false); if (prevSel.current) setRawSel(prevSel.current); prevSel.current = null; return; }
    prevSel.current = rawSel;
    setLivePerson(liveQueryFilters(sel.person, filters.personId).personId ?? null);
    setRawSel({ person: sel.person, session: ALL, day: ALL });
    setLiveOn(true);
    setCommand((c) => ({ kind: "fit", token: c.token + 1 }));
  };
  const liveRows = list;
  const liveLoading = liveOn && liveQ.isLoading;
  const liveFailed = liveOn && liveQ.isError;
  const liveEmpty = liveOn && !liveLoading && !liveFailed && list.length === 0;
  const hideMain = liveLoading || liveEmpty || (liveFailed && !d);
  const activePeople = new Set(liveRows.map((x) => personKeyOf(x.person))).size;
  const delayed = liveRows.filter((x) => x.tracking.health !== "TRACKING" || x.lastLocation?.stale).length;
  const range = filters.from || filters.to ? `${filters.from || "…"} → ${filters.to || "…"}` : "All dates";
  const visits = useSessionVisits(projectId, sub === "visits" ? selected : null);
  const scopeText = `${sel.person === EVERYONE ? "Everyone" : nameOf.get(sel.person) ?? "Person"} · ${selSession ? sessionName(selSession) : "All sessions"} · ${dayText}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden />Recce Sessions</Button>
        <div>
          <h2 className="text-base font-bold text-[#111827]">{liveOn ? "Live Tracking" : "Track"} · {projectCode}{d?.project.name ? ` · ${d.project.name}` : ""}</h2>
          {liveOn ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
              <span className={`inline-flex items-center gap-1 font-semibold ${liveFailed ? "text-[#B45309]" : "text-[#047857]"}`}><span className={`size-2 rounded-full ${liveFailed ? "bg-[#F59E0B]" : "bg-[#10B981]"}`} aria-hidden />{liveFailed ? "Connection problem" : "Live"}</span>
              <span>{livePerson ? (personName ?? "Selected person") : "Everyone"} · active sessions only · Session, date and status filters are ignored</span>
              {d?.generatedAt ? <span>· Last updated {istText(d.generatedAt)} IST</span> : null}
            </p>
          ) : <p className="text-xs text-[#6B7280]">{personName ?? "Everyone"} · {range}{filters.type ? ` · ${filters.type === "VENDOR" ? "Vendor" : "In-house"}` : ""}{filters.status ? ` · ${filters.status === "ACTIVE" ? "Active" : "Ended"}` : ""}</p>}
        </div>
      </div>
      {!liveOn && q.isError ? <p className="text-sm text-[#B91C1C]">Could not load the overall tracking.</p> : null}
      {liveFailed ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#FFFBEB] p-3 text-sm text-[#92400E]">
          <span>{d ? "Could not refresh. Showing the last update; the data may be out of date." : "Could not load the active sessions. Check the connection and try again."}</span>
          <Button size="sm" variant="outline" onClick={() => void liveQ.refetch()}>Retry</Button>
        </div>
      ) : null}
      {liveOn && d && !liveEmpty ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {[["Active persons", String(activePeople)], ["Active sessions", String(liveRows.length)], ["Tracking", delayed ? `${liveRows.length - delayed} on time · ${delayed} delayed` : "All tracking"]].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm"><p className="text-xs text-[#6B7280]">{k}</p><p className="text-lg font-bold tabular-nums text-[#111827]">{v}</p></div>
          ))}
        </div>
      ) : null}
      {!liveOn && d ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[["Matching sessions", String(d.totals.sessions)], ["Persons", String(d.totals.persons)], ["Combined session time", hms(d.totals.combinedApplicableMs)], ["Estimated travel", km(d.totals.distanceM)], ["Estimated stationary", mins(d.totals.stationaryMs)]].map(([k, v]) => (
            <div key={k} className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm"><p className="text-xs text-[#6B7280]">{k}</p><p className="text-lg font-bold tabular-nums text-[#111827]">{v}</p></div>
          ))}
        </div>
      ) : null}
      {!liveOn && d ? <TrackingSummary s={dashboardSummary(list, refIso, fresher)} roadOn={routing ? routing.roadRouteEnabled : null} jobsOn={routing ? routing.routeJobsEnabled : null} /> : null}
      {!liveOn && d ? <TrackingFiltersRow value={tf} onChange={setTf} jobsOn={jobsOn} /> : null}
      {!liveOn && d && d.totals.persons > 1 ? <p className="text-xs text-[#6B7280]">Combined session time adds every person&apos;s session time together (two people working one hour = 2 h); it is not the elapsed project time. {d.totals.combinedApplicableMs !== d.totals.combinedFullMs ? `Full length of these sessions: ${hms(d.totals.combinedFullMs)}.` : ""}</p> : null}
      {list.some((s) => s.ownershipReview) ? (
        <p role="alert" className="rounded-lg bg-[#FEF2F2] p-2 text-xs text-[#991B1B]">
          Device ownership needs review: {list.filter((s) => s.ownershipReview).map(labelOf).join(", ")}. More than one phone sent GPS for {list.filter((s) => s.ownershipReview).length === 1 ? "this session" : "these sessions"} and the phone that started it is not recorded, so the route below may mix phones. Nothing was excluded or guessed.
        </p>
      ) : null}
      {d?.truncated ? <p className="rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">Only the latest {d.maxSessions} sessions (or a bounded number of GPS points) are drawn. Narrow the dates to see the rest.</p> : null}

      {liveLoading ? <p className="text-sm text-[#6B7280]">Loading active sessions…</p> : null}
      {liveEmpty ? (
        <div className="space-y-3">
          <SessionToolbar people={toolbarPeople} sessions={toolbarSessions} days={toolbarDays} value={sel} onChange={choose} onClear={clear} load={load} live={{ onClick: onLive, active: true }} />
          <EmptyState title="No Active Sessions" description="There are currently no active recce sessions available for live tracking." />
          <div className="flex flex-wrap justify-center gap-2"><Button variant="outline" size="sm" onClick={onBack}><ArrowLeft className="size-4" aria-hidden />Back to Recce Sessions</Button><Button size="sm" onClick={() => void liveQ.refetch()} disabled={liveQ.isFetching}>Refresh</Button></div>
        </div>
      ) : !liveOn && q.isLoading ? <p role="status" className="text-sm text-[#6B7280]">Loading the selected person / filters… (the previous selection is not shown meanwhile)</p> : !liveOn && q.isError && !d ? null : !liveOn && !list.length ? <EmptyState title="No sessions" description="No session matches these filters." /> : hideMain ? null : (
        <SessionToolbar people={toolbarPeople} sessions={toolbarSessions} days={toolbarDays} value={sel} onChange={choose} onClear={clear} load={load} live={{ onClick: onLive, active: liveOn }} />
      )}
      {activeQueue && qPerson ? (
        <QueueStep key={`${activeQueue.token}:${qPerson}`} projectId={projectId} step={activeQueue.index + 1} total={activeQueue.people.length} personLabel={nameOf.get(qPerson) ?? "Person"}
          sessions={inScope.filter((s) => personKeyOf(s.person) === qPerson).map((s) => ({ id: s.id, stamp: String(s.acceptedPoints) }))} day={dayKey} dayText={dayText}
          onDone={(r) => { markShown(r.loaded, dayKey); setQueue((cur) => advanceQueue(cur, activeQueue.token, qPerson, !r.ids.length ? "NOTHING" : r.loaded.length === r.ids.length ? "LOADED" : r.loaded.length ? "PARTIAL" : "FAILED")); if (r.loaded.length) fitLoaded(r.answers); }}
          onSkip={() => setQueue((cur) => advanceQueue(cur, activeQueue.token, qPerson, "SKIPPED"))}
          onCancel={() => setQueue((cur) => cancelQueue(cur))} />
      ) : activeQueue && Object.keys(activeQueue.outcomes).length ? (
        <p role="status" className="rounded-lg bg-[#F9FAFB] p-2 text-xs text-[#374151]">{activeQueue.cancelled ? "Loading cancelled; nothing more was sent. " : "Person-by-person loading finished. "}{activeQueue.people.filter((p) => activeQueue.outcomes[p]).map((p) => `${nameOf.get(p) ?? "Person"}: ${OUTCOME[activeQueue.outcomes[p]!]}`).join(" · ")}</p>
      ) : null}

      {hideMain ? null : <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => issue("fit")}><Maximize className="size-4" aria-hidden />Fit all</Button>
          <MapLegend road={roadData.size > 0 || liveOn} />
          {viewLabel || liveOn ? <span role="status" className="rounded-full bg-[#F3F6FB] px-3 py-1 text-xs font-semibold text-[#102449]">{liveOn ? "Live Track — recorded GPS only" : viewLabel}</span> : null}
          {single && split?.unsplitReason && modeCount.road > 0 ? <span className="text-[11px] text-[#6B7280]">Shown as one complete route: Outbound / Return not separated ({JOURNEY_REASON_TEXT[split.unsplitReason]}).</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LayerBar keys={layerKeys} layers={layers} disabled={layerOff} onToggle={(k, on) => setPicked((l) => ({ ...l, [k]: on }))} />
          {verify ? <Button size="sm" variant="outline" onClick={() => setCompare(true)}>Route comparison</Button> : null}
          {verify && layers.roads && uncertainRuns(verify).length ? <UncertainKey /> : null}
        </div>
        {layers.traffic ? <p role="status" className="text-xs text-[#6B7280]">{trafficError ?? TRAFFIC_NOTE}</p> : null}
        {verify && !matched ? <p role="status" className="text-xs text-[#92400E]">No verified road match for this session ({autoMatchText(verify.autoMatch)}): recorded GPS is shown, and straight lines between readings are not the road travelled.</p> : null}
        {verify && matched ? <p role="status" className="text-xs text-[#9A3412]">Actual road route (orange): recorded GPS snapped to roads by Google Roads. Automatic matching: {autoMatchText(verify.autoMatch)}.</p> : null}
        {canViewRoute && !liveOn && !verifyId && scopedList.length > 1 ? <p className="text-xs text-[#6B7280]">Choose one session to see its actual road route, estimated route and gaps.</p> : null}
        {verifyId && verifyQ.isError ? <p role="alert" className="text-xs text-[#B91C1C]">The road-matched layers could not be loaded. Recorded GPS is shown.</p> : null}
        {compare && verify ? <RouteVerificationModal key={verify.sessionId} projectId={projectId} sessionId={verify.sessionId} title={selSession ? labelOf(selSession) : scopedList[0] ? labelOf(scopedList[0]) : "Session"} onClose={() => setCompare(false)} canRecompute={canForceEnd} /> : null}
        {!liveOn && (recordedAll.invalid || serverThinned) ? (
          <p role="status" className="text-xs text-[#B45309]">
            {recordedAll.invalid ? `${recordedAll.invalid} invalid coordinate(s) not plotted. ` : ""}{serverThinned ? `Server sent ${serverThinned} fewer points than recorded for very long sessions; narrow the dates to see them all.` : ""}
          </p>
        ) : null}
        {!liveOn && cpTotals ? (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#374151]">
            <span className="font-semibold text-[#102449]">Map layers:</span>
            <label className="flex items-center gap-1"><input type="checkbox" checked={showCheckpoints} onChange={(e) => setShowCheckpoints(e.target.checked)} /> Stops: anchor (green square A) and 10-minute checkpoints (numbered green triangles)</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={showRadius} disabled={!showCheckpoints} onChange={(e) => setShowRadius(e.target.checked)} /> Stationary radius (green circle around each stop)</label>
          </div>
        ) : null}
        {locRows.length ? <LocationStatusPanel rows={locRows} refIso={refIso} socket={{ status: sock.connection.status, error: sock.connection.error, lastEventAt: sock.lastEventAt }} /> : null}
        <div className="relative overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
          <MapBlock key={projectId} persons={persons} shops={shops} route={[]} routeColor="#2563EB" routes={mapRoutes} selectedRouteId={null} selectedPersonId={selected} selectedShopId={shopId} command={command} recorded={recorded} manual={manualMarkers(liveOn ? liveRows : inScope, refIso, liveOn)} recordedKey={focusScope} onPickPerson={pickRoute} onPickShop={pickShop} height={560} onMap={onMap} faded={false} stationary={liveOn || layers.stationary ? stationary : NO_STAYS} traffic={layers.traffic} onTrafficError={setTrafficError} onPickStationary={pickStay} onPickSegment={pickSegment} checkpoints={cpMarkers} onPickCheckpoint={setCpPicked} />
          {cpCard ? (
            <div className="absolute bottom-3 left-3 max-w-[min(420px,calc(100%-24px))] rounded-xl border border-[#99F6E4] bg-white p-2 text-xs text-[#134E4A] shadow">
              <div className="flex items-start gap-2"><p className="flex-1">{cpCard.title}</p><button type="button" className="text-[#6B7280]" onClick={() => setCpPicked(null)} aria-label="Close checkpoint details">×</button></div>
            </div>
          ) : null}
          {segment && (!dayKey || segment.date === dayKey) && !stay && !shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]"><div className="pointer-events-auto"><SegmentCard d={segment} onClose={() => setSeg(null)} /></div></div>
          ) : null}
          {stay && !shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(380px,calc(100%-24px))]"><div className="pointer-events-auto"><StayCard group={stay} onClose={() => setStayId(null)} /></div></div>
          ) : null}
          {shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]">
              <div className="pointer-events-auto"><ShopCard shops={shopRows?.filter((x) => shopIds.includes(x.id)) ?? [shop]} selected={shop} onSelect={(id) => setShopId(id)} onClose={() => { setShopId(null); setShopIds([]); }} onOpenShop={onOpenShop ? () => onOpenShop(shop.id, shop.code) : undefined} /></div>
            </div>
          ) : null}
        </div>
        {liveOn ? (
          <div className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" role="status">
            <p className="mb-2 text-sm font-semibold text-[#102449]">Active sessions · recorded GPS only (refreshes every 30 s; the phone sends points periodically, so this is not exact real-time)</p>
            {shownNotice ? <p className="mb-2 text-xs text-[#92400E]">{shownNotice}</p> : null}
            <div className="space-y-2">
              {liveRows.map((s) => {
                const pts = s.points, first = pts[0], last = pts[pts.length - 1];
                return (
                  <div key={s.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-[#F9FAFB] p-2.5 text-xs text-[#374151]"><div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-[#111827]"><span className="mr-1.5 inline-block size-2.5 rounded-full align-middle" style={{ background: colorOf(groupKey(personKeyOf(s.person), s.id, last ? dayKeyIST(last.at) : "")).color }} aria-hidden />{labelOf(s)} · {s.person.type === "VENDOR" ? "Vendor" : "In-house"}{s.person.vendorName ? ` (${s.person.vendorName})` : ""} · Active</p>
                    <p>Started {istText(s.startedAt)} IST · Tracking: {s.tracking.health === "TRACKING" && !s.lastLocation?.stale ? "On time" : `Delayed / stale GPS (${s.tracking.health.toLowerCase()})`}</p>
                    {first && last ? <p>{pts.length} GPS point{pts.length === 1 ? "" : "s"} · last update {istText(last.at)} IST ({last.lat.toFixed(5)}, {last.lng.toFixed(5)})</p> : <p>Waiting for first GPS update</p>}</div>
                    <div className="flex shrink-0 items-start gap-2">{canForceEnd && s.status === "ACTIVE" ? <CurrentLocationButton projectId={projectId} sessionId={s.id} /> : null}
                    {canForceEnd && s.status === "ACTIVE" ? <Button className="shrink-0 border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]" variant="outline" size="sm" onClick={() => { force.reset(); setForceId(s.id); }}><OctagonX className="size-4" aria-hidden />Force End</Button> : null}</div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        {entries.length && !liveOn ? <LoadedRoutes rows={entries} map={gmap} resetKey={resetKey} focusId={focusId} onFocus={pickEntry} /> : null}
        {road.enabled && !liveOn && inScope.length ? <RouteGenerationStatus rows={inScope.slice(0, 12).map((s) => ({ id: s.id, label: labelOf(s), r: routeGen.summaries.get(s.id) ?? { status: "NONE", latest: null, lastCompletedAt: null, outstanding: [] } }))} /> : null}
        {!liveOn && jobsOn ? <RouteJobStatus roadOn={!!routing?.roadRouteEnabled} rows={inScope.slice(0, 12).flatMap((s) => { const j = fresher(s.id) ?? countsOnly(s.routeJobs ?? null, s.status === "ACTIVE"); return j ? [{ id: s.id, label: labelOf(s), j }] : []; })} /> : null}
        {!multi && inScope.length && !liveOn ? <SavedRouteStatus enabled={!road.disabled} loading={road.loading || road.savedLoading} failed={road.failed} rows={inScope.slice(0, 12).map((s) => ({ id: s.id, label: labelOf(s), answer: roadData.get(s.id) ?? road.saved.get(s.id) ?? null }))} fmt={(iso) => `${istText(iso)} IST`} /> : null}
        {inScope.length && !liveOn ? <CoverageStatus road={road} cov={cov} scope={`${scopeText} · ${inScope.length} session${inScope.length === 1 ? "" : "s"}`} outdated={false} perPerson={multi} sampledOnly={road.disabled}
          note={thinnedLoaded ? "Long sessions are drawn with fewer points than recorded; road coverage counts every matched pair, so the drawn road can be shorter than the matched coverage." : null} /> : null}
      </div>}

      <div className={hideMain ? "hidden" : "rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm"}>
        <div role="tablist" aria-label="Overall tracking views" className="mb-3 flex flex-wrap items-center gap-2">
          {([["details", "Tracking Details"], ["route", "Route & Travel"], ["visits", "Shop Visits"], ["alerts", "Alerts"]] as const).map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={sub === k} onClick={() => setSub(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${sub === k ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{l}</button>)}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-[#4B5563]">Session
            <Select value={selected ?? ""} onChange={(e) => { const s = sessionsOfPerson(list, sel).find((x) => x.id === e.target.value); setRawSel(s ? { ...rawSel, session: s.id } : { ...rawSel, session: ALL }); }} wrapperClassName="w-64" className="h-8" aria-label="Session">
              <option value="">All selected sessions</option>
              {sessionsOfPerson(list, sel).map((s) => <option key={s.id} value={s.id}>{labelOf(s)}</option>)}
            </Select>
          </label>
        </div>
        {!d ? null : sub === "details" ? (
          <div className="overflow-auto">
            <table className="w-full min-w-[900px] text-xs">
              <thead><tr className="bg-[#F9FAFB] text-left">{["Session", "Type", "Start", "End", "Duration", "In range", "Travel (est.)", "Stationary (est.)", "Last GPS", "Accuracy", "Tracking"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
              <tbody>{(selSession ? [selSession] : scopedList).map((s) => (
                <tr key={s.id} className="border-t border-[#F3F4F6]">
                  <td className="px-2 py-1 font-medium">{labelOf(s)}</td><td className="px-2 py-1">{s.person.type === "VENDOR" ? "Vendor" : "In-house"}</td>
                  <td className="px-2 py-1">{fmtAt(s.startedAt)}</td><td className="px-2 py-1">{s.endedAt ? fmtAt(s.endedAt) : "Running"}</td>
                  <td className="px-2 py-1">{hms(s.durationMs)}</td><td className="px-2 py-1">{hms(s.applicableMs)}</td>
                  <td className="px-2 py-1">{s.acceptedPoints ? km(s.distanceM) : "No route data"}</td><td className="px-2 py-1">{mins(s.stationaryMs)}</td>
                  <td className="px-2 py-1">{s.lastLocation ? `${s.lastLocation.lat.toFixed(5)}, ${s.lastLocation.lng.toFixed(5)}${s.lastLocation.at ? ` · ${fmtAt(s.lastLocation.at)}` : ""}${s.lastLocation.live ? "" : " (not recent)"}` : "Not available"}</td>
                  <td className="px-2 py-1">{s.lastLocation ? `±${Math.round(s.lastLocation.accuracy)} m · ${ACCURACY_TEXT[classifyAccuracy(s.lastLocation.accuracy)]}` : "-"}</td>
                  <td className="px-2 py-1">{s.status === "ACTIVE" ? s.tracking.health : "STOPPED"}{s.tracking.failure ? ` · ${s.tracking.failure.reason}` : ""}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : sub === "route" ? (
          <div className="space-y-2 text-xs">
            <TravelTimeline sessions={analysed} day={dayKey} periodSessions={periodScope} checkpoints={cpTotals} pendingRaw={rawWaiting} />
            <p className="text-[#6B7280]">{d.note} Distances are calculated from every accepted point; the map may draw fewer points for long sessions.</p>
            <StationaryEpisodes projectId={projectId} sessions={epSessions} day={dayKey} now={d.generatedAt} canInspect={canForceEnd} />
            <StationaryCheckpoints sessions={cpSessions} day={dayKey} />
            <SessionCapture day={dayKey} picked={hlSession ? hl!.key : null} onPick={pickInterval}
              sessions={(selSession ? [selSession] : scopedList).map((s) => ({ id: s.id, label: labelOf(s), periods: s.periods, periodBasis: s.periodBasis, points: s.points, totalPoints: s.totalPoints, intervals: s.analysis?.intervals }))}
              pointView={
            <div className="max-h-80 overflow-auto rounded-xl border border-[#EEF0F3]">
              <table className="w-full min-w-[800px]">
                <thead><tr className="bg-[#F9FAFB] text-left">{["Session", "Captured", "Coordinates", "Accuracy", "Quality", "Leg (est.)", "Sync"].map((h) => <th key={h} className="px-2 py-1.5">{h}</th>)}</tr></thead>
                <tbody>{(selSession ? [selSession] : scopedList).flatMap((s) => s.points.map((p, i) => (
                  <tr key={`${s.id}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{labelOf(s)}</td><td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</td><td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{p.quality === "PREFERRED" ? "Preferred" : p.quality === "ACCEPTABLE" ? "Acceptable" : p.quality === "LOW" ? "Low accuracy" : "-"}</td><td className="px-2 py-1">{i === 0 ? "-" : `${p.legM} m`}</td><td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : "On time"}</td></tr>
                )))}</tbody>
              </table>
            </div>} />
            {(selSession ? [selSession] : scopedList).filter((s) => s.skippedPoints || s.missingIntervals.length || s.otherDevicePoints).map((s) => (
              <p key={s.id} className="rounded-lg bg-[#FFFBEB] p-2 text-[#92400E]">{labelOf(s)}: {s.otherDevicePoints ? `${s.otherDevicePoints} reading(s) from another phone kept as raw history only (not part of the route); ` : ""}{s.skippedPoints} point(s) not used ({s.skippedBy.poorAccuracy} low accuracy, {s.skippedBy.jump} impossible jump, {s.skippedBy.duplicate} repeated, {s.skippedBy.invalid} invalid){s.missingIntervals.length ? `; ${s.missingIntervals.length} gap(s) without GPS: ${s.missingIntervals.slice(-3).map((g) => `${fmtAt(g.from)} → ${fmtAt(g.to)}`).join("; ")}` : ""}.</p>
            ))}
          </div>
        ) : sub === "visits" ? (
          !selSession ? <p className="text-sm text-[#6B7280]">Choose a session above to see its shop visits (interaction time in the app, not a confirmed physical visit).</p>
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
            <tbody>{(selSession ? [selSession] : scopedList).flatMap((s) => s.alerts.map((a, i) => (
              <tr key={`${s.id}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{labelOf(s)}</td><td className="px-2 py-1">{a.type === "TRACKING_INTERRUPTED" ? "GPS not updated" : "Long session"}</td><td className="px-2 py-1">{a.reason.replaceAll("_", " ").toLowerCase()}</td><td className="px-2 py-1">{fmtAt(a.openedAt)}</td><td className="px-2 py-1">{a.resolvedAt ? fmtAt(a.resolvedAt) : "-"}</td><td className="px-2 py-1">{a.status === "OPEN" ? "Open" : "Resolved"}</td></tr>
            )))}</tbody>
          </table>{!(selSession ? [selSession] : scopedList).some((s) => s.alerts.length) ? <p className="mt-2 text-sm text-[#6B7280]">No tracking alerts.</p> : null}</div>
        )}
      </div>
      <ConfirmDialog open={!!forceId} onOpenChange={(o) => { if (!o) { setForceId(null); setReason(""); } }} title="Force End this session?" description="Force End" destructive confirmLabel="Force End" loading={force.isPending}
        onConfirm={async () => { if (!forceId || reason.trim().length < 5) return; await force.mutateAsync({ sessionId: forceId, reason: reason.trim() }); setForceId(null); setReason(""); }}>
        <p className="text-sm text-[#4B5563]">{list.find((x) => x.id === forceId)?.person.name ?? "This person"}&apos;s session ends now. It is not marked Completed, no end location is recorded, and nothing on the phone is deleted. The phone stops tracking this project the next time it connects.</p>
        <label className="mt-3 block text-xs font-medium text-[#4B5563]">Reason (required, at least 5 characters)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-[#E5E7EB] p-2 text-sm" aria-label="Force End reason" />
        </label>
        {force.isError ? <p className="mt-2 text-xs text-[#B91C1C]">Could not end the session. Try again.</p> : null}
      </ConfirmDialog>
    </div>
  );
}

/** Overall-answer counts as a job view (no times: those come only from the per-session REST state). */
function countsOnly(c: JobCounts | null, active: boolean): RouteJobs | null {
  if (!c) return null;
  const waiting = c.pending + c.processing + c.retryPending;
  return { ...c, lastProcessedAt: null, lastRequestAt: null, finalization: active ? "SESSION_ACTIVE" : waiting ? "FINALIZING" : "FINALIZED" };
}
