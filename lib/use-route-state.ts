"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { roadStateKey, useRoadRouteStates } from "@/lib/api/recceSessions";
import { applyRouteEvent, emptyRouteStates, mergeRestRoute, needsRefresh, routeSummary, type RouteRequestView, type RouteStates, type RouteSummary } from "@/lib/route-state";
import { watchProject } from "@/lib/tracking-socket";
import "@/lib/use-tracking-socket"; // registers the socket factory (setTrackingDeps) once

/**
 * Road-route generation state of the sessions on screen: REST (`/road-route/state`, read on mount and after a reconnect) merged with the
 * `tracking:route-state` socket events (newer state wins, duplicates ignored; rules in lib/route-state.ts).
 * `onOutstanding(sessionId, event)` is called for a NEW outstanding segment (the caller decides whether to fetch a fresh road route).
 * `enabled:false` opens nothing and reads nothing.
 */
export function useRouteState(projectId: string, sessionIds: string[], enabled: boolean, coveredTo: (sessionId: string) => { coveredTo: string | null; builtAt: string | null }, onOutstanding: (sessionId: string, e: RouteRequestView) => void) {
  const qc = useQueryClient();
  const rest = useRoadRouteStates(projectId, sessionIds, enabled);
  const [sock, setSock] = useState<RouteStates>(() => emptyRouteStates(projectId));
  const live = useRef<RouteStates>(emptyRouteStates(projectId));
  const screen = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => { screen.current = new Set(sessionIds); }, [sessionIds]);
  // Latest callbacks for the socket handler (never re-subscribes on render).
  const cb = useRef({ coveredTo, onOutstanding });
  useEffect(() => { cb.current = { coveredTo, onOutstanding }; }, [coveredTo, onOutstanding]);

  useEffect(() => {
    if (!enabled || !projectId) return;
    live.current = emptyRouteStates(projectId);
    setSock(live.current);
    const stop = watchProject(projectId, {
      onEvent: () => undefined, // GPS readings are handled by useTrackingSocket
      onRoute: (raw) => {
        // Applied synchronously to a ref (the source of truth for the next event), then published to React.
        const r = applyRouteEvent(live.current, raw, screen.current);
        if (r.state === live.current) return;
        live.current = r.state;
        setSock(r.state);
        const shown = r.event ? cb.current.coveredTo(r.event.sessionId) : null;
        if (r.event && shown && needsRefresh(r.event, r.outcome, shown.coveredTo, shown.builtAt)) cb.current.onOutstanding(r.event.sessionId, r.event);
      },
      onRecovered: () => void qc.invalidateQueries({ queryKey: roadStateKey(projectId) }), // REST recovery after a reconnect
    });
    return () => { stop(); live.current = emptyRouteStates(""); setSock(live.current); };
  }, [enabled, projectId, qc]);

  return useMemo(() => {
    let st = sock.projectId === projectId ? sock : emptyRouteStates(projectId);
    for (const [id, r] of rest) st = mergeRestRoute(st, id, r);
    const m = new Map<string, RouteSummary>();
    for (const id of sessionIds) m.set(id, routeSummary(st, id));
    return { summaries: m, serverEnabled: [...rest.values()].some((r) => r.enabled) };
  }, [sock, rest, sessionIds, projectId]);
}
