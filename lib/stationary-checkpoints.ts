/**
 * Stationary checkpoints (config v3) and the state-based stationary durations shown in Route & Travel. Pure helpers, display only:
 * every value comes from the server (`stationaryCheckpoints`, `periods` of the overall-route answer).
 */
import type { CapturePeriod } from "./api/recceSessions";

export interface StationaryCheckpoint {
  episodeId: string; checkpointSeq: number; scheduledAt: string; status: "CAPTURED" | "PENDING"; reason: string | null; missed: boolean;
  capturedAt: string | null; lat: number | null; lng: number | null; accuracy: number | null; distanceFromAnchorM: number | null; outsideRadius: boolean;
  receivedAt: string; sync: "ON_TIME" | "DELAYED";
}

export type CheckpointStatus = "CAPTURED" | "OUTSIDE_RADIUS" | "PENDING" | "GPS_WEAK" | "FAILED";
export const CHECKPOINT_STATUS_TEXT: Record<CheckpointStatus, string> = {
  CAPTURED: "Captured", OUTSIDE_RADIUS: "Captured · outside radius", PENDING: "Pending", GPS_WEAK: "GPS Weak", FAILED: "Failed (no valid GPS)",
};

/** Honest status: a captured checkpoint only with a real reading; a closed window without one = Failed; weak readings = GPS Weak. */
export function checkpointStatus(c: StationaryCheckpoint): CheckpointStatus {
  if (c.status === "CAPTURED") return c.outsideRadius ? "OUTSIDE_RADIUS" : "CAPTURED";
  if (c.missed) return "FAILED";
  return c.reason === "GPS_WEAK" ? "GPS_WEAK" : "PENDING";
}

export const syncText = (c: StationaryCheckpoint) => (c.sync === "DELAYED" ? "Synced (delayed)" : "Synced");

export interface CheckpointSummary { total: number; captured: number; pending: number; failed: number; lastCapturedAt: string | null; lastAccuracy: number | null }
export function checkpointSummary(list: StationaryCheckpoint[]): CheckpointSummary {
  let captured = 0, pending = 0, failed = 0, last: StationaryCheckpoint | null = null;
  for (const c of list) {
    const st = checkpointStatus(c);
    if (st === "CAPTURED" || st === "OUTSIDE_RADIUS") { captured++; if (!last || Date.parse(c.capturedAt!) > Date.parse(last.capturedAt!)) last = c; }
    else if (st === "FAILED") failed++;
    else pending++;
  }
  return { total: list.length, captured, pending, failed, lastCapturedAt: last?.capturedAt ?? null, lastAccuracy: last?.accuracy ?? null };
}

const DAY_MS = 86_400_000;
const dayBounds = (key: string) => { const a = new Date(`${key}T00:00:00+05:30`).getTime(); return [a, a + DAY_MS] as const; };
export const checkpointsInDay = (list: StationaryCheckpoint[], day: string | null) => {
  if (!day) return list;
  const [a, b] = dayBounds(day);
  return list.filter((c) => { const t = Date.parse(c.scheduledAt); return t >= a && t < b; });
};

/**
 * State-based durations from Period View (the single source for Stationary / Movement / Unknown time). An open period counts up to
 * now (server `durationMs`). With a day, each period is clipped to that IST day. Periods never overlap, so nothing is counted twice.
 */
export interface PeriodTotals { stationaryMs: number; currentStationaryMs: number; completedStationaryMs: number; movementMs: number; unknownMs: number; episodes: number }
export function periodTotals(periods: CapturePeriod[], day: string | null): PeriodTotals {
  const t: PeriodTotals = { stationaryMs: 0, currentStationaryMs: 0, completedStationaryMs: 0, movementMs: 0, unknownMs: 0, episodes: 0 };
  const [a, b] = day ? dayBounds(day) : [-Infinity, Infinity];
  for (const p of periods) {
    const from = Date.parse(p.from);
    const to = p.to ? Date.parse(p.to) : from + p.durationMs;
    const ms = Math.max(0, Math.min(to, b) - Math.max(from, a));
    if (ms <= 0 && !(p.open && from < b && to >= a)) continue;
    if (p.kind === "STATIONARY") { t.stationaryMs += ms; t.episodes++; if (p.open) t.currentStationaryMs += ms; else t.completedStationaryMs += ms; }
    else if (p.kind === "MOVEMENT") t.movementMs += ms;
    else t.unknownMs += ms;
  }
  return t;
}
