"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { watchProject } from "@/lib/tracking-socket";
import { verifyKey } from "@/lib/api/recceSessions";
import { isMatchEventFor } from "@/lib/route-verify";
import "@/lib/use-tracking-socket"; // registers the socket factory (setTrackingDeps) once

export const MATCH_REFRESH_DEBOUNCE_MS = 1500;

/**
 * Re-reads ONE session's route verification when its automatic Roads match changes. Several events in a short window cause one re-read;
 * a reconnect re-reads too (a missed event is also covered by the 30 s polling of active states). Map layers / geometry are not touched.
 */
export function useRouteMatchEvents(projectId: string | null | undefined, sessionId: string | null | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!projectId || !sessionId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; void qc.invalidateQueries({ queryKey: verifyKey(projectId, sessionId), exact: true }); }, MATCH_REFRESH_DEBOUNCE_MS);
    };
    const stop = watchProject(projectId, { onEvent: () => undefined, onMatch: (raw) => { if (isMatchEventFor(raw, projectId, sessionId)) refresh(); }, onRecovered: refresh });
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, [projectId, sessionId, qc]);
}
