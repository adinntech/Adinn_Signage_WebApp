"use client";

import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { useLiveView, type SessionRoadRoute, useOverallRoute, useRoadScope, useSessionVisits, type LiveShop, type OverallSession, type SessionFilters, type ShopStatus } from "@/lib/api/recceSessions";
import { hms } from "./recce-sessions";
import { ShopCard } from "./session-tracking";
import { TrackingMap, type MapCommand, type MapPerson, type MapRoute, type MapShop } from "./tracking-map";
import { useMapInstance } from "./route-playback";
import { QueueStep, SessionToolbar } from "./session-view";
import { LoadedRoutes } from "./loaded-routes";
import { routeEntry, type RouteEntry, type RouteMode } from "@/lib/route-replay";
import { JOURNEY_REASON_TEXT, splitJourneys } from "@/lib/route-journeys";
import { advanceQueue, ALL, assignColors, cancelQueue, groupKeysOldestFirst, dayOptions, EMPTY_SELECTION, EVERYONE, normalizeSelection, peopleOf, personKeyOf, personOptions, queuePerson, queueValid, routeGroups, scopedSessions, sessionName, sessionOfGroup, sessionOptions, startQueue, type LoadQueue, type QueueOutcome, type Selection } from "@/lib/session-selection";
import { segmentDetails } from "@/lib/tracking-segment";
import { SegmentCard } from "./segment-card";
import { CoverageStatus } from "./road-coverage";
import { roadOutdated } from "@/lib/road-scope";
import { buildDays, dayLabel, GAP_MS, roadScope, runsDistanceM, scopeCoverage, scopeRuns, segmentsOf, timelineTotals, withRoadPath, type Track } from "@/lib/tracking-playback";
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
/** Key of an explicitly loaded answer: one session for one day scope (a day and All days are separate scopes). */
const shownKey = (id: string, day: string | null) => `${id}|${day ?? "ALL"}`;
const labelOf = (s: OverallSession) => `${s.person.name} · Session ${s.number ?? "?"}`;
/** Points drawn for a session: the cleaned path (stationary jitter at one place, single outliers left out); raw points only for older servers. */
const drawnOf = (s: OverallSession): MapRoute["points"] => (s.analysis ? s.analysis.path : s.points);
/** Start / End markers of a route group: its first and last RECORDED point (estimated road vertices are never a marker). */
const recordedEnds = (pts: MapRoute["points"]) => { const rec = pts.filter((p) => !(p as { estimated?: boolean }).estimated); return { start: rec[0] ?? null, end: rec.length > 1 ? rec[rec.length - 1]! : null }; };
const OUTCOME: Record<QueueOutcome, string> = { LOADED: "loaded", PARTIAL: "partly loaded", FAILED: "could not be loaded", SKIPPED: "skipped", NOTHING: "nothing to request" };
type Sub = "details" | "route" | "visits" | "alerts";

const MapBlock = memo(function MapBlock(props: React.ComponentProps<typeof TrackingMap>) { return <TrackingMap {...props} />; });

/**
 * Track Overall: every session matching the Recce Sessions filters (all pages) on one full-width map. The Session View row (Name | Sessions |
 * Days | Load Estimated Route) narrows what is drawn; each person + session + IST day is one route group with its own stable colour,
 * listed in the Loaded Routes table below the map (with its Start / End route replay) once its estimated road route is loaded.
 */
export function OverallTracking({ projectId, projectCode, filters, personName, onBack }: { projectId: string; projectCode: string; filters: SessionFilters; personName: string | null; onBack: () => void }) {
  const q = useOverallRoute(projectId, filters);
  const [shopId, setShopId] = useState<string | null>(null);
  const [shopIds, setShopIds] = useState<string[]>([]);
  const live = useLiveView(projectId, shopId); // shops + distance from each person to the chosen shop
  const [sub, setSub] = useState<Sub>("details");
  const [command, setCommand] = useState<MapCommand>({ kind: "fit", token: 0 });
  const issue = useCallback((kind: MapCommand["kind"], id?: string) => setCommand((c) => ({ kind, ...(id ? { id } : {}), token: c.token + 1 })), []);
  const d = q.data;
  const sessions = d?.sessions;
  const list = useMemo(() => sessions ?? [], [sessions]);

  // Session View selection, always made valid for the current data (a gone person / another person's session / an empty day falls back).
  const [rawSel, setRawSel] = useState<Selection>(EMPTY_SELECTION);
  const sel = useMemo(() => normalizeSelection(rawSel, list, drawnOf), [rawSel, list]);
  const scopedList = useMemo(() => scopedSessions(list, sel), [list, sel]);
  const selSession = sel.session !== ALL ? list.find((s) => s.id === sel.session) ?? null : null;
  const selected = selSession?.id ?? null;
  const dayKey = sel.day !== ALL ? sel.day : null;
  const choose = setRawSel;

  const [gmap, onMap] = useMapInstance();
  const [stayId, setStayId] = useState<string | null>(null);
  const [seg, setSeg] = useState<{ routeId: string; at: string } | null>(null);
  const [hl, setHl] = useState<PickedInterval | null>(null);
  // Scope = selected person / session, with at least one point on the chosen day. Each session stays its own track (never joined).
  const inScope = useMemo(() => scopedList.filter((s) => scopeRuns(drawnOf(s), dayKey).length > 0), [scopedList, dayKey]);
  const scoped = useMemo<(Track & { personId: string })[]>(() => inScope.map((s) => ({ id: s.id, personId: personKeyOf(s.person), label: labelOf(s), color: styleOf(s.id).color, points: drawnOf(s), distanceM: s.analysis ? s.analysis.summary.travelDistanceM : s.distanceM, thinned: s.points.length < s.acceptedPoints })), [inScope]);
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
  const roadData = useMemo(() => {
    const m = new Map<string, SessionRoadRoute>();
    for (const [id, r] of cached) if (shown.has(shownKey(id, dayKey))) m.set(id, r);
    if (dayKey) for (const [id, r] of whole) if (!m.has(id) && shown.has(shownKey(id, null))) m.set(id, r);
    return m;
  }, [cached, whole, shown, dayKey]);
  const outdated = useMemo(() => roadView && inScope.some((s) => { const r = roadData.get(s.id); const pts = drawnOf(s); return !!r && roadOutdated(scopeRuns(pts, dayKey).flat(), pts[0]?.at, r); }), [roadView, inScope, roadData, dayKey]);
  const cov = useMemo(() => scopeCoverage(inScope.flatMap((s) => { const r = roadData.get(s.id); return r ? [{ segments: r.segments, gaps: r.gaps }] : []; }), dayKey), [inScope, roadData, dayKey]);

  // Colours: one per person + session + IST day over ALL loaded sessions (not only the selection), kept for the life of the page.
  const colors = useMemo(() => assignColors(new Map(), groupKeysOldestFirst(list, drawnOf)), [list]);
  const colorOf = useCallback((key: string) => colors.get(key) ?? { color: "#2563EB", dashed: false }, [colors]);
  // One group per person + session + IST day on the CLEANED path. A group is drawn as an Estimated Road Route only when its day really got
  // road geometry; otherwise (not loaded yet, road off, budget used, nothing matched) its cleaned GPS is drawn: never an empty map.
  const groups = useMemo(() => routeGroups(inScope, drawnOf, sel.day), [inScope, sel.day]);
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
      const display = (pts: typeof g.points) => (mode === "ROAD" && r ? withRoadPath(pts, r.segments) : pts);
      // Authoritative per-day distance of the cleaned GPS (server intervals); the drawn geometry only as a fallback.
      const server = s.analysis ? timelineTotals(s.analysis.intervals, g.day).travelM : 0;
      const geo = runsDistanceM(segmentsOf(g.points, GAP_MS));
      const journey = single ? splitJourneys(g.points) : null;
      const legs = journey?.split ? journey.legs.map((l, i) => ({ id: `${g.key}#${i === 0 ? "out" : "ret"}`, kind: l.label, color: l.color, dashed: false, base: l.points, shown: display(l.points) })) : [{ id: g.key, kind: null as string | null, ...colorOf(g.key), base: g.points, shown: display(g.points) }];
      return [{ g, s, mode, rs, road: r, legs, serverM: server || geo, split: !!journey?.split, unsplitReason: journey && !journey.split ? journey.reason : null }];
    });
  }, [groups, inScope, roadData, single, colorOf]);

  // Loaded Routes: one entry per person + session + day (an Outbound / Return pair for a clear round trip). Listed once the user has loaded.
  const entries = useMemo<RouteEntry[]>(() => sets.filter((x) => !roadView || roadData.has(x.g.sessionId)).flatMap((x) => x.legs.map((l) => {
    const ends = recordedEnds(l.shown);
    return routeEntry({ id: l.id, groupKey: x.g.key, sessionId: x.g.sessionId, dayKey: x.g.day, personName: x.g.personName, sessionLabel: x.g.sessionLabel, status: x.s.status, durationMs: x.s.durationMs,
      routeType: l.kind === "Outbound" || l.kind === "Return" ? l.kind : single ? "Complete Route" : x.mode === "ROAD" ? "Estimated Road Route" : "Cleaned GPS",
      color: l.color, dashed: l.dashed, mode: x.mode, travelM: x.split ? runsDistanceM(segmentsOf(l.base, GAP_MS)) : x.serverM, travelApproximate: false, road: x.rs, points: l.shown,
      startAt: ends.start?.at ?? null, endAt: ends.end?.at ?? null });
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
        const ends = recordedEnds(l.shown);
        const isFirst = first.get(x.g.sessionId) === x.g.key && i === 0, isLast = last.get(x.g.sessionId) === x.g.key && i === x.legs.length - 1;
        const alone = focusId === l.id;
        out.push({ id: l.id, color: l.color, dashed: l.dashed, label: `${who} · ${x.g.dayLabel}${l.kind ? ` · ${l.kind}` : ""}`, points: l.shown, arrows: x.mode === "ROAD",
          start: alone || isFirst ? ends.start : null, end: alone || isLast ? ends.end : null,
          startTitle: `${x.mode === "ROAD" ? "Displayed route" : "Recorded GPS"} start · ${who}`,
          endTitle: running ? `Last loaded point · ${who} (session still running)` : `${x.mode === "ROAD" ? "Displayed route" : "Recorded GPS"} end · ${who}`, endTone: running ? "last" : "stop",
          hideSampled: x.mode === "ROAD", pointMarkers: false });
      });
    }
    return focusId ? out.filter((r) => r.id === focusId) : out;
  }, [sets, focusId]);
  const modeCount = useMemo(() => ({ road: sets.filter((x) => x.mode === "ROAD").length, cleaned: sets.filter((x) => x.mode === "CLEANED").length }), [sets]);
  const viewLabel = !sets.length ? null : modeCount.cleaned === 0 ? "Estimated Road Route" : modeCount.road === 0 ? "Cleaned GPS — Recorded Location Data" : "Estimated Road Route · some routes show Cleaned GPS";
  const split = sets.find((x) => x.unsplitReason);

  // Stationary places of the selection; hidden during a replay.
  const analysed = useMemo<AnalysedSession[]>(() => inScope.filter((s) => s.analysis).map((s) => ({ id: s.id, label: labelOf(s), personName: s.person.name, analysis: s.analysis! })), [inScope]);
  const stays = useMemo(() => stayGroups(analysed, dayKey), [analysed, dayKey]);
  const stationary = useMemo(() => stayMarkers(stays), [stays]);
  const stay = stays.find((g) => g.id === stayId) ?? null;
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
    const dd = s ? segmentDetails({ at: seg.at, points: drawnOf(s), segments: roadView ? roadData.get(s.id)?.segments : null, person: s.person.name, session: labelOf(s), days }) : null;
    return dd ? { ...dd, dayColor: colorOf(seg.routeId.split("#")[0]!).color } : null;
  }, [seg, list, roadView, roadData, days, colorOf]);
  const pickSegment = useCallback((p: { routeId: string; at: string }) => { setSeg(p); setStayId(null); }, [setSeg, setStayId]);
  const mapRoutes = useMemo(() => (hlRoute ? [...routes, hlRoute] : routes), [routes, hlRoute]);
  const pickInterval = useCallback((p: PickedInterval | null) => {
    setHl(p);
    if (!p) return;
    const s = analysed.find((x) => x.id === p.sessionId);
    if (!s) return;
    if (p.iv.kind === "STATIONARY") { const id = p.iv.episodeId; const g = stays.find((x) => x.visits.some((v) => v.episode.id === id)); if (g) pickStay(g.id); }
    const pts = intervalPoints(s.analysis, p.iv);
    if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((x) => ({ lat: x.lat, lng: x.lng })), token: c.token + 1 }));
  }, [analysed, stays, pickStay]);
  const persons = useMemo<MapPerson[]>(() => inScope.filter((s) => s.lastLocation && s.status === "ACTIVE").map((s) => ({ id: s.id, name: s.person.name, color: styleOf(s.id).color, lat: s.lastLocation!.lat, lng: s.lastLocation!.lng, accuracy: s.lastLocation!.accuracy, stale: !s.lastLocation!.live, live: s.lastLocation!.live, interrupted: s.tracking.health === "INTERRUPTED" })), [inScope]);
  const shopRows = live.data?.shops;
  const shops = useMemo<MapShop[]>(() => (shopRows ?? []).map((x) => ({ id: x.id, code: x.code, name: x.name, lat: x.lat, lng: x.lng, color: SHOP_COLOR[x.status] })), [shopRows]);
  const shop: LiveShop | null = shopRows?.find((x) => x.id === shopId) ?? null;
  // A person marker (route id = session id) chooses that person's session; the day stays when it still applies.
  const pickRoute = useCallback((id: string) => { const s = list.find((x) => x.id === id); if (s) choose({ person: personKeyOf(s.person), session: s.id, day: rawSel.day }); }, [list, choose, rawSel.day]);
  const pickShop = useCallback((ids: string[]) => { setShopIds(ids); setShopId(ids[0] ?? null); }, []);
  const livePeople = useMemo(() => (live.data?.persons ?? []).filter((p) => list.some((s) => s.person.id === p.person.id)), [live.data, list]);

  // Fit to the routes of the selection (explicit actions only: Load, a Loaded Routes click, All Routes). Never on a timer.
  const fitPoints = (pts: { lat: number; lng: number }[]) => { if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((p) => ({ lat: p.lat, lng: p.lng })), token: c.token + 1 })); };
  // After a load: computed from the answers the load just returned (plus those already shown), so it never waits for a re-render.
  const fitLoaded = (fresh: Map<string, SessionRoadRoute>) => {
    fitPoints(inScope.flatMap((s) => {
      const r = fresh.get(s.id) ?? roadData.get(s.id);
      const run = scopeRuns(r ? withRoadPath(drawnOf(s), r.segments) : drawnOf(s), dayKey).flat();
      const ends = recordedEnds(run);
      return [...run, ...(ends.start ? [ends.start] : []), ...(ends.end ? [ends.end] : [])];
    }));
  };
  const [notice, setNotice] = useState<{ scope: string; text: string } | null>(null);
  const say = (text: string) => setNotice({ scope: focusScope, text });
  const shownNotice = notice && notice.scope === focusScope ? notice.text : null;

  // One person: direct load (duplicate clicks ignored). Several people: a confirmation queue, one person at a time.
  const busy = useRef(false);
  const loadOne = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await road.load();
      markShown(r.loaded, dayKey);
      if (r.loaded.length) fitLoaded(r.answers);
      if (r.failed > 0 || r.loaded.length < r.ids.length) say("Some routes could not be loaded. The map keeps showing their Cleaned GPS; nothing is drawn as a road route for them.");
    } finally { busy.current = false; }
  };
  const queueScope = JSON.stringify([sel, inScopeIds]);
  const [queue, setQueue] = useState<LoadQueue | null>(null);
  const qToken = useRef(0);
  const activeQueue = queueValid(queue, queueScope) ? queue : null; // a changed selection invalidates the rest of the queue
  const qPerson = queuePerson(activeQueue);
  const nameOf = useMemo(() => new Map(personOptions(list).map((p) => [p.key, p.label])), [list]);
  const dayText = dayKey ? dayLabel(dayKey) : "All days";

  const toolbarPeople = useMemo(() => personOptions(list), [list]);
  const toolbarSessions = useMemo(() => sessionOptions(list, sel.person), [list, sel.person]);
  const toolbarDays = useMemo(() => dayOptions(scopedList, drawnOf), [scopedList]);
  const allCached = inScope.length > 0 && inScope.every((s) => cached.has(s.id));
  const allShown = inScope.length > 0 && inScope.every((s) => roadData.has(s.id));
  // The button is enabled for every VALID selection (one that holds recorded GPS). Pressing it never sends a request when the server's own
  // dry run says nothing can be requested: the Cleaned GPS view stays and the reason is shown.
  const onLoad = () => {
    setNotice(null);
    if (!inScope.length) return;
    if (road.disabled) { say("Estimated road routes are switched off on the server. The map shows the Cleaned GPS as recorded."); return; }
    if (allCached) { markShown(inScopeIds, dayKey); fitLoaded(new Map(cached)); return; } // already answered earlier: show it again, no request
    if (multi) {
      markShown(inScope.filter((s) => cached.has(s.id)).map((s) => s.id), dayKey);
      qToken.current += 1;
      setQueue(startQueue(qToken.current, queueScope, people.filter((p) => inScope.some((s) => personKeyOf(s.person) === p && !cached.has(s.id)))));
      return;
    }
    const plan = road.plan;
    if (plan.ready && !plan.failed && plan.upperBound === 0) { say(plan.windows === 0 ? "No moving GPS segment in this selection, so there is nothing to request. The map shows the Cleaned GPS." : "Daily request budget used — no request was sent. The map shows the Cleaned GPS."); return; }
    void loadOne();
  };
  const load = {
    label: "Load Estimated Route", disabled: !inScope.length || road.loading || !!qPerson, loading: road.loading, onClick: onLoad,
    hint: !inScope.length ? "Choose a person, session or date that has recorded GPS to load its route." : shownNotice
      ?? (multi ? `${people.length} people selected: each person is confirmed separately before any request.`
        : allShown ? null : road.plan.failed ? "The request estimate is not available; the server decides when you press Load." : !road.plan.ready ? "Estimating requests…"
        : road.plan.windows === 0 ? "No moving GPS segment in this selection: nothing to request." : road.plan.remainingToday === 0 ? "Daily request budget used — Load keeps the Cleaned GPS view."
        : `At most ${road.plan.upperBound} Google Routes request${road.plan.upperBound === 1 ? "" : "s"} (limit ${road.plan.buildCap} per session per load, ${road.plan.remainingToday} left today).`),
  };

  // Clear: back to the default Cleaned GPS view (Everyone / All sessions / All days). Forgets what was loaded in this page, stops a replay,
  // drops the confirmation queue and any isolation. No request; nothing is deleted on the server; unrelated page filters are kept.
  const clear = () => { choose(EMPTY_SELECTION); setQueue(null); setClearN((n) => n + 1); setSeg(null); setStayId(null); setHl(null); setShown(new Set()); setFocus(null); setNotice(null); };

  // Loaded Routes click: show only that route (fit to it); the same row again, or "All Routes", shows every route of the selection again.
  const pickEntry = useCallback((row: RouteEntry | null) => {
    if (!row) { setFocus(null); fitPoints(routes.flatMap((r) => r.points)); return; }
    setFocus({ id: row.id, scope: focusScope });
    fitPoints(row.model.runs.flatMap((r) => r.pts));
  }, [routes, focusScope]);

  const range = filters.from || filters.to ? `${filters.from || "…"} → ${filters.to || "…"}` : "All dates";
  const visits = useSessionVisits(projectId, sub === "visits" ? selected : null);
  const scopeText = `${sel.person === EVERYONE ? "Everyone" : nameOf.get(sel.person) ?? "Person"} · ${selSession ? sessionName(selSession) : "All sessions"} · ${dayText}`;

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

      {q.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !list.length ? <EmptyState title="No sessions" description="No session matches these filters." /> : (
        <SessionToolbar people={toolbarPeople} sessions={toolbarSessions} days={toolbarDays} value={sel} onChange={choose} onClear={clear} load={load} />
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

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => issue("fit")}><Maximize className="size-4" aria-hidden />Fit all</Button>
          {viewLabel ? <span role="status" className="rounded-full bg-[#F3F6FB] px-3 py-1 text-xs font-semibold text-[#102449]">{viewLabel}</span> : null}
          {single && split?.unsplitReason && modeCount.road > 0 ? <span className="text-[11px] text-[#6B7280]">Shown as one complete route: Outbound / Return not separated ({JOURNEY_REASON_TEXT[split.unsplitReason]}).</span> : null}
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
          <MapBlock key={projectId} persons={persons} shops={shops} route={[]} routeColor="#2563EB" routes={mapRoutes} selectedRouteId={null} selectedPersonId={selected} selectedShopId={shopId} command={command} onPickPerson={pickRoute} onPickShop={pickShop} height={560} onMap={onMap} faded={false} stationary={stationary} onPickStationary={pickStay} onPickSegment={pickSegment} />
          {segment && (!dayKey || segment.date === dayKey) && !stay && !shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]"><div className="pointer-events-auto"><SegmentCard d={segment} onClose={() => setSeg(null)} /></div></div>
          ) : null}
          {stay && !shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(380px,calc(100%-24px))]"><div className="pointer-events-auto"><StayCard group={stay} onClose={() => setStayId(null)} /></div></div>
          ) : null}
          {shop ? (
            <div className="pointer-events-none absolute left-3 top-3 w-[min(360px,calc(100%-24px))]">
              <div className="pointer-events-auto"><ShopCard shops={shopRows?.filter((x) => shopIds.includes(x.id)) ?? [shop]} selected={shop} onSelect={(id) => setShopId(id)} onClose={() => { setShopId(null); setShopIds([]); }} people={livePeople} /></div>
            </div>
          ) : null}
        </div>
        {entries.length ? <LoadedRoutes rows={entries} map={gmap} resetKey={resetKey} focusId={focusId} onFocus={pickEntry} /> : null}
        {inScope.length ? <CoverageStatus road={road} cov={cov} scope={`${scopeText} · ${inScope.length} session${inScope.length === 1 ? "" : "s"}`} outdated={outdated} perPerson={multi} sampledOnly={road.disabled}
          note={thinnedLoaded ? "Long sessions are drawn with fewer points than recorded; road coverage counts every matched pair, so the drawn road can be shorter than the matched coverage." : null} /> : null}
      </div>

      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        <div role="tablist" aria-label="Overall tracking views" className="mb-3 flex flex-wrap items-center gap-2">
          {([["details", "Tracking Details"], ["route", "Route & Travel"], ["visits", "Shop Visits"], ["alerts", "Alerts"]] as const).map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={sub === k} onClick={() => setSub(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${sub === k ? "bg-[#111827] text-white" : "bg-[#F3F4F6] text-[#374151]"}`}>{l}</button>)}
          <label className="ml-auto text-xs text-[#4B5563]">Session&nbsp;
            <select value={selected ?? ""} onChange={(e) => { const s = list.find((x) => x.id === e.target.value); choose(s ? { person: personKeyOf(s.person), session: s.id, day: rawSel.day } : { ...rawSel, session: ALL }); }} className="h-8 rounded-lg border border-[#E5E7EB] px-2 text-sm" aria-label="Session">
              <option value="">All selected sessions</option>
              {scopedList.map((s) => <option key={s.id} value={s.id}>{labelOf(s)}</option>)}
            </select>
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
                <tbody>{(selSession ? [selSession] : scopedList).flatMap((s) => s.points.map((p, i) => (
                  <tr key={`${s.id}-${i}`} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{labelOf(s)}</td><td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</td><td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{p.quality === "PREFERRED" ? "Preferred" : p.quality === "ACCEPTABLE" ? "Acceptable" : p.quality === "LOW" ? "Low accuracy" : "-"}</td><td className="px-2 py-1">{i === 0 ? "-" : `${p.legM} m`}</td><td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : "On time"}</td></tr>
                )))}</tbody>
              </table>
            </div>
            {(selSession ? [selSession] : scopedList).filter((s) => s.skippedPoints || s.missingIntervals.length).map((s) => (
              <p key={s.id} className="rounded-lg bg-[#FFFBEB] p-2 text-[#92400E]">{labelOf(s)}: {s.skippedPoints} point(s) not used ({s.skippedBy.poorAccuracy} low accuracy, {s.skippedBy.jump} impossible jump, {s.skippedBy.duplicate} repeated, {s.skippedBy.invalid} invalid){s.missingIntervals.length ? `; ${s.missingIntervals.length} gap(s) without GPS: ${s.missingIntervals.slice(-3).map((g) => `${fmtAt(g.from)} → ${fmtAt(g.to)}`).join("; ")}` : ""}.</p>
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
    </div>
  );
}
