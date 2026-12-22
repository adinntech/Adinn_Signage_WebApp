"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { watchProject } from "@/lib/tracking-socket";
import "@/lib/use-tracking-socket"; // registers the socket factory (setTrackingDeps) once

/** Several session-ended events in this window (one automatic End closes many sessions) cause ONE re-read. */
export const SESSION_REFRESH_DEBOUNCE_MS = 1500;

/** Query keys of this project's Recce Sessions data (`recce-sessions` keys carry the project id). */
export const isProjectSessionQuery = (key: readonly unknown[], projectId: string) => key[0] === "recce-sessions" && key.includes(projectId);

/**
 * `tracking:session-ended` (a session the SERVER closed, e.g. the 21:30 automatic End): re-read this project's sessions, monitor and live
 * view from REST. The event carries no data the screen uses; REST stays the authority and a reconnect re-reads everything.
 */
export function useSessionEndedEvents(projectId: string | null | undefined, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || !projectId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; void qc.invalidateQueries({ predicate: (q) => isProjectSessionQuery(q.queryKey, projectId) }); }, SESSION_REFRESH_DEBOUNCE_MS);
    };
    const stop = watchProject(projectId, { onEvent: () => undefined, onSession: refresh, onRecovered: refresh });
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, [enabled, projectId, qc]);
}
