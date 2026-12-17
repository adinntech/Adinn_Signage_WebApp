import type { QueryClient } from "@tanstack/react-query";

/**
 * Loading rules of the Estimated Road Route (paid road service behind the backend). No React and no API client here, so the rules are
 * unit-tested with a fake fetcher (tests/unit).
 *
 * - One answer = one SCOPE: project + session + day ("ALL" = the whole session). The scope is in the query key, so an answer that arrives
 *   late is stored under its own scope and can never appear on another selection.
 * - Only `loadRoads` (the "Load estimated road route" button) asks the server. The screens read the answers with `enabled: false`:
 *   mounting, polling, day / filter / view changes, zoom, popup and playback never send a request.
 * - An answer lives in this open page only (the query cache); nothing is stored elsewhere and nothing is retried automatically.
 */
export const ROAD_ROOT = ["recce-sessions", "road-route"] as const;
/** Most sessions one load of Track Overall may ask for (cost protection; unchanged limit). */
export const ROAD_MAX_SESSIONS = 12;

export const roadKey = (projectId: string, sessionId: string, day: string | null) => [...ROAD_ROOT, projectId, sessionId, day ?? "ALL"] as const;
/** For reading an answer: never fetches by itself, never goes stale by itself. */
export const ROAD_READ_OPTIONS = { enabled: false, staleTime: Infinity, gcTime: 30 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false } as const;

export interface RoadAnswer { sessionId: string; day?: string | null; enabled: boolean; segments: { toAt: string }[]; gaps: { toAt: string }[] }

/** The answer really belongs to the asked scope (an older server ignores `day` and would answer the whole session: refused). */
export const answersScope = (r: Pick<RoadAnswer, "sessionId" | "day"> | null | undefined, sessionId: string, day: string | null) => !!r && r.sessionId === sessionId && (r.day ?? null) === day;

/**
 * Explicit load. A scope already loaded in this page is reused (no request) unless `again`; the same scope already being loaded is shared.
 * One failed session does not stop the others. Returns how many sessions failed.
 */
export async function loadRoads<T extends RoadAnswer>(qc: QueryClient, projectId: string, sessionIds: string[], day: string | null, fetcher: (sessionId: string, day: string | null) => Promise<T>, again = false) {
  const rs = await Promise.allSettled(sessionIds.slice(0, ROAD_MAX_SESSIONS).map((id) => qc.fetchQuery({
    queryKey: roadKey(projectId, id, day),
    queryFn: async () => { const r = await fetcher(id, day); if (!answersScope(r, id, day)) throw new Error("The server answered for another selection."); return r; },
    staleTime: again ? 0 : Infinity, gcTime: ROAD_READ_OPTIONS.gcTime, retry: false,
  })));
  return rs.filter((r) => r.status === "rejected").length;
}

export interface RoadPlan { sessionId: string; day: string | null; enabled: boolean; eligible: number; notBike: number; stationary: number; gaps: number; windows: number; buildCap: number; capped: number; remainingToday: number; upperBound: number }
/** Dry-run total of a selection: provider requests (not web requests) one load can send at most, after the per-session and daily limits. */
export function planTotals(plans: RoadPlan[]) {
  const sum = (f: (p: RoadPlan) => number) => plans.reduce((n, p) => n + f(p), 0);
  const remainingToday = plans.length ? Math.min(...plans.map((p) => p.remainingToday)) : 0;
  return { eligible: sum((p) => p.eligible), gaps: sum((p) => p.gaps), windows: sum((p) => p.windows), buildCap: plans[0]?.buildCap ?? 0, remainingToday, upperBound: Math.min(sum((p) => p.capped), remainingToday) };
}

/** New recorded points came after this answer was loaded (active session): the last drawn point in the scope is later than the answer covers. */
export function roadOutdated(scopePoints: { at: string }[], firstOfSession: string | undefined, r: Pick<RoadAnswer, "segments" | "gaps">) {
  const last = scopePoints[scopePoints.length - 1];
  if (!last || last.at === firstOfSession) return false; // the session's first point ends no pair
  const t = (iso: string) => new Date(iso).getTime();
  return t(last.at) > Math.max(-Infinity, ...r.segments.map((s) => t(s.toAt)), ...r.gaps.map((g) => t(g.toAt)));
}
