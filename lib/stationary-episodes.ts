/**
 * Stops of config v4 sessions (Route & Travel): the phone reads GPS every 10 s at a stop, keeps the readings encrypted and uploads them after
 * the stop. Display only: every value comes from the server (`stationaryEpisodes` of the overall-route answer).
 */
export interface StationaryEpisode {
  episodeId: string; startedAt: string; endedAt: string | null; endReason: string | null; radiusM: number;
  state: "ACTIVE_STATIONARY" | "GPS_WEAK" | "LOCATION_BLOCKED" | "ENDED"; sync: "ON_PHONE" | "PENDING_SYNC" | "SYNCED";
  anchor: { at: string; lat: number; lng: number; accuracy: number } | null;
  rawReported: number; rawReceived: number; rawPending: number;
  checkpoints: number; checkpointsCaptured: number; lastCheckpointAt: string | null; lastValidGpsAt: string | null;
}
export interface RawObservationPage { episodeId: string; total: number; page: number; limit: number; items: { seq: number; at: string; receivedAt: string; lat: number; lng: number; accuracy: number; provider: string | null }[] }

export const EPISODE_STATE_TEXT: Record<StationaryEpisode["state"], string> = {
  ACTIVE_STATIONARY: "Still here", GPS_WEAK: "Still here · GPS weak", LOCATION_BLOCKED: "Location is off on the phone", ENDED: "Ended",
};
const END_TEXT: Record<string, string> = { DEPARTED: "Moved away", SESSION_ENDED: "Session ended", INTERRUPTED: "GPS interrupted" };
export const endText = (e: StationaryEpisode) => (e.endedAt ? END_TEXT[e.endReason ?? ""] ?? "Ended" : e.state === "ENDED" ? "End time not received" : "Ongoing");
/** Sync of the raw readings, kept apart from the stop's own state. */
export function episodeSyncText(e: StationaryEpisode): string {
  if (e.sync === "SYNCED") return "Synced";
  return e.sync === "ON_PHONE" ? `${e.rawPending} on the phone (sent after the stop)` : `${e.rawPending} not received yet`;
}
export function episodeDurationMs(e: StationaryEpisode, nowIso: string): number | null {
  const to = e.endedAt ?? (e.state === "ENDED" ? null : nowIso);
  return to ? Math.max(0, Date.parse(to) - Date.parse(e.startedAt)) : null;
}
const DAY_MS = 86_400_000;
/** Stops that touch the IST day. A stop without a known end counts on the days up to its last GPS reading. */
export function episodesInDay(list: StationaryEpisode[], day: string | null): StationaryEpisode[] {
  if (!day) return list;
  const a = new Date(`${day}T00:00:00+05:30`).getTime();
  return list.filter((e) => Date.parse(e.startedAt) < a + DAY_MS && (e.endedAt ? Date.parse(e.endedAt) : e.state === "ENDED" ? Date.parse(e.lastValidGpsAt ?? e.startedAt) : Infinity) >= a);
}
/** One marker per stop whose anchor the server knows: a real reading, never joined to anything. */
export const anchorMarkers = (sessionId: string, label: string, list: StationaryEpisode[], withRadius: boolean) => list.flatMap((e) => (e.anchor ? [{
  id: `${sessionId}:${e.episodeId}:anchor`, episodeId: e.episodeId, lat: e.anchor.lat, lng: e.anchor.lng, label: "A", anchor: true, radiusM: withRadius ? e.radiusM : null,
  title: `${label} · Stop anchor · ${e.checkpointsCaptured} of ${e.checkpoints} checkpoints · ±${Math.round(e.anchor.accuracy)} m`,
}] : []));
export const pendingRaw = (list: StationaryEpisode[]) => list.reduce((n, e) => n + e.rawPending, 0);
