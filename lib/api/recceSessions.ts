import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob, saveBlob } from "@/lib/api";
import { qs } from "./common";

/**
 * Recce Sessions + live GPS tracking of ONE project (Recce Operations / Coordinator / Client Servicing read, Operations / Coordinator
 * force-end). The server decides every status, duration and distance; the web only shows them (the running timer is local).
 */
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
  end: { at: string; gps: SessionGps | null; locationUnavailable: { reason: string; attemptedAt: string | null } | null } | null;
  endKind: "END" | "COMPLETE_END" | "FORCE_END" | null;
  forced: { reason: string } | null;
  durationMs: number;
  applicableMs: number;
  distanceM: number | null;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null; failure: { reason: string; at: string } | null; fixCount: number };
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

export interface RoutePoint { at: string; receivedAt: string; lat: number; lng: number; accuracy: number; source: "START" | "PERIODIC" | "END"; legM: number; sync: "ON_TIME" | "DELAYED"; verification: string }
export interface SessionRoute {
  sessionId: string; status: "ACTIVE" | "ENDED"; startedAt: string; endedAt: string | null;
  points: RoutePoint[]; totalPoints: number; skippedPoints: number; skippedBy?: { invalid: number; poorAccuracy: number; duplicate: number; jump: number }; rules?: { maxAccuracyM: number; maxSpeedKmh: number }; distanceM: number; distanceNote: string;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null; lastFix: { lat: number; lng: number; accuracy: number } | null; failure: { reason: string; at: string } | null; nextCaptureAt: string | null; stale: boolean };
}
export const useSessionRoute = (projectId: string, sessionId: string | null, live: boolean) =>
  useQuery({ queryKey: [KEY, "route", sessionId], queryFn: () => api<SessionRoute>(`${B(projectId)}/sessions/${sessionId}/route`), enabled: !!sessionId, refetchInterval: live ? 30_000 : false });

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

export interface LivePerson {
  person: { id: string; name: string; type: SessionType; vendorName: string | null };
  sessionId: string; status: "ACTIVE" | "ENDED"; startedAt: string; endedAt: string | null; durationMs: number;
  tracking: { health: TrackingHealth; lastFixAt: string | null; lastSyncAt: string | null };
  lastLocation: { lat: number; lng: number; accuracy: number; at: string | null; stale: boolean } | null;
  locationAvailable: boolean;
}
export interface LiveView { generatedAt: string; staleAfterMinutes: number; persons: LivePerson[]; shops: { id: string; code: string; name: string; lat: number; lng: number; assignedTo: string | null }[] }
export const useLiveView = (projectId: string | null) =>
  useQuery({ queryKey: [KEY, "live", projectId], queryFn: () => api<LiveView>(`${B(projectId!)}/live`), enabled: !!projectId, refetchInterval: 30_000 });

export function useForceEnd(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { sessionId: string; reason: string }) => api(`${B(projectId)}/sessions/${b.sessionId}/force-end`, { method: "POST", body: JSON.stringify({ reason: b.reason, confirm: true }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}
