"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarClock, Clock, Crosshair, ExternalLink, LocateFixed, Maximize, OctagonX, Timer, X } from "lucide-react";
import { istTime, shopPinColor, shopStatusLabel, shopTone, sortedVisits, visitRows, type ShopVisitRow, type VisitRows } from "@/lib/shop-visit";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/states";
import { useForceEnd, useLiveView, useRecceSessions, useRoadScope, useSessionRoute, useSessionVisits, useTrackingAlerts, type LivePerson, type LiveShop, type ShopStatus } from "@/lib/api/recceSessions";
import { HEALTH, hms, Pill } from "./recce-sessions";
import { TrackingMap, type MapCommand, type MapPerson, type MapRoute, type MapRoutePoint, type MapShop } from "./tracking-map";
import { TotalTravel, useMapInstance } from "./route-playback";
import { SessionToolbar } from "./session-view";
import { LoadedRoutes } from "./loaded-routes";
import { loadedRow, type LoadedRow, type RouteEntry } from "@/lib/route-replay";
import { ALL, assignColors, dayOptions, groupKeysOldestFirst, personKeyOf, personOptions, routeGroups, sessionName, sessionOfGroup, sessionOptions, type SelSession } from "@/lib/session-selection";
import { segmentDetails } from "@/lib/tracking-segment";
import { SegmentCard } from "./segment-card";
import { CoverageStatus } from "./road-coverage";
import { roadOutdated } from "@/lib/road-scope";
import { allSampled, buildDays, roadScope, scopeCoverage, scopeDistance, scopeRuns, withRoadPath, type Track } from "@/lib/tracking-playback";
import { intervalPoints, stayGroups, stayMarkers, StayCard, TravelTimeline, type AnalysedSession, type PickedInterval } from "./travel-timeline";
import { SessionCapture } from "./session-periods";
import { RecceReports } from "./shop-extras";
import { fmtAt } from "./ui";

const COLORS = ["#2563EB", "#9333EA", "#F97316", "#DB2777", "#0D9488", "#CA8A04", "#4F46E5", "#E11D48"];
const SHOP_COLOR: Record<ShopStatus, string> = { SUBMITTED: "#16A34A", PENDING: "#F59E0B", REWORK: "#DC2626", NOT_STARTED: "#94A3B8" };
const TONE = {
  green: { box: "border-[#BBF7D0] bg-[#F0FDF4]", icon: "text-[#16A34A]", pill: "bg-[#BBF7D0] text-[#166534]" },
  orange: { box: "border-[#FED7AA] bg-[#FFF7ED]", icon: "text-[#EA580C]", pill: "bg-[#FED7AA] text-[#9A3412]" },
  red: { box: "border-[#FECACA] bg-[#FEF2F2]/60", icon: "text-[#DC2626]", pill: "bg-[#FECACA] text-[#991B1B]" },
} as const;
const SHOP_LABEL: Record<ShopStatus, string> = { SUBMITTED: "Submitted / Completed", PENDING: "Pending", REWORK: "Rework Required", NOT_STARTED: "Not started / unknown" };
type Sub = "details" | "route" | "visits" | "alerts";
const SUBS: { key: Sub; label: string }[] = [{ key: "details", label: "Tracking Details" }, { key: "route", label: "Route & Travel" }, { key: "visits", label: "Shop Visits" }, { key: "alerts", label: "Alerts" }];
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
const mins = (ms: number) => (ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);
const gmaps = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

/** Small self-ticking components: only they re-render every second, never the map or the page around it. */
const useTick = (everyMs: number) => { const [now, set] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => set(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]); return now; };
function Elapsed({ since, baseMs, generatedAt, running }: { since?: string; baseMs?: number; generatedAt?: string; running: boolean }) {
  const now = useTick(running ? 1000 : 3_600_000);
  const ms = running ? (since ? now - new Date(since).getTime() : (baseMs ?? 0) + (generatedAt ? Math.max(0, now - new Date(generatedAt).getTime()) : 0)) : (baseMs ?? 0);
  return <span className="tabular-nums">{hms(ms)}</span>;
}
function Ago({ iso }: { iso: string | null }) {
  const now = useTick(30_000);
  if (!iso) return <>-</>;
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return <>{m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`}</>;
}

function PersonCard({ p, projectCode, shop, onClose }: { p: LivePerson; projectCode: string; shop: LiveShop | null; onClose: () => void }) {
  const loc = p.lastLocation;
  const d = p.distanceToShop;
  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm shadow" role="dialog" aria-label={`${p.person.name} location`}>
      <div className="flex items-start justify-between gap-2"><div><p className="font-semibold text-[#111827]">{p.person.name}</p><p className="text-xs text-[#6B7280]">{p.person.type === "VENDOR" ? `Vendor${p.person.vendorName ? ` · ${p.person.vendorName}` : ""}` : "In-house"} · {projectCode}</p></div><button type="button" onClick={onClose} className="text-xs text-[#6B7280] hover:underline">Close</button></div>
      <div className="mt-2 flex flex-wrap items-center gap-1"><Pill s={p.status === "ACTIVE" ? { label: "Active", color: "#B45309", bg: "#FFFBEB" } : { label: "Ended", color: "#475569", bg: "#F1F5F9" }} /><Pill s={p.status === "ACTIVE" ? HEALTH[p.tracking.health] : HEALTH.STOPPED} /></div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <div className="col-span-2"><dt className="text-[#6B7280]">{loc ? loc.label : "Location"}</dt><dd className="font-medium">{loc ? <a className="text-[#2563EB] hover:underline" href={gmaps(loc.lat, loc.lng)} target="_blank" rel="noopener noreferrer">{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} · View in Google Maps</a> : "Location unavailable"}</dd></div>
        <div><dt className="text-[#6B7280]">GPS accuracy</dt><dd>{loc ? `±${Math.round(loc.accuracy)} m` : "-"}</dd></div>
        <div><dt className="text-[#6B7280]">Captured</dt><dd>{loc?.at ? <>{fmtAt(loc.at)} (<Ago iso={loc.at} />)</> : "-"}</dd></div>
        <div><dt className="text-[#6B7280]">Last sync</dt><dd>{p.tracking.lastSyncAt ? fmtAt(p.tracking.lastSyncAt) : "-"}</dd></div>
        <div><dt className="text-[#6B7280]">Session</dt><dd><Elapsed baseMs={p.durationMs} generatedAt={undefined} since={p.status === "ACTIVE" ? p.startedAt : undefined} running={p.status === "ACTIVE"} /></dd></div>
        <div><dt className="text-[#6B7280]">At same place (estimated)</dt><dd>{p.stationary.status === "STATIONARY" ? `about ${mins(p.stationary.durationMs)}` : p.stationary.status === "STALE" ? `${mins(p.stationary.durationMs)} until the last point (tracking not recent)` : p.stationary.status === "MOVING_OR_NEW" ? "Not established" : "Unknown"}</dd></div>
        <div><dt className="text-[#6B7280]">Travelled (estimated)</dt><dd>{km(p.distanceTravelledM)} · {p.acceptedPoints} points</dd></div>
        {shop ? <div className="col-span-2"><dt className="text-[#6B7280]">Distance from {shop.name || shop.code} (straight line)</dt><dd className="font-medium">{!d ? "…" : d.available ? `${km(d.metres)}${d.stale ? ` · from the last known location (${d.basedOn ? fmtAt(d.basedOn) : "time unknown"})` : ""}` : d.reason === "SHOP_LOCATION_UNAVAILABLE" ? "Shop location unavailable" : d.reason === "PERSON_LOCATION_UNAVAILABLE" ? "Person location unavailable" : "Shop not found"}</dd></div> : null}
      </dl>
    </div>
  );
}

/** Time spent on the shop = the app interaction times the phone recorded (not a confirmed physical arrival / departure). Keyed by shop: no stale visit. */
function TimeSpent({ visits, tone }: { visits: ShopVisitRow[]; tone: keyof typeof TONE }) {
  const [pick, setPick] = useState(0);
  const v = visits[Math.min(pick, visits.length - 1)];
  const r = v ? visitRows(v) : null;
  return (
    <section className={`mt-2 rounded-xl border p-2.5 ${TONE[tone].box}`} aria-label="Time spent on shop" data-tone={tone}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#102449]"><Clock className={`size-4 ${TONE[tone].icon}`} aria-hidden />Time Spent on Shop</h3>
      {!v || !r ? <p className="mt-1 text-xs text-[#6B7280]">Visit timing not available.</p> : (
        <>
          {visits.length > 1 ? (
            <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Visits to this shop">
              {visits.map((x, i) => <button key={`${x.sessionId}-${x.openedAt}`} type="button" onClick={() => setPick(i)} className={`rounded-full border px-2 py-0.5 text-[11px] ${i === pick ? "border-[#2563EB] bg-[#EFF6FF]" : "border-[#E5E7EB] bg-white"}`}>{x.person.name} · {istTime(x.openedAt)}</button>)}
            </div>
          ) : null}
          <VisitBody v={v} r={r} tone={tone} who={visits.length > 1 ? null : v.person.name} />
        </>
      )}
    </section>
  );
}
function VisitBody({ v, r, who, tone }: { v: ShopVisitRow; r: VisitRows; who: string | null; tone: keyof typeof TONE }) {
  const active = r.state === "ACTIVE";
  const now = useTick(active ? 30_000 : 3_600_000);
  const rows = active ? visitRows(v, now - new Date(v.openedAt).getTime()) : r;
  return (
    <>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="flex items-center gap-1 text-[#6B7280]"><CalendarClock className="size-3.5" aria-hidden />Arrival Time</dt><dd className="font-medium">{rows.arrival}</dd>
        <dt className="flex items-center gap-1 text-[#6B7280]"><CalendarClock className="size-3.5" aria-hidden />Departure Time</dt><dd className="font-medium">{rows.departure}</dd>
        <dt className="flex items-center gap-1 text-[#6B7280]"><Timer className="size-3.5" aria-hidden />Time Spent</dt>
        <dd><span className={rows.totalHighlight ? `inline-block rounded-full px-2 py-0.5 font-semibold ${TONE[tone].pill}` : "font-medium"}>{rows.total}</span></dd>
      </dl>
      <p className="mt-1.5 text-[11px] leading-snug text-[#6B7280]">In-app interaction (estimated){who ? ` · ${who}` : ""}: from when the shop was opened to when it was closed in the app. It is not a confirmed physical arrival or departure.{rows.note ? ` ${rows.note}` : ""}</p>
    </>
  );
}

export function ShopCard({ shops, selected, onSelect, onClose, onOpenShop }: { shops: LiveShop[]; selected: LiveShop; onSelect: (id: string) => void; onClose: () => void; onOpenShop?: () => void }) {
  return (
    <div className="max-h-[min(536px,70vh)] overflow-y-auto overscroll-contain rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm shadow" role="dialog" aria-label={`Shop ${selected.code}`}>
      {shops.length > 1 ? <div className="mb-2 flex flex-wrap gap-1" aria-label="Shops at this spot">{shops.map((x) => <button key={x.id} type="button" onClick={() => onSelect(x.id)} className={`rounded-full border px-2 py-0.5 text-xs ${x.id === selected.id ? "border-[#2563EB] bg-[#EFF6FF]" : "border-[#E5E7EB]"}`}>{x.code}</button>)}</div> : null}
      <div className="flex items-start justify-between gap-2">
        <div><p className="font-semibold text-[#111827]">{selected.name || selected.code}</p><p className="text-xs text-[#6B7280]">{selected.code}</p></div>
        <div className="-mr-1 -mt-1 flex shrink-0 items-center gap-0.5">
        {onOpenShop ? <button type="button" onClick={onOpenShop} aria-label={`Open ${selected.code} recce details`} title="Open this shop's recce details" className="inline-flex size-7 items-center justify-center rounded-full text-[#2563EB] hover:bg-[#EFF6FF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"><ExternalLink className="size-4" aria-hidden /></button> : null}
        <button type="button" onClick={onClose} aria-label="Close shop details" title="Close" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"><X className="size-4" aria-hidden /></button>
        </div>
      </div>
      <p className="mt-1 text-xs text-[#4B5563]">{selected.address || "No address"}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <div><dt className="text-[#6B7280]">Status</dt><dd className="inline-flex items-center gap-1 font-medium"><span className="size-2.5 rounded-full" style={{ background: shopPinColor(selected) }} aria-hidden />{shopStatusLabel(selected, SHOP_LABEL[selected.status])}</dd></div>
        <div><dt className="text-[#6B7280]">Assigned to</dt><dd>{selected.assignedName ?? "Not assigned"}</dd></div>
        <div className="col-span-2"><dt className="text-[#6B7280]">GPS</dt><dd><a className="text-[#2563EB] hover:underline" href={gmaps(selected.lat, selected.lng)} target="_blank" rel="noopener noreferrer">{selected.lat.toFixed(5)}, {selected.lng.toFixed(5)} · View in Google Maps</a></dd></div>
      </dl>
      <TimeSpent key={selected.id} visits={sortedVisits(selected.visits)} tone={shopTone(selected)} />
      {/* Existing authorised report API: bytes come through the login as a temporary blob, never a stored public link. */}
      <div className="mt-2">
        {selected.submissionId ? <RecceReports id={selected.submissionId} compact /> : <p className="rounded-lg bg-[#F9FAFB] p-2 text-xs text-[#6B7280]">Report Not Available — no recce has been submitted for this shop yet.</p>}
      </div>
      <p className="mt-1 text-[11px] text-[#9CA3AF]">Full recce details: open this shop in the Shop Details tab.</p>
    </div>
  );
}

const MapBlock = memo(function MapBlock(props: React.ComponentProps<typeof TrackingMap>) { return <TrackingMap {...props} />; });

/** Project Live Tracking: where each person is (Live View) or where they went (History), on a map. Only this project's sessions. */
export function SessionTracking({ projectId, projectCode, initialSessionId, canForceEnd, onBack }: { projectId: string; projectCode: string; initialSessionId: string; canForceEnd: boolean; onBack: () => void }) {
  const [shopIds, setShopIds] = useState<string[]>([]);
  const [shopId, setShopId] = useState<string | null>(null);
  const live = useLiveView(projectId, shopId);
  const sessions = useRecceSessions(projectId, { page: 1, limit: 100 });
  const [mode, setMode] = useState<"live" | "history">("live");
  const [filter, setFilter] = useState<"ALL" | "IN_HOUSE" | "VENDOR">("ALL");
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [sub, setSub] = useState<Sub>("details");
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState("");
  const [card, setCard] = useState<"person" | "shop" | null>(null);
  const [command, setCommand] = useState<MapCommand>({ kind: "fit", token: 0 });
  const force = useForceEnd(projectId);
  const current = sessions.data?.items.find((s) => s.id === sessionId);
  const route = useSessionRoute(projectId, sessionId, current?.status === "ACTIVE");
  const visits = useSessionVisits(projectId, sub === "visits" ? sessionId : null);
  const alerts = useTrackingAlerts(projectId, sub === "alerts" ? sessionId : null);
  const issue = useCallback((kind: MapCommand["kind"], id?: string) => setCommand((c) => ({ kind, ...(id ? { id } : {}), token: c.token + 1 })), []);

  const all = live.data?.persons;
  const colorOf = useCallback((id: string) => COLORS[Math.max(0, (all ?? []).findIndex((p) => p.person.id === id)) % COLORS.length]!, [all]);
  const persons = useMemo(() => (all ?? []).filter((p) => filter === "ALL" || p.person.type === filter), [all, filter]);
  const selected: LivePerson | undefined = all?.find((p) => p.sessionId === sessionId);
  const shopRows = live.data?.shops;
  const shop = shopRows?.find((x) => x.id === shopId) ?? null;

  const routeColor = colorOf(selected?.person.id ?? "");
  const [day, setDay] = useState<string | null>(null);
  const [gmap, onMap] = useMapInstance();
  const history = mode === "history";
  const [stayId, setStayId] = useState<string | null>(null);
  const [seg, setSeg] = useState<{ sessionId: string; group: string; at: string } | null>(null);
  const [hl, setHl] = useState<PickedInterval | null>(null);
  const rd = route.data && route.data.sessionId === sessionId ? route.data : null;
  // Days come from the recorded points, the same for every view of this session.
  const days = useMemo(() => buildDays(history && rd ? [{ points: rd.points }] : []), [history, rd]);
  const dayInfo = days.find((x) => x.key === day) ?? null; // a day this session has no point on falls back to All days
  const dayKey = dayInfo?.key ?? null;
  // Estimated road route (History only) of this session and day: loaded by the button, never by a view, day, timer or map change.
  const roadIds = useMemo(() => (history && rd ? [sessionId] : []), [history, rd, sessionId]);
  const road = useRoadScope(projectId, roadIds, rd && history ? [{ id: sessionId, stamp: `${rd.totalPoints}` }] : [], dayKey, history);
  const roadView = history && !road.disabled;
  const roadData = roadView ? road.data.get(sessionId) ?? null : null;
  // Cleaned path whenever the server sends its analysis (the Cleaned / Raw switch is gone; raw points stay in Route & Travel).
  const rawOn = !rd?.analysis;
  // Base = cleaned path (stationary members at the episode centre, single outliers left out) or every accepted point in Raw GPS.
  const basePoints = useMemo<MapRoute["points"]>(() => (rd ? (rawOn ? rd.points : rd.analysis!.path) : []), [rd, rawOn]);
  // Drawn / replayed points: the base points, plus the estimated road vertices once loaded for this scope (until then: sampled, dashed).
  const shownPoints = useMemo(() => (!roadView ? basePoints : roadData ? withRoadPath(basePoints, roadData.segments) : allSampled(basePoints)), [basePoints, roadView, roadData]);
  // History of ONE session: its loaded (accepted) points. Days and playback are built from this snapshot only.
  const tracks = useMemo<Track[]>(() => (history && route.data && route.data.sessionId === sessionId ? [{ id: sessionId, label: current?.person.name ?? "Person", color: routeColor, points: basePoints, distanceM: !rawOn && route.data.analysis ? route.data.analysis.summary.travelDistanceM : route.data.distanceM, thinned: route.data.points.length < route.data.totalPoints }] : []), [history, route.data, sessionId, current?.person.name, routeColor, basePoints, rawOn]);
  // Route groups of this session: one per IST day (END-point rule), coloured like Track Overall (person + session + day, stable).
  const selSessions = useMemo<SelSession[]>(() => {
    const items = sessions.data?.items ?? [];
    // "Session N" = order of the person's sessions by start, only when the list holds every session of the project (else the start time).
    const complete = !!sessions.data && sessions.data.meta.total <= items.length;
    const nth = new Map<string, number>();
    if (complete) for (const pk of new Set(items.map((x) => personKeyOf(x.person)))) items.filter((x) => personKeyOf(x.person) === pk).sort((a, b) => a.start.at.localeCompare(b.start.at)).forEach((x, i) => nth.set(x.id, i + 1));
    return items.map((x) => ({ id: x.id, number: nth.get(x.id) ?? null, person: x.person, startedAt: x.start.at }));
  }, [sessions.data]);
  const curSel = selSessions.find((x) => x.id === sessionId) ?? null;
  const curLabel = curSel ? (curSel.number != null ? sessionName(curSel) : `Session · ${fmtAt(curSel.startedAt)}`) : "Session";
  const histGroups = useMemo(() => (history && rd && curSel ? routeGroups([curSel], () => shownPoints, dayKey ?? ALL).map((g) => ({ ...g, sessionLabel: curLabel })) : []), [history, rd, curSel, shownPoints, dayKey, curLabel]);
  const groupColors = useMemo(() => assignColors(new Map(), curSel ? groupKeysOldestFirst([curSel], () => basePoints) : []), [curSel, basePoints]);
  const colorOfGroup = useCallback((k: string) => groupColors.get(k) ?? { color: routeColor, dashed: false }, [groupColors, routeColor]);
  const scopeKey = JSON.stringify([projectId, mode, sessionId, dayKey, filter, roadView, road.stamp, rawOn]);
  const cov = useMemo(() => scopeCoverage(roadData ? [{ segments: roadData.segments, gaps: roadData.gaps }] : [], dayKey), [roadData, dayKey]);
  const outdated = useMemo(() => !!roadData && roadOutdated(scopeRuns(basePoints, dayKey).flat(), basePoints[0]?.at, roadData), [roadData, basePoints, dayKey]);
  // Live View: the travelled distance the server reports per visible person; History: the chosen session (and day).
  const travel = useMemo(() => (history ? scopeDistance(tracks, dayKey) : { metres: persons.reduce((n, p) => n + (p.distanceTravelledM || 0), 0), approximate: false }), [history, tracks, dayKey, persons]);
  const combined = !history && new Set(persons.map((p) => p.person.id)).size > 1;

  // Stable arrays for the map: they change only when the DATA changes (not on a timer, not on selecting a card).
  const mapPersons = useMemo<MapPerson[]>(() => (mode === "history" ? persons.filter((p) => p.sessionId === sessionId) : persons).flatMap((p) => (p.lastLocation ? [{ id: p.sessionId, name: p.person.name, color: colorOf(p.person.id), lat: p.lastLocation.lat, lng: p.lastLocation.lng, stale: !p.lastLocation.live, live: p.lastLocation.live }] : [])), [persons, mode, sessionId, colorOf]);
  const mapShops = useMemo<MapShop[]>(() => (shopRows ?? []).map((x) => ({ id: x.id, code: x.code, name: x.name, lat: x.lat, lng: x.lng, color: shopPinColor(x) })), [shopRows]);
  // All Days: every segment in the colour of its IST day (END point rule), never joined across a GPS gap. A chosen day: only that day.
  const routePts = useMemo<MapRoutePoint[]>(() => [], []);
  const personName = current?.person.name ?? "Person";
  // Loaded Routes row of this session (History = one session): shown once its road route is loaded (or when the road estimate is off).
  const histRows = useMemo<LoadedRow[]>(() => {
    if (!history || !rd || !current || !histGroups.length || (roadView && !roadData)) return [];
    const dist = scopeDistance(tracks, dayKey);
    return [loadedRow({ sessionId, personName, sessionLabel: curLabel, status: current.status, durationMs: current.durationMs, travelM: dist.metres, travelApproximate: dist.approximate,
      groups: histGroups.map((g) => ({ key: g.key, day: g.day, ...colorOfGroup(g.key), points: g.points })), road: roadData ? roadScope(roadData.segments, dayKey) : null, dayFiltered: !!dayKey })];
  }, [history, rd, current, histGroups, roadView, roadData, tracks, dayKey, sessionId, personName, curLabel, colorOfGroup]);
  // One displayed Start / End on the first / last day group; a running session's last loaded point is not drawn as a stopped session.
  const dayRoutes = useMemo<MapRoute[] | undefined>(() => {
    if (!histGroups.length) return undefined;
    const row = histRows[0], ep = row?.endpoints ?? null, running = current?.status === "ACTIVE";
    const who = `${personName} · ${curLabel}`;
    return histGroups.map((g, i) => ({ id: g.key, ...colorOfGroup(g.key), label: `${g.personName} · ${g.sessionLabel} · ${g.dayLabel}`, points: g.points, arrows: true,
      start: ep && i === 0 ? ep.start : null, end: ep && i === histGroups.length - 1 ? ep.end : null,
      startTitle: `Displayed route start · ${who}`, endTitle: running ? `Last loaded point · ${who} (session still running)` : `Displayed route end · ${who}${row?.partial ? " (partial route)" : ""}`, endTone: running ? "last" : "stop",
      hideSampled: roadView, pointMarkers: !roadView }) satisfies MapRoute);
  }, [histGroups, histRows, colorOfGroup, roadView, current?.status, personName, curLabel]);
  const locate = useCallback((row: LoadedRow) => {
    const pts = row.model.runs.flatMap((r) => r.pts);
    if (pts.length) setCommand((c) => ({ kind: "area", points: pts, token: c.token + 1 }));
  }, [setCommand]);
  const analysed = useMemo<AnalysedSession[]>(() => (rd?.analysis ? [{ id: rd.sessionId, label: personName, personName, analysis: rd.analysis }] : []), [rd, personName]);
  const groups = useMemo(() => (history && !rawOn ? stayGroups(analysed, dayKey) : []), [history, rawOn, analysed, dayKey]);
  const stationary = useMemo(() => stayMarkers(groups), [groups]);
  const stay = groups.find((g) => g.id === stayId) ?? null;
  const pickStay = useCallback((id: string) => { setStayId(id); setCard(null); }, []);
  // A clicked timeline row (History): travel interval drawn on top in yellow, a stay opens its card; the map moves to it.
  const hlSession = hl && history ? analysed.find((s) => s.id === hl.sessionId) ?? null : null;
  const hlRoute = useMemo<MapRoute | null>(() => {
    if (!hl || !hlSession || hl.iv.kind !== "TRAVEL" || rawOn) return null;
    const pts = intervalPoints(hlSession.analysis, hl.iv);
    return pts.length > 1 ? { id: "__highlight", color: "#FACC15", label: "Selected travel interval", points: pts, start: null, end: null } : null;
  }, [hl, hlSession, rawOn]);
  // Clicked segment (Individual Track): resolved to the recorded pair that contains the click, described with the server's own fields.
  const segment = useMemo(() => { const dd = seg && seg.sessionId === sessionId && history ? segmentDetails({ at: seg.at, points: basePoints, segments: roadView ? roadData?.segments : null, person: personName, session: curLabel, days }) : null; return dd && seg ? { ...dd, dayColor: colorOfGroup(seg.group).color } : null; }, [seg, sessionId, history, basePoints, roadView, roadData, personName, days, curLabel, colorOfGroup]);
  const pickSegment = useCallback((p: { routeId: string; at: string }) => { setSeg({ sessionId: sessionOfGroup(p.routeId), group: p.routeId, at: p.at }); setStayId(null); }, [setSeg, setStayId]);
  const mapRoutes = useMemo(() => (hlRoute ? [...(dayRoutes ?? []), hlRoute] : dayRoutes), [dayRoutes, hlRoute]);
  const pickInterval = useCallback((p: PickedInterval | null) => {
    setHl(p);
    if (!p) return;
    const s = analysed.find((x) => x.id === p.sessionId);
    if (!s) return;
    if (p.iv.kind === "STATIONARY") { const id = p.iv.episodeId; const g = groups.find((x) => x.visits.some((v) => v.episode.id === id)); if (g) pickStay(g.id); }
    const pts = intervalPoints(s.analysis, p.iv);
    if (pts.length) setCommand((c) => ({ kind: "area", points: pts.map((x) => ({ lat: x.lat, lng: x.lng })), token: c.token + 1 }));
  }, [analysed, groups, pickStay]);

  // History Session View: Name -> that person's latest session; Sessions -> one of that person's sessions; Days -> a day of this session.
  const curPerson = curSel ? personKeyOf(curSel.person) : "";
  const histPeople = useMemo(() => personOptions(selSessions), [selSessions]);
  const histSessions = useMemo(() => sessionOptions(selSessions, curPerson).map((o) => { const x = selSessions.find((y) => y.id === o.id); return x && x.number == null ? { ...o, label: `Session · ${fmtAt(x.startedAt)}` } : o; }), [selSessions, curPerson]);
  const histDays = useMemo(() => (curSel ? dayOptions([curSel], () => basePoints) : []), [curSel, basePoints]);
  const chooseHistory = (next: { person: string; session: string; day: string }) => {
    if (next.person !== curPerson) {
      const latest = selSessions.filter((x) => personKeyOf(x.person) === next.person).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      if (latest) { setSessionId(latest.id); setDay(null); setSeg(null); }
      return;
    }
    if (next.session && next.session !== sessionId && selSessions.some((x) => x.id === next.session && personKeyOf(x.person) === curPerson)) { setSessionId(next.session); setDay(null); setSeg(null); return; }
    setDay(next.day || null);
  };
  const loadBusy = useRef(false);
  const loadHistory = async () => {
    if (loadBusy.current) return; // duplicate click
    loadBusy.current = true;
    try {
      const r = await road.load();
      const a = r.answers.get(sessionId);
      if (a) { // fit once to the loaded route of this session / day, with its recorded Start / End
        const run = scopeRuns(withRoadPath(basePoints, a.segments), dayKey).flat();
        if (run.length) setCommand((c) => ({ kind: "area", points: run.map((p) => ({ lat: p.lat, lng: p.lng })), token: c.token + 1 }));
      }
    } finally { loadBusy.current = false; }
  };
  const histLoaded = road.asked > 0 && road.loaded === road.asked;
  const histLoad = road.disabled
    ? { label: "Road route off", disabled: true, loading: false, onClick: () => {}, hint: "The estimated road route is switched off on the server; the map shows the cleaned GPS samples." }
    : { label: histLoaded ? "Route loaded" : "Load Estimated Route", disabled: !rd || road.loading || histLoaded || !road.plan.ready || road.plan.failed || road.plan.upperBound === 0, loading: road.loading, onClick: () => void loadHistory(),
        hint: !rd || histLoaded ? null : road.plan.failed ? "The request estimate is not available; please reopen this view." : !road.plan.ready ? "Estimating requests…" : road.plan.windows > 0 && road.plan.remainingToday === 0 ? "Route load unavailable — daily request budget used." : road.plan.windows === 0 ? "No moving GPS segment in this selection: nothing to request." : `At most ${road.plan.upperBound} Google Routes request${road.plan.upperBound === 1 ? "" : "s"} (limit ${road.plan.buildCap} per load, ${road.plan.remainingToday} left today).` };

  const pickPerson = useCallback((id: string) => { setSessionId(id); setSub("details"); setCard("person"); }, []);
  const pickShop = useCallback((ids: string[]) => { setShopIds(ids); setShopId(ids[0] ?? null); setCard("shop"); }, []);
  const stale = route.data?.tracking.stale;
  const grouped = shopRows?.filter((x) => shopIds.includes(x.id)) ?? [];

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
      {history && curSel ? <SessionToolbar lockEveryone people={histPeople} sessions={histSessions} days={histDays} value={{ person: curPerson, session: sessionId, day: dayKey ?? ALL }} onChange={chooseHistory} load={histLoad} /> : null}
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => issue("fit")}><Maximize className="size-4" aria-hidden />Fit all</Button>
            <Button size="sm" variant="outline" disabled={!selected?.lastLocation} onClick={() => selected && issue("person", selected.sessionId)}><LocateFixed className="size-4" aria-hidden />Locate person</Button>
            <Button size="sm" variant="outline" disabled={!shop} onClick={() => shop && issue("shop", shop.id)}><Crosshair className="size-4" aria-hidden />Locate shop</Button>
            <span className="text-xs text-[#6B7280]">Scroll, pinch or drag the map. It stays where you leave it.</span>
          </div>
          <div className="relative overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
            <MapBlock key={projectId} persons={mapPersons} shops={mapShops} route={routePts} routeColor={routeColor} selectedPersonId={sessionId} selectedShopId={shopId} command={command} onPickPerson={pickPerson} onPickShop={pickShop} routes={mapRoutes} onMap={onMap} faded={false} stationary={stationary} onPickStationary={pickStay} onPickSegment={pickSegment} />
            <div className="pointer-events-none absolute left-3 top-3 w-[min(340px,calc(100%-24px))] space-y-2">
              {segment && (!dayKey || segment.date === dayKey) && !card && !stay ? <div className="pointer-events-auto"><SegmentCard d={segment} onClose={() => setSeg(null)} /></div> : null}
              {stay && !card ? <div className="pointer-events-auto"><StayCard group={stay} onClose={() => setStayId(null)} /></div> : null}
              {card === "person" && selected ? <div className="pointer-events-auto"><PersonCard p={selected} projectCode={projectCode} shop={shop} onClose={() => setCard(null)} /></div> : null}
              {card === "shop" && shop ? <div className="pointer-events-auto"><ShopCard shops={grouped.length ? grouped : [shop]} selected={shop} onSelect={(id) => setShopId(id)} onClose={() => { setCard(null); setShopId(null); setShopIds([]); }} /></div> : null}
            </div>
          </div>
          <ul className="flex flex-wrap gap-3 text-xs text-[#6B7280]" aria-label="Map legend">{(Object.keys(SHOP_COLOR) as ShopStatus[]).map((k) => <li key={k} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full" style={{ background: SHOP_COLOR[k] }} aria-hidden />{SHOP_LABEL[k]}</li>)}<li>Grey person circle = location is not recent (not live)</li>{!history ? <li><TotalTravel metres={travel.metres} combined={combined} approximate={travel.approximate} /></li> : null}</ul>
          {history ? <>
            {histRows.length ? <LoadedRoutes rows={histRows.map((r): RouteEntry => ({ ...r, groupKey: r.id, sessionId: r.id, dayKey: r.dates[0]?.key ?? "", dateLabel: r.dateText, routeType: roadView ? "Estimated Road Route" : "Cleaned GPS", color: r.dates[0]?.color ?? "#2563EB", dashed: false, mode: roadView ? "ROAD" : "CLEANED", startAt: null, endAt: null }))} map={gmap} resetKey={scopeKey} focusId={null} onFocus={(row) => { if (row) locate(row); }} /> : null}
            {rd ? <CoverageStatus road={road} cov={cov} scope={`${personName} · ${curLabel} · ${dayInfo ? dayInfo.label : "All days"}`} outdated={outdated} sampledOnly={road.disabled}
              note={roadData && rd.analysis?.thinned ? "This long session is drawn with fewer points than recorded; road coverage counts every matched pair, so the drawn road can be shorter than the matched coverage." : null} /> : null}
          </> : null}
        </div>
        <aside className="max-h-[560px] overflow-auto rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" aria-label="People on this project">
          <h3 className="mb-2 text-sm font-semibold text-[#111827]">Assigned people</h3>
          {live.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : persons.length === 0 ? <p className="text-sm text-[#6B7280]">No sessions yet.</p> : (
            <ul className="space-y-2">
              {persons.map((p) => (
                <li key={p.sessionId}>
                  <button type="button" onClick={() => { pickPerson(p.sessionId); issue("person", p.sessionId); }} className={`w-full rounded-xl border p-2.5 text-left ${p.sessionId === sessionId ? "border-[#2563EB] bg-[#EFF6FF]" : "border-[#EEF0F3] hover:bg-[#FAFAFB]"}`}>
                    <span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: colorOf(p.person.id) }} aria-hidden /><span className="text-sm font-semibold text-[#111827]">{p.person.name}</span><Pill s={p.status === "ACTIVE" ? HEALTH[p.tracking.health] : HEALTH.STOPPED} /></span>
                    <span className="mt-1 block text-xs text-[#6B7280]">{p.person.type === "VENDOR" ? `Vendor${p.person.vendorName ? ` · ${p.person.vendorName}` : ""}` : "In-house"} · <Elapsed baseMs={p.durationMs} generatedAt={live.data?.generatedAt} running={p.status === "ACTIVE"} /></span>
                    <span className="block text-xs text-[#6B7280]">{p.lastLocation ? <>{p.lastLocation.label} · <Ago iso={p.lastLocation.at} /></> : "Location not available"}</span>
                    {p.stationary.status === "STATIONARY" ? <span className="block text-xs text-[#6B7280]">At same place ≈ {mins(p.stationary.durationMs)} (estimated)</span> : null}
                    {p.distanceToShop?.available ? <span className="block text-xs text-[#2563EB]">{km(p.distanceToShop.metres)} from {shop?.code}</span> : null}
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
            <div><dt className="text-xs text-[#6B7280]">Duration</dt><dd><Elapsed since={current.start.at} baseMs={current.durationMs} running={current.status === "ACTIVE"} /></dd></div>
            <div><dt className="text-xs text-[#6B7280]">Tracking</dt><dd><Pill s={current.status === "ACTIVE" ? HEALTH[current.tracking.health] : HEALTH.STOPPED} /></dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last GPS</dt><dd>{current.tracking.lastFixAt ? <>{fmtAt(current.tracking.lastFixAt)} (<Ago iso={current.tracking.lastFixAt} />)</> : "Not available"}{stale ? <span className="ml-1 font-semibold text-[#B45309]">not recent</span> : null}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">GPS accuracy</dt><dd>{selected?.lastLocation ? `±${Math.round(selected.lastLocation.accuracy)} m` : "-"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last sync</dt><dd>{current.tracking.lastSyncAt ? fmtAt(current.tracking.lastSyncAt) : "-"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">At same place (estimated)</dt><dd>{selected ? (selected.stationary.status === "STATIONARY" ? `about ${mins(selected.stationary.durationMs)}` : selected.stationary.status === "STALE" ? `${mins(selected.stationary.durationMs)} up to the last point` : "Not established") : "-"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Travelled (estimated)</dt><dd>{selected ? km(selected.distanceTravelledM) : "-"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Distance from selected shop (straight line)</dt><dd>{!shop ? "Select a shop on the map" : selected?.distanceToShop?.available ? km(selected.distanceToShop.metres) : selected?.distanceToShop ? "Unavailable" : "…"}</dd></div>
            <div><dt className="text-xs text-[#6B7280]">Last reported problem</dt><dd>{current.tracking.failure ? `${current.tracking.failure.reason.replaceAll("_", " ").toLowerCase()} · ${fmtAt(current.tracking.failure.at)}` : "None reported"}</dd></div>
          </dl>
        ) : sub === "route" ? (
          route.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : !route.data ? <p className="text-sm text-[#B91C1C]">Could not load the route.</p> : (
            <div className="space-y-2 text-sm">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div><p className="text-xs text-[#6B7280]">Travelled (estimated)</p><p className="font-semibold tabular-nums">{km(route.data.distanceM)}</p></div>
                <div><p className="text-xs text-[#6B7280]">Accepted GPS points</p><p className="font-semibold tabular-nums">{route.data.totalPoints}{route.data.skippedPoints ? ` (+${route.data.skippedPoints} ignored)` : ""}</p></div>
                <div><p className="text-xs text-[#6B7280]">Session duration</p><p className="font-semibold tabular-nums">{hms(route.data.sessionDurationMs)}</p></div>
                <div><p className="text-xs text-[#6B7280]">At same place (estimated)</p><p className="font-semibold">{route.data.stationary.current && route.data.stationary.current.durationMs > 0 ? `about ${mins(route.data.stationary.current.durationMs)}${route.data.stationary.status === "STALE" ? " (up to last point)" : ""}` : "Not established"}</p></div>
              </div>
              <div className="text-xs"><TravelTimeline sessions={analysed} day={dayKey} /></div>
              <p className="text-xs text-[#6B7280]">{route.data.distanceNote} {route.data.stationary.note}{route.data.skippedBy ? ` Ignored: ${route.data.skippedBy.poorAccuracy} low accuracy, ${route.data.skippedBy.jump} impossible jump, ${route.data.skippedBy.duplicate} repeated, ${route.data.skippedBy.invalid} invalid.` : ""}</p>
              {route.data.missingIntervals.length ? <p className="rounded-lg bg-[#FFFBEB] p-2 text-xs text-[#92400E]">Incomplete route: {route.data.missingIntervals.length} gap(s) with no GPS ({route.data.missingIntervals.slice(-3).map((g) => `${fmtAt(g.from)} → ${fmtAt(g.to)} (${mins(g.ms)})`).join("; ")}). The line is not a confirmed path across these gaps and the time is not counted as stationary.</p> : null}
              {route.data.stationary.episodes.length ? <p className="text-xs text-[#4B5563]">Stays (estimated): {route.data.stationary.episodes.slice(-5).map((e) => `${fmtAt(e.from)} · ${mins(e.durationMs)}`).join("; ")}</p> : null}
              <div className="text-xs"><SessionCapture day={dayKey} picked={hlSession ? hl!.key : null} onPick={history ? pickInterval : undefined}
                sessions={[{ id: route.data.sessionId, label: analysed[0]?.label ?? "This session", periods: route.data.periods, periodBasis: route.data.periodBasis, points: route.data.points, totalPoints: route.data.totalPoints, intervals: route.data.analysis?.intervals }]}
                pointView={<div className="max-h-64 overflow-auto rounded-xl border border-[#EEF0F3]"><table className="w-full text-xs"><thead><tr className="bg-[#F9FAFB] text-left"><th className="px-2 py-1.5">Time</th><th className="px-2 py-1.5">Source</th><th className="px-2 py-1.5">Accuracy</th><th className="px-2 py-1.5">Leg</th><th className="px-2 py-1.5">Sync</th></tr></thead>
                <tbody>{route.data.points.map((p, i) => <tr key={i} className="border-t border-[#F3F4F6]"><td className="px-2 py-1">{fmtAt(p.at)}</td><td className="px-2 py-1">{p.source}</td><td className="px-2 py-1">±{Math.round(p.accuracy)} m</td><td className="px-2 py-1">{Math.round(p.legM)} m</td><td className="px-2 py-1">{p.sync === "DELAYED" ? "Late (offline)" : "On time"}</td></tr>)}</tbody></table></div>} /></div>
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
