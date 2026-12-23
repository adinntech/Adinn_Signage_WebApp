import type { CapturePeriod } from "@/lib/api/recceSessions";
import { dayKeyIST } from "@/lib/tracking-playback";

/**
 * Session Capture (Period View), presentation only. The periods come from the server (never re-classified here); this file only
 * buckets the session's LOADED GPS points into them (one pass, done once per data change) and scopes periods to an IST day.
 */
const t = (iso: string) => Date.parse(iso);

/**
 * Points of each period, in order: a point belongs to the period with from <= at < to (the last period also takes at == to; an open
 * period runs to infinity). Every point lands in at most one period; a point before the first period is in none. Sessions are bucketed
 * one at a time, so periods of different sessions or people are never mixed.
 */
export function bucketPoints<P extends { at: string }>(periods: CapturePeriod[], points: P[]): P[][] {
  const out: P[][] = periods.map(() => []);
  if (!periods.length) return out;
  const sorted = [...points].sort((a, b) => t(a.at) - t(b.at));
  let k = 0;
  for (const p of sorted) {
    const at = t(p.at);
    while (k < periods.length) {
      const pr = periods[k]!;
      const last = k === periods.length - 1;
      const to = pr.to ? t(pr.to) : Number.POSITIVE_INFINITY;
      if (at < t(pr.from)) break; // before this period (gap): belongs to none
      if (at < to || (last && at === to)) { out[k]!.push(p); break; }
      k++;
    }
  }
  return out;
}

/** Periods touching the IST day (null = all). An open period touches every day from its start on. */
export function periodsInDay(periods: CapturePeriod[], day: string | null): CapturePeriod[] {
  if (!day) return periods;
  return periods.filter((p) => dayKeyIST(p.from) <= day && (p.to === null || dayKeyIST(p.to) >= day));
}

const UNKNOWN_TEXT: Record<string, string> = {
  GPS_GAP: "No GPS or status for longer than the gap limit",
  NO_GPS_AFTER_START: "No GPS yet after Start",
  NO_GPS_BEFORE_END: "No GPS or status before End",
  NO_STATE_YET: "Movement state not confirmed yet",
  TRACKING_INTERRUPTED: "Tracking interrupted",
  NO_DATA_SINCE: "No GPS or status received since then",
};
export const unknownReasonText = (reason: string | null) => (reason ? UNKNOWN_TEXT[reason] ?? "State unknown" : "State unknown");

/** "less than 1 min" / "17 min" / "1 h 00 min". */
export const periodDuration = (ms: number) =>
  ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${String(Math.round((ms % 3_600_000) / 60_000)).padStart(2, "0")} min`;

export const periodKey = (sessionId: string, p: CapturePeriod) => `${sessionId}|${p.seq}|${p.from}`;
