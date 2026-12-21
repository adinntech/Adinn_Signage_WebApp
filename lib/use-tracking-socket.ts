"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { OverallSession } from "@/lib/api/recceSessions";
import { overallRouteKey } from "@/lib/api/recceSessions";
import { applyGpsEvent, emptyLive, pruneLive, screenOf, type LiveState, type ScreenSession } from "@/lib/tracking-live";
import { io } from "socket.io-client";
import { API_URL, getAccessToken, refreshSession } from "@/lib/api";
import { setTrackingDeps, subscribeTracking, trackingConnection, trackingSocketUrl, TRACKING_SOCKET_PATH, watchProject, type ProjectConnection, type TrackingSocketLike } from "@/lib/tracking-socket";

// Same origin and path as the Connect socket (lib/connect-socket.ts): socket.io-client reuses its Manager, so both namespaces share one
// connection. The access token is read on every (re)connect and only handed to the handshake.
setTrackingDeps({
  create: () => io(trackingSocketUrl(API_URL), {
    path: TRACKING_SOCKET_PATH,
    transports: ["websocket", "polling"],
    auth: (cb) => cb({ token: getAccessToken() ?? "" }),
  }) as unknown as TrackingSocketLike,
  refresh: () => refreshSession(),
});

const OFF: ProjectConnection = { status: "DISCONNECTED", error: null };

/**
 * Real-time GPS of one project's tracking screen. `sessions` = the sessions the screen shows now (REST): an event is kept only for one of
 * them and only for that session's own person. Returns the overlay (merge it with `mergeLive`), the connection state, and the time (browser
 * clock, diagnostics only) of the last accepted socket event. `enabled:false` (or no project) opens nothing.
 * After a reconnect the project's overall-route queries are invalidated (REST recovery); the existing polling is not changed.
 */
export function useTrackingSocket(projectId: string | null | undefined, sessions: OverallSession[] | undefined, enabled = true) {
  const qc = useQueryClient();
  const [live, setLive] = useState<{ state: LiveState; eventAt: number | null }>(() => ({ state: emptyLive(projectId ?? ""), eventAt: null }));
  const screen = useRef<ScreenSession[]>([]);

  // What is on screen (and how new its REST data is) changes with every REST answer. Read by the event handler only.
  useEffect(() => { screen.current = screenOf(sessions ?? []); }, [sessions]);

  const on = enabled && !!projectId;
  useEffect(() => {
    if (!on || !projectId) return;
    const stop = watchProject(projectId, {
      onEvent: (raw) => setLive((cur) => {
        // Another project's overlay is never reused; what REST now holds is dropped before the new reading is checked.
        const base = cur.state.projectId === projectId ? pruneLive(cur.state, screen.current) : emptyLive(projectId);
        const r = applyGpsEvent(base, raw, screen.current);
        if (r.state === cur.state) return cur;
        return { state: r.state, eventAt: r.outcome === "ACCEPTED" ? Date.now() : cur.state.projectId === projectId ? cur.eventAt : null };
      }),
      onRecovered: () => void qc.invalidateQueries({ queryKey: overallRouteKey(projectId) }),
    });
    return () => { stop(); setLive({ state: emptyLive(""), eventAt: null }); }; // nothing of this project survives a project change
  }, [on, projectId, qc]);

  const snap = useCallback(() => (on && projectId ? trackingConnection(projectId) : OFF), [on, projectId]);
  const conn = useSyncExternalStore(subscribeTracking, snap, () => OFF);
  const mine = on && live.state.projectId === projectId;
  const empty = useMemo(() => emptyLive(projectId ?? ""), [projectId]);
  return { state: mine ? live.state : empty, connection: conn, lastEventAt: mine ? live.eventAt : null };
}
