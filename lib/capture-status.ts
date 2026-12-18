/** Pure presentation rules of the "Current Location" request (Operations asks an active session's phone for an extra reading). */
export type CaptureStatus = "PENDING" | "DELIVERED" | "CAPTURING" | "CAPTURED" | "SYNCED" | "FAILED" | "EXPIRED";
export interface CaptureRequestView {
  id: string; status: CaptureStatus; reason: string | null; requestedAt: string; expiresAt: string; deliveredAt: string | null; capturedAt: string | null; syncedAt: string | null; source: "ON_DEMAND";
  result: { lat: number; lng: number; accuracy: number; quality: string | null; provider: string | null; syncStatus: "ON_TIME" | "DELAYED" } | null;
}

const OPEN: CaptureStatus[] = ["PENDING", "DELIVERED", "CAPTURING"];
export const isOpen = (r: CaptureRequestView | null | undefined) => !!r && OPEN.includes(r.status);

export const FAILURE_TEXT: Record<string, string> = {
  LOCATION_DISABLED: "Location Disabled", PERMISSION_DENIED: "Permission Denied", CAPTURE_TIMEOUT: "Capture Timeout", SESSION_ENDED: "Session Ended",
  REQUEST_EXPIRED: "Request Expired", UNKNOWN: "Device Unavailable", CAPTURE_RATE_LIMITED: "Please wait before requesting again", CAPTURE_IN_PROGRESS: "A request is already in progress",
};
export const failureText = (reason: string | null | undefined) => (reason && FAILURE_TEXT[reason]) || "Device Unavailable";

/** An expired request means the phone did not answer in time: the phone was offline or not running, never "success". */
export function captureButton(r: CaptureRequestView | null | undefined, sending: boolean): { label: string; disabled: boolean; tone: "ready" | "busy" | "ok" | "fail" } {
  if (sending) return { label: "Requesting Location...", disabled: true, tone: "busy" };
  if (!r) return { label: "Current Location", disabled: false, tone: "ready" };
  switch (r.status) {
    case "PENDING": case "DELIVERED": return { label: "Requesting Location...", disabled: true, tone: "busy" };
    case "CAPTURING": return { label: "Capturing GPS...", disabled: true, tone: "busy" };
    case "SYNCED": case "CAPTURED": return { label: "Location Captured", disabled: false, tone: "ok" };
    case "EXPIRED": return { label: "Current Location", disabled: false, tone: "fail" };
    default: return { label: "Current Location", disabled: false, tone: "fail" };
  }
}

/** Status line under the buttons. Success only once the server stored the reading. */
export function captureMessage(r: CaptureRequestView | null | undefined, at: (iso: string) => string): string | null {
  if (!r) return null;
  switch (r.status) {
    case "PENDING": return `Requested ${at(r.requestedAt)} IST · waiting for the phone`;
    case "DELIVERED": return `Requested ${at(r.requestedAt)} IST · phone received the request`;
    case "CAPTURING": return `Requested ${at(r.requestedAt)} IST · capturing GPS`;
    case "SYNCED": case "CAPTURED": return `Manual GPS captured ${r.capturedAt ? at(r.capturedAt) : ""} IST · ±${r.result?.accuracy ?? "?"} m${r.result?.quality ? ` · ${r.result.quality.toLowerCase()}` : ""} · ${r.result?.syncStatus === "DELAYED" ? "synced late" : "on time"}`;
    case "EXPIRED": return `Request ${at(r.requestedAt)} IST expired: Device Offline / Request Not Delivered`;
    default: return `Request ${at(r.requestedAt)} IST failed: ${failureText(r.reason)}`;
  }
}

/** Marker text of a manual point (a distinct source label, never mixed with the scheduled points). */
export const manualTitle = (p: { at: string; accuracy: number }, who: string, at: (iso: string) => string) => `Manual GPS · ${who} · ${at(p.at)} IST · ±${p.accuracy} m`;
