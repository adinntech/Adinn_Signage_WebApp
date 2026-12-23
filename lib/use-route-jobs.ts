"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { roadStateKey } from "@/lib/api/recceSessions";
import { applyRouteJobEvent, emptyJobSeqs, type JobSeqState } from "@/lib/route-state";
import { watchProject } from "@/lib/tracking-socket";
import "@/lib/use-tracking-socket"; // registers the socket factory (setTrackingDeps) once

/** Re-reads of one session are coalesced: several job events within this window cause ONE REST read. */
export const JOB_REFRESH_DEBOUNCE_MS = 1500;

/**
 * Route-job events (Phase 3d), independent of the paid road service: an accepted event (this project, a session on screen, a newer seq)
 * invalidates that session's `/road-route/state` query once per debounce window. The socket never carries counts; REST stays the
 * authority, and a reconnect re-reads every session's state (missed events are not replayed). Never calls the road route endpoint.
 */
export function useRouteJobEvents(projectId: string, sessionIds: string[], enabled: boolean) {
  const qc = useQueryClient();
  const screen = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => { screen.current = new Set(sessionIds); }, [sessionIds]);
  useEffect(() => {
    if (!enabled || !projectId) return;
    let st: JobSeqState = emptyJobSeqs(projectId);
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const refresh = (sid: string) => {
      if (timers.has(sid)) return; // already scheduled: coalesce
      timers.set(sid, setTimeout(() => { timers.delete(sid); void qc.invalidateQueries({ queryKey: roadStateKey(projectId, sid) }); }, JOB_REFRESH_DEBOUNCE_MS));
    };
    const stop = watchProject(projectId, {
      onEvent: () => undefined,
      onJob: (raw) => {
        const r = applyRouteJobEvent(st, raw, screen.current);
        st = r.state;
        if (r.outcome === "ACCEPTED" && r.event) refresh(r.event.sessionId);
      },
      onRecovered: () => void qc.invalidateQueries({ queryKey: roadStateKey(projectId) }),
    });
    return () => { stop(); for (const t of timers.values()) clearTimeout(t); timers.clear(); };
  }, [enabled, projectId, qc]);
}
