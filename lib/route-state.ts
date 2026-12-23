/**
 * Road-route generation state of the sessions on screen (Phase 2). Pure rules, no React, no API client (unit-tested in tests/unit).
 *
 * Sources: the backend `tracking:route-state` socket event (ids, times, counts, a failure code: never coordinates or road geometry) and the
 * REST read `GET .../sessions/:id/road-route/state` used after a (re)connect. Rules:
 *  - an event is kept only for a session on screen and only for the project it names;
 *  - `requestId + status` is one event: a repeat is a DUPLICATE (no change);
 *  - one request never moves backwards (COMPLETED / FAILED never return to PENDING);
 *  - a REST answer never overwrites a newer state of the same request, and never removes a request it does not know yet.
 */
export const ROUTE_EVENT = "tracking:route-state";
/** Phase 3d: minimal route-JOB event ({ v, projectId, sessionId, requestId, jobStatus, seq, at }); counts are re-read through REST. */
export const ROUTE_JOB_EVENT = "tracking:route-job";
export type RouteStatus = "PENDING" | "COMPLETED" | "FAILED";
export type RouteTrigger = "VIEW" | "BATCH" | "SESSION_END";

export interface RouteRequestView {
  requestId: string; projectId: string; sessionId: string; trigger: RouteTrigger; scope: string; status: RouteStatus;
  fromAt: string | null; toAt: string | null; inputPoints: number; retryCount: number; failureReason: string | null; resolvedBy: string | null; at: string;
  /** A batch of late (offline) readings inside an already batched range (older servers: absent = false). */
  late?: boolean;
}
export interface SessionRouteState { requests: Record<string, RouteRequestView> }
export interface RouteStates { projectId: string; seen: string[]; sessions: Record<string, SessionRouteState> }
export const emptyRouteStates = (projectId: string): RouteStates => ({ projectId, seen: [], sessions: {} });

const STATUSES: RouteStatus[] = ["PENDING", "COMPLETED", "FAILED"];
const TRIGGERS: RouteTrigger[] = ["VIEW", "BATCH", "SESSION_END"];
const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const ms = (v: string | null) => (v ? Date.parse(v) : -Infinity);

export function parseRouteEvent(raw: unknown): RouteRequestView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const str = (k: string) => (typeof r[k] === "string" && (r[k] as string).length ? (r[k] as string) : null);
  const requestId = str("requestId"), projectId = str("projectId"), sessionId = str("sessionId"), at = iso(r.at);
  if (!requestId || !projectId || !sessionId || !at) return null;
  if (!STATUSES.includes(r.status as RouteStatus) || !TRIGGERS.includes(r.trigger as RouteTrigger)) return null;
  const num = (k: string) => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : 0);
  return { requestId, projectId, sessionId, trigger: r.trigger as RouteTrigger, scope: str("scope") ?? "ALL", status: r.status as RouteStatus,
    fromAt: iso(r.fromAt), toAt: iso(r.toAt), inputPoints: num("inputPoints"), retryCount: num("retryCount"), failureReason: str("failureReason"), resolvedBy: str("resolvedBy"), at, late: r.late === true };
}

/** Would `next` replace `cur` for the same request? Final states win over PENDING; between equals the later time wins. */
const newer = (cur: RouteRequestView | undefined, next: RouteRequestView) => {
  if (!cur) return true;
  if (cur.status !== "PENDING" && next.status === "PENDING") return false; // never backwards
  if (cur.status === "PENDING" && next.status !== "PENDING") return true;
  return ms(next.at) > ms(cur.at);
};
const MAX_SEEN = 500;
const MAX_PER_SESSION = 20;
function put(state: RouteStates, v: RouteRequestView): RouteStates {
  const cur = state.sessions[v.sessionId]?.requests ?? {};
  if (!newer(cur[v.requestId], v)) return state;
  const requests = { ...cur, [v.requestId]: v };
  const keep = Object.values(requests).sort((a, b) => ms(b.at) - ms(a.at)).slice(0, MAX_PER_SESSION);
  return { ...state, sessions: { ...state.sessions, [v.sessionId]: { requests: Object.fromEntries(keep.map((x) => [x.requestId, x])) } } };
}

export type RouteOutcome = "ACCEPTED" | "INVALID" | "OTHER_PROJECT" | "NOT_ON_SCREEN" | "DUPLICATE" | "OLDER";
export function applyRouteEvent(state: RouteStates, raw: unknown, onScreen: ReadonlySet<string>): { state: RouteStates; outcome: RouteOutcome; event: RouteRequestView | null } {
  const e = parseRouteEvent(raw);
  if (!e) return { state, outcome: "INVALID", event: null };
  if (e.projectId !== state.projectId) return { state, outcome: "OTHER_PROJECT", event: e };
  if (!onScreen.has(e.sessionId)) return { state, outcome: "NOT_ON_SCREEN", event: e };
  const key = `${e.requestId}|${e.status}`;
  if (state.seen.includes(key)) return { state, outcome: "DUPLICATE", event: e };
  const next = put(state, e);
  const seen = [...state.seen, key].slice(-MAX_SEEN);
  if (next === state) return { state: { ...state, seen }, outcome: "OLDER", event: e };
  return { state: { ...next, seen }, outcome: "ACCEPTED", event: e };
}

/** REST recovery: every record the server returned is merged with the same "never older" rule (socket state that is newer survives). */
export function mergeRestRoute(state: RouteStates, sessionId: string, rest: { recent?: RouteRequestView[] } | null | undefined): RouteStates {
  let s = state;
  for (const r of rest?.recent ?? []) if (r.sessionId === sessionId && r.projectId === state.projectId) s = put(s, r);
  return s;
}

export interface RouteSummary {
  /** NONE = no road-route generation recorded for this session. */
  status: RouteStatus | "NONE";
  /** The newest authorised retrieval (VIEW). */
  latest: RouteRequestView | null;
  lastCompletedAt: string | null;
  /** Outstanding segments (BATCH / SESSION_END) still waiting for a road route. */
  outstanding: RouteRequestView[];
}
export function routeSummary(state: RouteStates, sessionId: string): RouteSummary {
  const list = Object.values(state.sessions[sessionId]?.requests ?? {}).sort((a, b) => ms(b.at) - ms(a.at));
  const views = list.filter((r) => r.trigger === "VIEW");
  const outstanding = list.filter((r) => r.trigger !== "VIEW" && r.status === "PENDING");
  const latest = views[0] ?? null;
  const done = views.find((r) => r.status === "COMPLETED") ?? null;
  const status: RouteSummary["status"] = latest?.status === "PENDING" || outstanding.length ? "PENDING" : latest ? latest.status : "NONE";
  return { status, latest, lastCompletedAt: done?.at ?? null, outstanding };
}

/**
 * Should the screen fetch a fresh road route for this session now? Only for a NEW outstanding segment (BATCH / SESSION_END becoming
 * PENDING) that the shown answer does not already cover. A VIEW event is the result of a fetch (never triggers another one), so a
 * page cannot loop; the caller still limits how often it asks.
 */
export function needsRefresh(e: RouteRequestView | null, outcome: RouteOutcome, coveredTo: string | null, builtAt: string | null = null) {
  if (!e || outcome !== "ACCEPTED" || e.trigger === "VIEW" || e.status !== "PENDING") return false;
  // A LATE batch lies inside the shown range: it matters only when it was opened after the shown answer was built.
  if (e.late) return !builtAt || ms(e.at) > ms(builtAt);
  return !coveredTo || ms(e.toAt) > ms(coveredTo);
}

/**
 * Stage 4 (Option 1): route-job queue metadata of one session, from `GET .../road-route/state` (`jobsEnabled` + `jobs`). Counts and times
 * only: a READY / FINALIZED job means its trusted GPS batch is prepared, NEVER that road geometry is stored (geometry is fetched fresh only
 * when an authorised map view asks for it). Older servers send no `jobs` -> null (nothing shown).
 */
export type JobFinalization = "SESSION_ACTIVE" | "FINALIZING" | "FINALIZED";
export interface RouteJobs {
  pending: number; processing: number; ready: number; retryPending: number; failed: number; finalized: number;
  lastProcessedAt: string | null; lastRequestAt: string | null; finalization: JobFinalization;
}
const FINALIZATIONS: JobFinalization[] = ["SESSION_ACTIVE", "FINALIZING", "FINALIZED"];
export function parseRouteJobs(answer: unknown): RouteJobs | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as Record<string, unknown>;
  if (a.jobsEnabled !== true || !a.jobs || typeof a.jobs !== "object") return null;
  const j = a.jobs as Record<string, unknown>;
  const n = (k: string) => (typeof j[k] === "number" && Number.isFinite(j[k]) && (j[k] as number) >= 0 ? Math.floor(j[k] as number) : 0);
  const finalization = FINALIZATIONS.includes(j.finalization as JobFinalization) ? (j.finalization as JobFinalization) : "SESSION_ACTIVE";
  return { pending: n("pending"), processing: n("processing"), ready: n("ready"), retryPending: n("retryPending"), failed: n("failed"), finalized: n("finalized"),
    lastProcessedAt: iso(j.lastProcessedAt), lastRequestAt: iso(j.lastRequestAt), finalization };
}
/** Batches still waiting for the worker (PENDING + PROCESSING + RETRY_PENDING). */
export const jobsWaiting = (j: RouteJobs) => j.pending + j.processing + j.retryPending;

/* ------------------------------------------------ route-job events (Phase 3d) ------------------------------------------------ */

export const JOB_STATUSES = ["PENDING", "PROCESSING", "READY", "RETRY_PENDING", "FAILED", "FINALIZED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export interface RouteJobEvent { projectId: string; sessionId: string; requestId: string; jobStatus: JobStatus; seq: number; at: string }
export function parseRouteJobEvent(raw: unknown): RouteJobEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const str = (k: string) => (typeof r[k] === "string" && (r[k] as string).length ? (r[k] as string) : null);
  const projectId = str("projectId"), sessionId = str("sessionId"), requestId = str("requestId"), at = iso(r.at);
  const seq = typeof r.seq === "number" && Number.isInteger(r.seq) && r.seq >= 0 ? r.seq : null;
  if (!projectId || !sessionId || !requestId || !at || seq === null || !JOB_STATUSES.includes(r.jobStatus as JobStatus)) return null;
  return { projectId, sessionId, requestId, jobStatus: r.jobStatus as JobStatus, seq, at };
}
/** Highest seq seen per job (requestId) of one project. Bounded: the oldest entries are forgotten first. */
export interface JobSeqState { projectId: string; seqs: Record<string, number> }
export const emptyJobSeqs = (projectId: string): JobSeqState => ({ projectId, seqs: {} });
const MAX_JOBS = 500;
export type JobOutcome = "ACCEPTED" | "INVALID" | "OTHER_PROJECT" | "NOT_ON_SCREEN" | "STALE";
/**
 * A job event is ACCEPTED only when it names this project, a session on screen, and a seq newer than every seq already seen for that job
 * (a repeat = STALE, an older one arriving late = STALE). An accepted event only tells the caller WHICH session to re-read through REST.
 */
export function applyRouteJobEvent(state: JobSeqState, raw: unknown, onScreen: ReadonlySet<string>): { state: JobSeqState; outcome: JobOutcome; event: RouteJobEvent | null } {
  const e = parseRouteJobEvent(raw);
  if (!e) return { state, outcome: "INVALID", event: null };
  if (e.projectId !== state.projectId) return { state, outcome: "OTHER_PROJECT", event: e };
  if (!onScreen.has(e.sessionId)) return { state, outcome: "NOT_ON_SCREEN", event: e };
  const cur = state.seqs[e.requestId];
  if (cur !== undefined && e.seq <= cur) return { state, outcome: "STALE", event: e };
  const entries = Object.entries({ ...state.seqs, [e.requestId]: e.seq });
  if (entries.length > MAX_JOBS) entries.splice(0, entries.length - MAX_JOBS);
  return { state: { ...state, seqs: Object.fromEntries(entries) }, outcome: "ACCEPTED", event: e };
}
/** What each job state means on screen. READY / FINALIZED never claim a stored or generated road route. */
export const JOB_STATUS_TEXT: Record<JobStatus, string> = {
  PENDING: "Pending — waiting for the worker",
  PROCESSING: "Processing — preparing the GPS batch",
  READY: "Ready — GPS batch prepared, geometry not stored",
  RETRY_PENDING: "Retry pending — will be tried again",
  FAILED: "Failed — batch could not be prepared",
  FINALIZED: "Finalized — processing closed, not proof of a generated road route",
};
