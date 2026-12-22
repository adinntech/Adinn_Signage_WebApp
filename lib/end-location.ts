/**
 * What the Recce Sessions table says under "End Time & Location". The server decides the status; this only words it. An old reading is
 * never worded as the exact End time location, and nothing is guessed: no coordinate -> a reason, or "pending sync".
 */
export type EndLocationStatus = "CAPTURED" | "LAST_KNOWN" | "PENDING_SYNC" | "UNAVAILABLE";
export interface EndLocationInfo { status: EndLocationStatus; source: string | null; capturedAt: string | null; receivedAt: string | null; reason: string | null }
export interface EndLike {
  gps: { lat: number; lng: number; accuracy: number } | null;
  locationUnavailable: { reason: string | null } | null;
  locationInfo?: EndLocationInfo | null;
}

const WHY: Record<string, string> = { GPS_DISABLED: "GPS unavailable", PERMISSION_DENIED: "permission denied", DEVICE_OFFLINE: "device offline", NO_GPS_FIX: "no GPS reading", TIMEOUT: "no GPS fix in time", POOR_ACCURACY: "poor accuracy", SERVICE_INTERRUPTED: "tracking service interrupted", AUTO_END: "automatic End" };
export const endReasonText = (r: string | null | undefined) => (r ? (WHY[r] ?? r.replaceAll("_", " ").toLowerCase()) : "unknown");
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

/** `showGps` = a coordinate is to be drawn above `note`; `note` = the caption line (null = none, e.g. a manual End). */
export function endLocationNote(end: EndLike): { showGps: boolean; fallback: string | null; note: string | null } {
  const i = end.locationInfo;
  if (!i) return { showGps: !!end.gps, fallback: end.gps ? null : "Location not available", note: null }; // manual End: the table keeps its own wording
  if (end.gps && i.status === "CAPTURED") return { showGps: true, fallback: null, note: `Captured at ${i.capturedAt ? clock(i.capturedAt) : "-"} · Fresh GPS` };
  if (end.gps && i.status === "LAST_KNOWN") return { showGps: true, fallback: null, note: `Last known location · Captured at ${i.capturedAt ? clock(i.capturedAt) : "-"}` };
  if (i.status === "PENDING_SYNC") return { showGps: false, fallback: "Location not available", note: "Final location pending sync" };
  return { showGps: false, fallback: "Location not available", note: `Reason: ${endReasonText(i.reason)}` };
}
