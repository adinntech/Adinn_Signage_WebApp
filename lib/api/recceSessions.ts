import type { ShopVisitRow } from "@/lib/shop-visit";
import { matchPollInterval } from "@/lib/route-verify";
import type { TrackingStateInfo } from "@/lib/tracking-state";
import { useCallback, useMemo } from "react";
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob, saveBlob } from "@/lib/api";
import { answersScope, loadRoads, planTotals, ROAD_MAX_SESSIONS, ROAD_READ_OPTIONS, roadKey, type RoadPlan } from "@/lib/road-scope";
import { loadRange, mergeRoadAnswers } from "@/lib/route-confirmation";
import { qs } from "./common";
import { isOpen, type CaptureRequestView } from "@/lib/capture-status";
import type { RouteRequestView } from "@/lib/route-state";
import type { EndLocationInfo } from "@/lib/end-location";

/**
 * Recce Sessions + live GPS tracking of ONE project (Recce Operations / Coordinator / Client Servicing read, Operations / Coordinator
 * force-end). The server decides every status, duration and distance; the web only shows them (the running timer is local).
 */
import type { GapDetail, RoutePersistence } from "@/lib/route-persistence";
const KEY = "recce-sessions";
const B = (projectId: string) => `/recce-review/tracking/projects/${projectId}`;

export type SessionType = "IN_HOUSE" | "VENDOR";
export type TrackingHealth = "TRACKING" | "DELAYED" | "INTERRUPTED" | "STOPPED" | "UNKNOWN";
export interface SessionGps { lat: number; lng: number; accuracy: number; flags: string[] }
export interface RecceSession {
  id: string;
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  assignedShops: { atStart: number | null; atEnd: number | null; current: number };
  status: "ACTIVE" | "ENDED";
  start: { at: string; gps: SessionGps | null };
  end: { at: string; gps: SessionGps | null; locationUnavailable: { reason: string; attemptedAt: string | null } | null; /** Automatic End only (additive): how the End location was found. */ locationInfo?: EndLocationInfo | null } | null;
  endKind: "END" | "COMPLETE_END" | "FORCE_END" | "AUTO_END" | null;
  /** Automatic daily End: `effectiveAt` = the cutoff the duration stops at, `processedAt` = when the server closed it. */
  autoEnded?: { reason: string; businessDate: string | null; effectiveAt: string; processedAt: string | null; late: boolean } | null;
  forced: { reason: string } | null;
  durationMs: number;
  applicableMs: number;
  distanceM: number | null;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null; failure: { reason: string; at: string } | null; fixCount: number } & TrackingStateInfo;
  longRunning: boolean;
}
export interface SessionsPage {
  project: { id: string; code: string; name: string };
  generatedAt: string;
  summary: { totalDurationMs: number; fullDurationMs: number; active: number; ended: number; total: number };
  persons: { id: string; name: string; type: SessionType }[];
  items: RecceSession[];
  meta: { page: number; limit: number; total: number };
}
export type MonitorStatus = "NOT_STARTED" | "REMINDER_1_SENT" | "REMINDER_2_SENT" | "REMINDER_3_SENT" | "OPERATIONS_ALERT_SENT" | "IN_PROGRESS" | "MANUALLY_ENDED" | "AUTO_ENDED" | "FORCE_ENDED" | "COMPLETED";
type Stage = { status: "SUBMITTED" | "FAILED" | "SKIPPED"; at: string; reason: string | null } | null;
export interface StartMonitorRow {
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  startedAt: string | null; startedLate: boolean;
  reminders: { REMINDER_1: Stage; REMINDER_2: Stage; REMINDER_3: Stage }; escalation: Stage;
  sessionId: string | null; endedAt: string | null; endKind: string | null;
  autoEnd: { effectiveAt: string; processedAt: string | null; reason: string; late: boolean } | null;
  status: MonitorStatus;
}
export interface StartMonitor {
  project: { id: string; code: string; name: string }; date: string; timezone: string;
  schedule: { REMINDER_1: string; REMINDER_2: string; REMINDER_3: string; ESCALATION: string; autoEnd: string; remindersEnabled: boolean; autoEndEnabled: boolean };
  summary: { assigned: number; started: number; notStarted: number; operationsAlerts: number; manuallyEnded: number; autoEnded: number; inProgress: number };
  rows: StartMonitorRow[];
}
/** Start reminders / escalation / End source of one business day (IST). Read only; the server decides every status. */
export const useStartMonitor = (projectId: string | null, date: string | null) =>
  useQuery({ queryKey: [KEY, "start-monitor", projectId, date], queryFn: () => api<StartMonitor>(`${B(projectId!)}/start-monitor${qs({ date })}`), enabled: !!projectId, refetchInterval: 60_000 });

export interface SessionFilters { personId?: string; type?: SessionType | ""; status?: "ACTIVE" | "ENDED" | ""; from?: string; to?: string; page?: number; limit?: number }

export const useRecceSessions = (projectId: string | null, f: SessionFilters) =>
  useQuery({
    queryKey: [KEY, "list", projectId, f],
    queryFn: () => api<SessionsPage>(`${B(projectId!)}/sessions${qs(f)}`),
    enabled: !!projectId,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

/** Exports EVERY session matching the filters (not only the visible page). */
export async function downloadSessionsExcel(projectId: string, code: string, f: SessionFilters) {
  const rest = { ...f };
  delete rest.page;
  delete rest.limit;
  const { blob, fileName } = await apiBlob(`${B(projectId)}/sessions/export${qs(rest)}`);
  saveBlob(blob, fileName ?? `recce-sessions-${code}.xlsx`);
}

export interface RoutePoint { at: string; receivedAt: string; lat: number; lng: number; accuracy: number; source: "START" | "PERIODIC" | "END"; legM: number; sync: "ON_TIME" | "DELAYED"; verification: string; /** Additive (newer servers). */ quality?: "PREFERRED" | "ACCEPTABLE" | "LOW" | null }

/**
 * Session Capture (Period View), derived on the server (never stored): chronological Stationary / Movement / Unknown periods of ONE
 * session. `to: null` + `open` = still running (no invented end). `points` = accepted GPS points in the period (heartbeats never count).
 * MOTION_STATE = the phone's confirmed states; GPS_TIMELINE = the existing GPS timeline (INTERVAL / older sessions). Older servers: absent.
 */
export type CapturePeriodKind = "STATIONARY" | "MOVEMENT" | "UNKNOWN";
export type CapturePeriodBasis = "MOTION_STATE" | "GPS_TIMELINE";
export interface CapturePeriod { seq: number; kind: CapturePeriodKind; from: string; to: string | null; open: boolean; durationMs: number; points: number; reason: string | null; episodeId: string | null }
export interface SessionRoute {
  sessionId: string; status: "ACTIVE" | "ENDED"; startedAt: string; endedAt: string | null;
  points: RoutePoint[]; totalPoints: number; skippedPoints: number; skippedBy?: { invalid: number; poorAccuracy: number; duplicate: number; jump: number }; rules?: { maxAccuracyM: number; maxSpeedKmh: number }; distanceM: number; distanceNote: string;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null; lastFix: { lat: number; lng: number; accuracy: number } | null; failure: { reason: string; at: string } | null; nextCaptureAt: string | null; stale: boolean };
  stationary: { radiusM: number; status: Stationary["status"]; current: { since: string; lastAt: string; durationMs: number; points: number } | null; episodes: { from: string; to: string; durationMs: number; points: number }[]; note: string };
  missingIntervals: { from: string; to: string; ms: number }[];
  sessionDurationMs: number;
  latestAccepted: { at: string; lat: number; lng: number; accuracy: number } | null;
  /** Newer servers: derived travel / stationary / unknown timeline and the cleaned path to draw. */
  periods?: CapturePeriod[]; periodBasis?: CapturePeriodBasis;
  analysis?: TrackAnalysis;
}
/** One derived stationary episode (location classification only: it does not mean the person was not working). */
export interface StationaryEpisode {
  id: string; seq: number; center: { lat: number; lng: number }; anchor: { lat: number; lng: number };
  from: string; to: string; durationMs: number; points: number; outliers: number; accuracyM: { min: number; max: number }; radiusM: number; maxSpreadM: number;
  /** Additive (tracking config v2 rollout): place of the stay, decided on the server. Absent on older servers, null = no known place. */
  place?: StayPlace | null;
}
/** ADINN Factory / Head Office (fixed 50 m zones), an assigned shop (50 m, GPS/MANUAL coordinates only) or several shops in range. */
export type StayPlace =
  | { kind: "FACTORY" | "HEAD_OFFICE"; id: string; name: string; distanceM: number }
  | { kind: "SHOP"; siteId: string; name: string; code: string | null; distanceM: number; basis: "GEOFENCE" | "APP_OPEN" }
  | { kind: "AMBIGUOUS"; candidates: number };
export type TimelineInterval =
  | { kind: "STATIONARY"; from: string; to: string; durationMs: number; episodeId: string }
  | { kind: "TRAVEL"; from: string; to: string; durationMs: number; startAt: { lat: number; lng: number }; endAt: { lat: number; lng: number }; distanceM: number; points: number; legs: { toAt: string; m: number }[] }
  | { kind: "UNKNOWN"; from: string; to: string; durationMs: number; reason: "GPS_GAP" | "NO_GPS_AFTER_START" | "NO_GPS_BEFORE_END" };
/** Derived on the server from the accepted points (never stored). `path` = stationary jitter drawn at one place, single outliers left out. */
export interface TrackAnalysis {
  rules: { radiusM: number; maxAccuracyM: number; maxGapMin: number; exitConfirmation: number };
  episodes: StationaryEpisode[]; intervals: TimelineInterval[];
  path: { at: string; lat: number; lng: number; accuracy: number; episodeId: string | null }[]; thinned: boolean;
  summary: { travelMs: number; stationaryMs: number; unknownMs: number; travelDistanceM: number; episodes: number; outliers: number; observedFrom: string | null; observedTo: string | null };
  note: string;
}
export const useSessionRoute = (projectId: string, sessionId: string | null, live: boolean) =>
  useQuery({ queryKey: [KEY, "route", sessionId], queryFn: () => api<SessionRoute>(`${B(projectId)}/sessions/${sessionId}/route`), enabled: !!sessionId, refetchInterval: live ? 30_000 : false, placeholderData: keepPreviousData });

/** One recorded pair of a session with its estimated road path (ROAD), no path (UNRESOLVED: drawn straight) or GPS jitter (STATIONARY). */
export interface RoadSegment {
  fromAt: string; toAt: string;
  from: { lat: number; lng: number }; to: { lat: number; lng: number };
  kind: "ROAD" | "UNRESOLVED" | "STATIONARY";
  straightM: number; roadM: number | null; path: [number, number][] | null; reason: string | null;
  /** false = never sent to the road service (older servers: absent). */
  attempted?: boolean;
  /** Why this pair was routed as a two-wheeler (ASSUMED = travel mode was not recorded). Older servers: absent. */
  basis?: "JOURNEY" | "DECLARED_MODE" | "ASSUMED" | "PUBLIC_TRANSPORT_ESTIMATE" | null;
  mode?: "TWO_WHEELER" | "DRIVE" | null;
  confidence?: "HIGH" | "ACCEPTABLE" | "LOW" | "REJECTED" | null; snapStartM?: number | null; snapEndM?: number | null; snapToleranceM?: number | null;
  /** Phase 2 (older servers: absent). CONFIRMED = solid road; PENDING = amber dashed provisional; FAILED / UNAVAILABLE = a gap; STATIONARY = no line. */
  state?: "CONFIRMED" | "PENDING" | "FAILED" | "UNAVAILABLE" | "STATIONARY";
  segmentId?: string;
  /** Progressive Load (confirmed=1): Road-aligned (dense GPS) / Suggested (sparse GPS, LOW) / Uncertain / Not loaded. Older servers: absent. */
  routeClass?: "ROAD_ALIGNED" | "SUGGESTED" | "UNCERTAIN" | "NOT_LOADED" | null;
  support?: "DENSE" | "SPARSE" | null;
  /** Classified from a stored permanent outcome of the same endpoints (no request was sent for it). */
  cached?: boolean;
  /** Served from a saved Estimated Road Route record (no road request). Older servers: absent. */
  saved?: boolean;
}
/** Estimated road route (presentation only, server-side road service; disabled = `enabled:false`). Never used for money. */
export interface SessionRoadRoute {
  sessionId: string; day?: string | null; enabled: boolean; provider: string | null; travelMode: string; modeAssumed: boolean; note: string;
  segments: RoadSegment[]; gaps: { fromAt: string; toAt: string }[]; roadDistanceM: number | null;
  coverage: { pairs: number; road: number; unresolved: number; stationary: number; notBike?: number; roadByBasis?: { JOURNEY: number; DECLARED_MODE: number; ASSUMED: number; PUBLIC_TRANSPORT_ESTIMATE?: number }; confidence?: { HIGH: number; ACCEPTABLE: number; LOW: number }; maxSnapM?: number; roadSharePercent?: number | null; unroutedStraightM?: number; gapMs?: number; requests: number; notRequested: number } | null;
  /** Confirmed bike journeys that overlap this session (older servers: absent). Road is estimated only inside them. */
  bikeJourneys?: number;
  bikeBasis?: "JOURNEY" | "DECLARED_MODE" | "ASSUMED" | "PUBLIC_TRANSPORT_ESTIMATE" | "NONE";
  usage?: { day: string; requests: number; dailyBudget: number } | null;
  issue: string | null;
  /** Phase 2 metadata of the build that produced this answer (older servers: absent). `coveredTo` = last recorded point it used. */
  routeState?: { requestId: string; status: "COMPLETED" | "FAILED"; failureReason: string | null; retryCount: number; coveredTo: string | null; builtAt?: string | null };
  /** Progressive Load answer (confirmed=1). `mock` = the server's MOCK provider (local testing only). */
  confirmed?: boolean; mock?: boolean;
  confirmation?: { buffer: number; ended: boolean; confirmedTo: string | null; provisionalFrom: string | null; points: number; eligiblePairs: number; eligibleAfterRange: number; remaining: number };
  /** Saved Estimated Road Route metadata (older servers: absent). */
  persistence?: RoutePersistence;
  /** GPS gaps with duration + reason ("Reason unavailable" when unknown). Older servers: absent. */
  gapDetails?: GapDetail[];
  /** `/road-route/saved` only: database read, never a road request. */
  savedOnly?: boolean;
  diagnostics?: { lateArrivals: { late: number; total: number; thresholdMs: number } };
}
/** REST recovery of the road-route generation state (metadata only). */
export interface RoadRouteStateAnswer {
  sessionId: string; enabled: boolean; generatedAt: string;
  latest: RouteRequestView | null; lastCompletedAt: string | null; outstanding: RouteRequestView[]; recent: RouteRequestView[];
  /** Stage 4 route-job queue (older servers: absent). Parse with `parseRouteJobs` (lib/route-state.ts). */
  jobsEnabled?: boolean; jobs?: unknown;
}
export const roadSavedKey = (projectId: string, sessionId: string, day: string | null) => [KEY, "road-saved", projectId, sessionId, day ?? "ALL"] as const;
export const roadStateKey = (projectId: string, sessionId?: string) => (sessionId ? [KEY, "road-state", projectId, sessionId] : [KEY, "road-state", projectId]);
/** At most ROAD_MAX_SESSIONS sessions; read on mount and after a socket reconnect (invalidated), never polled. */
export function useRoadRouteStates(projectId: string, sessionIds: string[], enabled: boolean) {
  const ids = sessionIds.slice(0, ROAD_MAX_SESSIONS);
  const qs2 = useQueries({ queries: ids.map((id) => ({ queryKey: roadStateKey(projectId, id), queryFn: () => api<RoadRouteStateAnswer>(`${B(projectId)}/sessions/${id}/road-route/state`), enabled: enabled && !!projectId, staleTime: 60_000, retry: false, refetchOnWindowFocus: false })) });
  const stamp = qs2.map((q) => q.dataUpdatedAt).join(",");
  const idsKey = ids.join(",");
  return useMemo(() => {
    const m = new Map<string, RoadRouteStateAnswer>();
    ids.forEach((id, i) => { const d = qs2[i]?.data; if (d && d.sessionId === id) m.set(id, d); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, stamp]);
}
/**
 * Label for the road view. Never "actual / exact / verified": it is an estimate between recorded samples. An assumed two-wheeler and a
 * public-transport estimate are always named; incomplete routing is "Partially Estimated Road Route".
 */
export const roadLabel = (rs: (SessionRoadRoute | null | undefined)[]) => {
  const sum = (f: (r: SessionRoadRoute) => number) => rs.reduce((n, r) => n + (r ? f(r) : 0), 0);
  const assumed = sum((r) => r.coverage?.roadByBasis?.ASSUMED ?? 0) > 0, pt = sum((r) => r.coverage?.roadByBasis?.PUBLIC_TRANSPORT_ESTIMATE ?? 0) > 0;
  const partial = sum((r) => r.coverage?.unresolved ?? 0) > 0;
  return `${partial ? "Partially Estimated Road Route" : "Estimated Road Route"}${assumed && pt ? " — Two-wheeler Assumed / Public Transport" : assumed ? " — Two-wheeler Assumed" : pt ? " — Public Transport" : ""}`;
};
/** The one contextual disclosure (map legend / tracking details), not repeated on every small card. */
export const ROAD_SEGMENT_DISCLOSURE = "Reconstructed between recorded GPS samples; exact historical road is not verified.";
export const ROAD_DISCLOSURE = "This route is reconstructed between recorded GPS samples and may not represent the exact road travelled.";

/**
 * Estimated road route of the visible scope (Individual Track: one session; Track Overall: the visible sessions) for one day or All Days.
 * Nothing here calls the road service by itself: `load()` (the button) does, for the target sessions not loaded yet; `plan` is the server's
 * dry run (database only). Answers already loaded in this page for the same session + day are reused. Rules: lib/road-scope.ts.
 *
 * `visible` = sessions drawn on the map (their loaded answers are used for drawing); `targets` = sessions of the selection, with a stamp that
 * changes when new points arrive (it refreshes the dry run only).
 */
export function useRoadScope(projectId: string, visible: string[], targets: { id: string; stamp: string }[], day: string | null, active: boolean, cap: number = ROAD_MAX_SESSIONS) {
  const qc = useQueryClient();
  // Always the progressive Load (confirmed=1): only eligible pairs are routed; the provisional tail of a running session is never sent.
  const fetcher = useCallback((id: string, d: string | null, range?: { fromAt: string; toAt: string }) => { const r = range ?? loadRange(d); return api<SessionRoadRoute>(`${B(projectId)}/sessions/${id}/road-route${qs({ day: d, confirmed: "1", fromAt: r.fromAt, toAt: r.toAt })}`); }, [projectId]);
  const answers = useQueries({ queries: visible.map((id) => ({ ...ROAD_READ_OPTIONS, queryKey: roadKey(projectId, id, day), queryFn: () => fetcher(id, day) })) });
  const stamp = answers.map((a) => `${a.dataUpdatedAt}:${a.fetchStatus}:${a.status}`).join(",");
  const ids = visible.join(",");
  // Whole-session (All days) answers, READ ONLY (never fetched here): a day view can be drawn from an All-days load that is already in this page.
  const wholeAnswers = useQueries({ queries: visible.map((id) => ({ ...ROAD_READ_OPTIONS, queryKey: roadKey(projectId, id, null), queryFn: () => fetcher(id, null) })) });
  const wholeStamp = wholeAnswers.map((a) => String(a.dataUpdatedAt)).join(",");
  const data = useMemo(() => {
    const m = new Map<string, SessionRoadRoute>();
    visible.forEach((id, i) => { const r = answers[i]?.data; if (r && r.enabled && answersScope(r, id, day)) m.set(id, r); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, stamp, day]);
  const whole = useMemo(() => {
    const m = new Map<string, SessionRoadRoute>();
    if (day === null) return m;
    visible.forEach((id, i) => { const r = wholeAnswers[i]?.data; if (r && r.enabled && answersScope(r, id, null)) m.set(id, r); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, wholeStamp, day]);
  // `cap` only changes what is COUNTED for the note (Session View reads every selected session); `load` still sends at most ROAD_MAX_SESSIONS.
  const asked = targets.slice(0, cap);
  const missing = asked.filter((t) => !data.has(t.id));
  const plans = useQueries({ queries: asked.map((t) => ({ queryKey: [KEY, "road-plan", projectId, t.id, day ?? "ALL", t.stamp], queryFn: () => api<RoadPlan>(`${B(projectId)}/sessions/${t.id}/road-route/plan${qs({ day })}`), enabled: active, staleTime: Infinity, retry: false, refetchOnWindowFocus: false })) });
  const missingPlans = asked.flatMap((t, i) => (data.has(t.id) || !plans[i]?.data ? [] : [plans[i]!.data!]));
  // Saved Estimated Road Route of the selection (database only, never a road request): read automatically for one person's selection, so a
  // route loaded earlier (this browser or another user) is drawn after refresh / reopen. Keyed by session + day: never another selection's.
  const savedQs = useQueries({ queries: asked.map((t) => ({ queryKey: roadSavedKey(projectId, t.id, day), queryFn: () => api<SessionRoadRoute>(`${B(projectId)}/sessions/${t.id}/road-route/saved${qs({ day })}`), enabled: active && !!projectId, staleTime: 60_000, retry: false, refetchOnWindowFocus: false })) });
  const askedIds = asked.map((t) => t.id).join(",");
  const savedStamp = savedQs.map((q) => `${q.dataUpdatedAt}:${q.status}`).join(",");
  const saved = useMemo(() => {
    const m = new Map<string, SessionRoadRoute>();
    asked.forEach((t, i) => { const r = savedQs[i]?.data; if (r && answersScope(r, t.id, day)) m.set(t.id, r); });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedStamp, day, askedIds]);
  /** Returns the sessions that now really hold an answer for this scope (for fitting the map / the queue outcome). */
  const load = async (again = false) => {
    const ids = (again ? asked : missing).slice(0, ROAD_MAX_SESSIONS).map((t) => t.id);
    const failed = await loadRoads(qc, projectId, ids, day, fetcher, again);
    void qc.invalidateQueries({ queryKey: [KEY, "road-plan"] }); // the daily remainder changed (dry run only, no road request)
    void qc.invalidateQueries({ queryKey: [KEY, "road-saved", projectId] }); // saved status re-read from the database
    const answers = new Map<string, SessionRoadRoute>();
    for (const id of ids) { const r = qc.getQueryData<SessionRoadRoute>(roadKey(projectId, id, day)); if (r && r.enabled && answersScope(r, id, day)) answers.set(id, r); }
    return { ids, failed, loaded: [...answers.keys()], answers };
  };
  /**
   * "Load again (N new pairs)": for each session, only the pairs from `fromAt` on are asked (the server routes eligible pairs whose END is
   * after it) and the answer is merged into the one already in this page. Explicit button only.
   */
  const loadNew = async (fromById: Map<string, string>) => {
    const ids = [...fromById.keys()].slice(0, ROAD_MAX_SESSIONS);
    const rs = await Promise.allSettled(ids.map(async (id) => {
      const fresh = await fetcher(id, day, { fromAt: new Date(new Date(fromById.get(id)!).getTime() - 1).toISOString(), toAt: loadRange(day).toAt });
      if (!answersScope(fresh, id, day)) throw new Error("The server answered for another selection.");
      qc.setQueryData<SessionRoadRoute>(roadKey(projectId, id, day), (old) => mergeRoadAnswers(old && answersScope(old, id, day) ? old : null, fresh));
      return id;
    }));
    void qc.invalidateQueries({ queryKey: [KEY, "road-plan"] });
    return { loaded: rs.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])), failed: rs.filter((r) => r.status === "rejected").length };
  };
  /** Fresh road route for these sessions only (Phase 2: a new outstanding segment arrived). The same running request is shared. */
  const reload = async (ids: string[]) => {
    const failed = await loadRoads(qc, projectId, ids.slice(0, ROAD_MAX_SESSIONS), day, fetcher, true);
    void qc.invalidateQueries({ queryKey: [KEY, "road-plan"] });
    return failed;
  };
  const targetIds = new Set(asked.map((t) => t.id));
  return {
    data, whole, saved, load, loadNew, reload, stamp,
    savedLoading: savedQs.some((q) => q.isFetching), savedFailed: savedQs.some((q) => q.isError),
    loading: answers.some((a, i) => a.isFetching && targetIds.has(visible[i]!)),
    failed: answers.some((a, i) => a.isError && targetIds.has(visible[i]!)),
    /** The server has road estimation switched off. */
    disabled: plans.some((p) => p.data && !p.data.enabled),
    /** The server has road estimation switched ON (known from the dry run of this selection). */
    enabled: plans.some((p) => p.data?.enabled === true),
    loaded: asked.length - missing.length, asked: asked.length, overLimit: targets.length - asked.length,
    plan: { ready: missingPlans.length === missing.length, failed: plans.some((p) => p.isError), ...planTotals(missingPlans) },
    /** Upper bound of loading the whole selection again. */
    againPlan: planTotals(plans.flatMap((p) => (p.data ? [p.data] : []))),
  };
}
/** Message for a server that reports estimated road routes as unavailable (reason sent by the backend; key values never reach the browser). */
export function roadDisabledText(reason?: string | null): string {
  if (reason === "API_KEY_MISSING") return "Google Routes API configuration is incomplete. Please contact the server administrator. Recorded GPS is still available.";
  return "Estimated road routes are currently disabled on this server. Please contact the server administrator. Recorded GPS is still available.";
}
export type RoadScopeState = ReturnType<typeof useRoadScope>;

/** Interaction time in the app (shop screen open), not a confirmed physical visit. exit UNKNOWN = the app never reported leaving. */
export interface ShopVisit {
  siteId: string; siteCode: string; shopName: string; lat: number | null; lng: number | null;
  openedAt: string; exitedAt: string | null; exit: "RECORDED" | "UNKNOWN";
  interactionMs: number; interactionComplete: boolean; segments: number;
  gpsEvidence: { radiusM: number; fixesNearby: number; firstAt: string | null; lastAt: string | null; shopHasLocation: boolean };
}
export const useSessionVisits = (projectId: string, sessionId: string | null) =>
  useQuery({ queryKey: [KEY, "visits", sessionId], queryFn: () => api<{ sessionId: string; source: "INTERACTION_EVENTS" | "SHOP_STARTED_EVENT"; visits: ShopVisit[]; note: string }>(`${B(projectId)}/sessions/${sessionId}/visits`), enabled: !!sessionId });

export interface TrackingAlertRow { id: string; sessionId: string; person: string; type: "TRACKING_INTERRUPTED" | "LONG_RUNNING"; reason: string | null; openedAt: string; resolvedAt: string | null; status: "OPEN" | "RESOLVED"; lastFixAt: string | null; lastSyncAt: string | null }
export const useTrackingAlerts = (projectId: string, sessionId?: string | null) =>
  useQuery({ queryKey: [KEY, "alerts", projectId, sessionId ?? null], queryFn: () => api<TrackingAlertRow[]>(sessionId ? `${B(projectId)}/sessions/${sessionId}/alerts` : `${B(projectId)}/alerts`), refetchInterval: 30_000 });

export interface Stationary { status: "UNKNOWN" | "STALE" | "STATIONARY" | "MOVING_OR_NEW"; durationMs: number; since: string | null; radiusM: number }
export type DistanceToShop = { available: true; metres: number; basedOn: string | null; stale: boolean; straightLine: true } | { available: false; reason: "SHOP_NOT_FOUND" | "SHOP_LOCATION_UNAVAILABLE" | "PERSON_LOCATION_UNAVAILABLE" };
export interface LivePerson {
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  sessionId: string; status: "ACTIVE" | "ENDED"; startedAt: string; endedAt: string | null; durationMs: number;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null; failure?: { reason: string; at: string } | null };
  lastLocation: { lat: number; lng: number; accuracy: number; at: string | null; stale: boolean; live: boolean; label: string } | null;
  locationAvailable: boolean;
  distanceTravelledM: number; acceptedPoints: number; stationary: Stationary; distanceToShop?: DistanceToShop;
}
export type ShopStatus = "SUBMITTED" | "PENDING" | "REWORK" | "NOT_STARTED";
export interface LiveShop { id: string; code: string; name: string; address: string; lat: number; lng: number; assignedTo: string | null; assignedName: string | null; status: ShopStatus; recceStatus?: string | null; reworkUnits?: number; interactionMs: number; submissionId?: string | null; visits?: ShopVisitRow[] }
export interface LiveView { generatedAt: string; staleAfterMinutes: number; persons: LivePerson[]; shops: LiveShop[] }
/** keepPreviousData: a refresh (or choosing a shop) never empties the map; the old answer stays until the new one arrives. */
export const useLiveView = (projectId: string | null, shopId?: string | null) =>
  useQuery({ queryKey: [KEY, "live", projectId, shopId ?? null], queryFn: () => api<LiveView>(`${B(projectId!)}/live${qs({ shopId })}`), enabled: !!projectId, refetchInterval: 30_000, placeholderData: keepPreviousData });

export function useLatestCapture(projectId: string | undefined, sessionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [KEY, "capture", projectId, sessionId], enabled: enabled && !!projectId && !!sessionId,
    queryFn: () => api<{ request: CaptureRequestView | null }>(`${B(projectId!)}/sessions/${sessionId}/capture-requests/latest`).then((d) => d.request),
    // Polled only while a request is open; otherwise it is read once and after an explicit request.
    refetchInterval: (q) => (isOpen(q.state.data) ? 4_000 : false),
  });
}

export function useRequestCapture(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api<CaptureRequestView>(`${B(projectId)}/sessions/${sessionId}/capture-requests`, { method: "POST" }),
    onSettled: (_d, _e, sessionId) => { qc.invalidateQueries({ queryKey: [KEY, "capture", projectId, sessionId] }); qc.invalidateQueries({ queryKey: [KEY] }); },
  });
}

export function useForceEnd(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { sessionId: string; reason: string }) => api(`${B(projectId)}/sessions/${b.sessionId}/force-end`, { method: "POST", body: JSON.stringify({ reason: b.reason, confirm: true }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/* ------------------------------------------------ Track Overall ------------------------------------------------ */

export interface OverallSession {
  id: string; number: number | null;
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  status: "ACTIVE" | "ENDED"; endKind: string | null; startedAt: string; endedAt: string | null;
  durationMs: number; applicableMs: number;
  start: { lat: number; lng: number; accuracy: number } | null; end: { lat: number; lng: number; accuracy: number } | null;
  distanceM: number; acceptedPoints: number; skippedPoints: number; skippedBy: { invalid: number; poorAccuracy: number; duplicate: number; jump: number };
  stationaryMs: number; missingIntervals: { from: string; to: string; ms: number }[];
  /** ON_DEMAND (Operations "Current Location") readings: map and history only, never part of route, distance, travel or stationary figures. */
  manualPoints?: { id: string; at: string; lat: number; lng: number; accuracy: number; quality: string | null; syncStatus: "ON_TIME" | "DELAYED"; requestId: string | null }[];
  /** Additive (config v3): 10-minute stationary checkpoints; never route points, never distance. Older servers: absent. */
  stationaryCheckpoints?: import("../stationary-checkpoints").StationaryCheckpoint[];
  points: { at: string; lat: number; lng: number; accuracy: number; source: string; legM: number; quality: "PREFERRED" | "ACCEPTABLE" | "LOW" | null; sync: "ON_TIME" | "DELAYED" }[];
  lastLocation: { lat: number; lng: number; accuracy: number; at: string | null; stale: boolean; live: boolean } | null;
  tracking: { health: TrackingHealth; lastFixAt: string | null; failure: { reason: string; at: string } | null;
    /** Additive (Phase 3d; older servers: absent). Server facts only. */
    lastSyncAt?: string | null; lastHeartbeatAt?: string | null; captureMode?: "INTERVAL" | "MOTION" | null; motionState?: string | null;
    /** Additive (Phase 3e): mode of the tracking grant that fed this session (stored at grant issue; null = legacy grant / app path). */
    grantCaptureMode?: "INTERVAL" | "MOTION" | null;
    /** Additive (GPS recovery; older servers: absent): last usable GPS reading the phone reported (time only), and a GPS monitoring
     *  stall = the tracking service still reports but GPS gave no usable reading inside the alert window. */
    lastGpsAt?: string | null; monitoringStalled?: boolean } & TrackingStateInfo;
  /** Additive (config v4; older servers: absent): each stop with its raw-reading counts and sync state. */
  stationaryEpisodes?: import("../stationary-episodes").StationaryEpisode[];
  /** Additive (Phase 6; older servers: absent): config version stamped at Start (1 = 50 m rules, 2/3/4 = 25 m). */
  trackingConfigVersion?: number; stationaryRadiusM?: number;
  /** Additive (Phase 3d): route-job counts of this session; null = route jobs off; absent = older server. */
  routeJobs?: { pending: number; processing: number; ready: number; retryPending: number; failed: number; finalized: number } | null;
  alerts: { type: string; reason: string; openedAt: string; resolvedAt: string | null; status: "OPEN" | "RESOLVED" }[];
  analysis?: TrackAnalysis;
  /** Additive (Session Capture Period View; older servers: absent). `points` above may be thinned; `totalPoints` is the full accepted count. */
  periods?: CapturePeriod[]; periodBasis?: CapturePeriodBasis; totalPoints?: number;
  /** Readings of ANOTHER phone of the same login kept as raw history only (never route, distance, stationary or live location). Older servers: absent. */
  otherDevicePoints?: number;
  /** true = the phone that owns this session could not be established (older session, several phones): nothing was excluded; review needed. */
  ownershipReview?: boolean;
}
export interface OverallRoute {
  project: { id: string; code: string; name: string };
  filters: { personId: string | null; type: string | null; status: string | null; from: string | null; to: string | null };
  generatedAt: string;
  /** Additive (Phase 3d): which route features the server runs. Older servers: absent. */
  routing?: { roadRouteEnabled: boolean; routeJobsEnabled: boolean; roadProvider?: "GOOGLE_ROUTES" | "MOCK" | null; roadDisabledReason?: "PROVIDER_OFF" | "API_KEY_MISSING" | null; confirmBuffer?: number };
  totals: { sessions: number; persons: number; combinedApplicableMs: number; combinedFullMs: number; distanceM: number; stationaryMs: number };
  truncated: boolean; maxSessions: number;
  sessions: OverallSession[];
  note: string;
}
/** Prefix of every overall-route query of a project (used by the tracking socket to reload after a reconnect). */
export const overallRouteKey = (projectId: string) => [KEY, "overall", projectId] as const;
/** Every session matching the filters (all pages), one route each. Keeps the previous answer while refreshing (no map flicker). */
/** `poll`: undefined = refresh once a minute while a session is active, a number = that many ms, false = never. `enabled:false` sends nothing. `keep:false` never shows another query's data meanwhile (Live Track). */
export const useOverallRoute = (projectId: string, f: SessionFilters, opts: { poll?: number | false; enabled?: boolean; keep?: boolean } = {}) => {
  const rest = { ...f };
  delete rest.page;
  delete rest.limit;
  return useQuery({
    queryKey: [KEY, "overall", projectId, rest],
    queryFn: () => api<OverallRoute>(`${B(projectId)}/overall-route${qs(rest)}`),
    enabled: opts.enabled ?? true,
    ...(opts.keep === false ? {} : { placeholderData: keepPreviousData }),
    refetchInterval: (q) => (opts.poll !== undefined ? opts.poll : (q.state.data as OverallRoute | undefined)?.sessions.some((s) => s.status === "ACTIVE") ? 60_000 : false),
  });
};

/* ---------------- Assignment Follow-up + automatic End history (cross project; Recce Operations / Coordinator) ---------------- */

export type FollowUpRow = StartMonitorRow & { project: { id: string; code: string; name: string }; assignedShops: number; assignedAt: string | null; lastAssignedAt: string | null };
export interface FollowUpFilters { date?: string; projectId?: string; personId?: string; type?: SessionType | ""; started?: "true" | "false" | ""; status?: MonitorStatus | ""; page?: number; limit?: number }
export interface FollowUp {
  date: string; timezone: string; schedule: StartMonitor["schedule"]; summary: StartMonitor["summary"];
  projects: { id: string; code: string; name: string }[];
  people: { id: string; name: string; type: SessionType; vendorName: string | null }[];
  rows: FollowUpRow[];
  meta: { page: number; limit: number; total: number };
}
export const useAssignmentFollowUp = (f: FollowUpFilters) =>
  useQuery({ queryKey: [KEY, "follow-up", f], queryFn: () => api<FollowUp>(`/recce-review/tracking/assignment-follow-up${qs(f)}`), refetchInterval: 60_000, placeholderData: keepPreviousData });

export interface AutoEndRow {
  sessionId: string; businessDate: string | null;
  project: { id: string; code: string; name: string; status: string | null };
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  startedAt: string; effectiveEndAt: string; processedAt: string | null; late: boolean; reason: string;
}
export interface AutoEndHistory { from: string; to: string; timezone: string; autoEndTime: string; autoEndEnabled: boolean; rows: AutoEndRow[]; meta: { page: number; limit: number; total: number } }
export interface AutoEndFilters { from?: string; to?: string; projectId?: string; personId?: string; page?: number; limit?: number }
export const useAutoEndHistory = (f: AutoEndFilters, enabled = true) =>
  useQuery({ queryKey: [KEY, "auto-end-history", f], queryFn: () => api<AutoEndHistory>(`/recce-review/tracking/auto-end-history${qs(f)}`), enabled, placeholderData: keepPreviousData });

/* ---------------------------------- Project travel distance + session KPIs (read only, no coordinates) ---------------------------------- */
export interface AnalyticsSession {
  id: string; ref: string; status: "ACTIVE" | "ENDED"; endKind: string | null; endGroup: "MANUAL" | "AUTO" | "FORCE" | "COMPLETE" | null;
  startedAt: string; endedAt: string | null; durationMs: number;
  /** Recorded GPS distance (straight legs between accepted points, gaps over 30 min not counted). null = unavailable, never 0. */
  recordedM: number | null; roadEstimatedM: number | null;
  points: number; excluded: number; legs: number; sparseLegs: number; gaps: number; lowAccuracyLegs: number; highAccuracyLegs: number;
  confidence: "DENSE" | "MIXED" | "SPARSE" | "NONE"; availability: "MEASURED" | "PARTIAL" | "SINGLE_POINT" | "NO_GPS";
  health: TrackingHealth; lastFixAt: string | null;
}
interface AnalyticsTotals { recordedM: number | null; sessions: number; active: number; ended: number; withoutDistance: number; sparseLegs: number; gaps: number; lowAccuracyLegs: number }
export interface AnalyticsPerson extends AnalyticsTotals { id: string; name: string; type: "IN_HOUSE" | "VENDOR"; login: string | null; vendorId: string | null; vendorName: string | null; sessionsList: AnalyticsSession[] }
export interface AnalyticsVendor extends AnalyticsTotals { vendorId: string | null; name: string; logins: AnalyticsPerson[] }
export interface SessionAnalytics {
  project: { id: string; code: string; name: string }; generatedAt: string; truncated: boolean; maxSessions: number;
  rules: { gapMinutes: number; sparseSeconds: number; sparseMetres: number; maxAccuracyM: number; lowAccuracyM: number; highAccuracyM: number; roadEstimate: string };
  summary: { recordedM: number | null; inHouseM: number | null; vendorM: number | null; sessionsWithoutDistance: number; sparseLegs: number; gaps: number; lowAccuracyLegs: number; partialSessions: number;
    activePersons: number; activeInHouse: number; activeVendor: number; activeSessions: number;
    ended: number; endedManual: number; endedComplete: number; endedAuto: number; endedForce: number; endedInHouse: number; endedVendor: number;
    total: number; totalInHouse: number; totalVendor: number };
  inHouse: AnalyticsPerson[]; vendors: AnalyticsVendor[];
}
/** Same filters as the session list (paging ignored). Refreshed with the list (30 s); never calls the road service. */
export const useSessionAnalytics = (projectId: string | null, f: SessionFilters) => {
  const { page: _p, limit: _l, ...rest } = f;
  void _p; void _l;
  return useQuery({ queryKey: [KEY, "analytics", projectId, rest], queryFn: () => api<SessionAnalytics>(`${B(projectId!)}/sessions/analytics${qs(rest)}`), enabled: !!projectId, placeholderData: keepPreviousData, refetchInterval: 30_000 });
};

/* ------------------------------------------------ Route verification (Phase 7 / 8) ------------------------------------------------ */

export type VerifyApiStatus = "DISABLED" | "MOCK" | "READY" | "CONFIGURATION_REQUIRED";
export type GapReason = "STATIONARY" | "GPS_UNAVAILABLE" | "NO_EVIDENCE" | "BEFORE_FIRST_READING" | "AFTER_LAST_READING";
export type GapStatus = "UNREVIEWED" | "VERIFIED_TRAVEL" | "NOT_TRAVEL" | "UNRESOLVED";
type LatLng = { lat: number; lng: number };
export interface RouteGap {
  id: string; from: string; to: string; durationMs: number; reason: GapReason; straightM: number | null; heartbeats: number; status: GapStatus;
  review: { distanceM: number | null; note: string; by: string; role: string | null; at: string } | null;
  fromPoint: (LatLng & { at: string }) | null; toPoint: (LatLng & { at: string }) | null;
}
export type RoadConfidence = "HIGH" | "MEDIUM" | "LOW";
/** One graded piece of a road match. A LOW piece carries the raw readings (never snapped geometry): the road there is uncertain. */
export interface RoadRunView { confidence: RoadConfidence; reasons: string[]; distanceM: number; readings: number; from: string | null; to: string | null; path: [number, number][] }
export interface RoadMatchView {
  /** Additive (newer servers). `graded` false = an older result without grades. */
  graded?: boolean; unmatchedPoints?: number; coverage?: number | null; lowConfidenceM?: number | null; lowConfidenceSegments?: number; outdated?: boolean;
  id: string; status: string; provider: string; processingVersion: number; inputPoints: number; matchedPoints: number; requests: number; skipped: Record<string, number> | null;
  distanceM: number | null; gapCount: number; error: string | null; startedAt: string; finishedAt: string | null; expiresAt: string | null;
  segments: { fromEventId: string; toEventId: string; inputPoints: number; matchedInputs: number; status: string; error: string | null; distanceM: number | null; path: [number, number][]; interpolated: number;
    runs?: RoadRunView[]; fromPoint?: (LatLng & { at: string }) | null; toPoint?: (LatLng & { at: string }) | null; offsetMedianM?: number | null; offsetMaxM?: number | null }[];
}
export interface EstimateView {
  id: string; status: string; provider: string; travelMode: string; error: string | null; startedAt: string; finishedAt: string | null; expiresAt: string | null;
  points: { kind: "SESSION_START" | "SESSION_END" | "SHOP"; siteId: string | null; label: string; lat: number; lng: number }[];
  path: [number, number][]; pathLengthM: number | null;
  google: { distanceM: number | null; durationS: number | null; note: string } | null;
}
export interface VerifyApiConfig { mode: string; status: VerifyApiStatus; dailyRequests: number; setup: string | null }
export interface RouteVerification {
  sessionId: string; startedAt: string; endedAt: string | null;
  config: { roads: VerifyApiConfig; estimate: VerifyApiConfig; attribution: string; cacheDays: number };
  usage: { roads: { day: string; requests: number; dailyLimit: number }; estimate: { day: string; requests: number; dailyLimit: number } };
  start: LatLng | null; end: LatLng | null;
  raw: { points: (LatLng & { at: string; accuracy: number; eventId: string })[]; total: number; thinned: boolean; skippedBy: Record<string, number> };
  gaps: RouteGap[];
  stationary: { from: string; to: string; durationMs: number; observations: number; usableObservations: number; anchor: LatLng | null; accuracyP50M: number | null; maxSpreadM: number | null; endReason: string }[];
  distances: { rawGpsM: number; unverifiedGapM: number; opsApprovedM: number; approvedGapM: number; stationaryMs: number; excludedStayUpdates: number; roadMatchedM: number | null; roadMatchedAt: string | null; estimatedM: number | null; estimatedAt: string | null };
  counts: { gaps: number; unresolved: number };
  sync: { missingSequence: number; streams: { received: number; highestReported: number | null; missing: number; missingRanges: [number, number][]; pendingReported: number | null; reportedAt: string | null; lastSeenAt: string | null }[] };
  distanceVersion: number;
  roadMatch: RoadMatchView | null; estimate: EstimateView | null;
  /** Additive (newer servers): newest matching attempt, which may have failed after the shown result. */
  lastAttempt?: { status: string; error: string | null; at: string } | null;
  /** Additive: automatic Google Roads match after End (null = never queued: older session or feature off). */
  autoMatch?: AutoRoadMatch | null;
  stationaryCheckpoints?: import("../stationary-checkpoints").StationaryCheckpoint[]; stationaryRadiusM?: number;
  notes: { raw: string; roads: string; estimate: string; gaps: string; cache: string };
}

export const verifyKey = (projectId: string, sessionId: string) => [KEY, "verification", projectId, sessionId];
/** Read only; never calls Google (the server reads its own cached results). */
export const useRouteVerification = (projectId: string, sessionId: string | null) =>
  useQuery({ queryKey: verifyKey(projectId, sessionId ?? ""), enabled: !!sessionId, queryFn: () => api<RouteVerification>(`${B(projectId)}/sessions/${sessionId}/verification`), refetchInterval: (q) => matchPollInterval(q.state.data) });

/** Raw 10-second readings of one stop, one page at a time (Operations / Coordinator). Mounted only while the row is open. */
export const useRawObservations = (projectId: string, sessionId: string, episodeId: string, page: number, limit: number) =>
  useQuery({ queryKey: [KEY, "raw-observations", projectId, sessionId, episodeId, page, limit], queryFn: () => api<import("../stationary-episodes").RawObservationPage>(`${B(projectId)}/sessions/${sessionId}/stationary-episodes/${encodeURIComponent(episodeId)}/observations?page=${page}&limit=${limit}`), placeholderData: keepPreviousData });

/** Explicit Operations action: one Roads snapToRoads request set (server idempotent: a repeat returns the cached result). */
export function useRequestRoadMatch(projectId: string, sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ status: string; cached?: boolean; setup?: string | null; match: RoadMatchView | null }>(`${B(projectId)}/sessions/${sessionId}/road-match`, { method: "POST", body: "{}" }),
    onSettled: () => qc.invalidateQueries({ queryKey: verifyKey(projectId, sessionId) }),
  });
}
/** Explicit Operations action: one Routes computeRoutes request (DRIVE) through start, shops and end. */
export function useRequestEstimate(projectId: string, sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (siteIds?: string[]) => api<{ status: string; cached?: boolean; setup?: string | null; estimate: EstimateView | null }>(`${B(projectId)}/sessions/${sessionId}/estimated-route`, { method: "POST", body: JSON.stringify(siteIds?.length ? { siteIds } : {}) }),
    onSettled: () => qc.invalidateQueries({ queryKey: verifyKey(projectId, sessionId) }),
  });
}
export function useReviewGap(projectId: string, sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { gapId: string; status: Exclude<GapStatus, "UNREVIEWED">; distanceM?: number; note: string }) =>
      api(`${B(projectId)}/sessions/${sessionId}/gaps/${encodeURIComponent(b.gapId)}/review`, { method: "POST", body: JSON.stringify({ status: b.status, note: b.note, ...(b.status === "VERIFIED_TRAVEL" ? { distanceM: b.distanceM } : {}) }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: verifyKey(projectId, sessionId) }),
  });
}

export type AutoRoadMatch = { state: "QUEUED" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "NO_MOVEMENT" | "FAILED" | "RETRY_PENDING" | "BUDGET_DEFERRED" | "DISABLED"; trigger: string | null; queuedAt: string | null; lastRunAt: string | null; attempts: number; lastStatus: string | null; lastError: string | null; requests: number; expired?: boolean };
