import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob, apiPage } from "@/lib/api";

/**
 * Call sessions of a shop and their audio (read only for Recce Operations / Coordinator / Admin; Client Servicing only when the backend
 * switch is on). The browser never sees a storage key or link: audio is fetched through the authorised stream route.
 */
const KEY = "call-recordings";
export type RecordingType = "native_call_recording" | "voice_summary";

export interface CallRecordingItem {
  id: string;
  recordingType: RecordingType;
  label: string;
  durationSeconds: number | null;
  size: number;
  mimeType: string;
  uploadStatus: "uploaded" | "deleted";
  uploadedAt: string;
  expiresAt: string;
  legalHold: boolean;
  deleted: boolean;
}
export interface CallSessionRow {
  id: string;
  project: { id: string; code: string; name: string };
  shop: { id: string; siteCode: string; name: string | null };
  employee: { id: string; name: string | null; role: string; userType: "VENDOR" | "IN_HOUSE" };
  phoneMasked: string;
  callStartedAt: string;
  callEndedAt: string | null;
  durationSeconds: number | null;
  outcome: string | null;
  ownerAvailability: string | null;
  reccePermission: boolean | null;
  preferredVisitDate: string | null;
  preferredVisitTime: string | null;
  notes: string;
  recordingStatus: string;
  contactAttemptId: string | null;
  recordings: CallRecordingItem[];
  can: { play: boolean; download: boolean; delete: boolean; hold: boolean };
}
export interface CallAudit {
  sessionId: string;
  transitions: { from: string | null; to: string; at: string; by: string | null; note: string }[];
  events: { action: string; entity: string; at: string; by: string | null; role: string | null; reason: string | null }[];
}

export const OUTCOME_LABEL: Record<string, string> = {
  ANSWERED: "Owner answered",
  NOT_ANSWERED: "Not answered",
  BUSY: "Busy",
  UNREACHABLE: "Number unreachable",
  WRONG_NUMBER: "Wrong number",
  REJECTED: "Call rejected",
  RESCHEDULE_REQUESTED: "Reschedule requested",
  OTHER: "Other",
};

/** Plain-language status of a call's audio. */
export function recordingLabel(s: CallSessionRow): { text: string; tone: "ok" | "warn" | "bad" | "muted" } {
  const live = s.recordings.filter((r) => !r.deleted);
  if (live.length) return { text: live.map((r) => r.label).join(" + "), tone: "ok" };
  if (s.recordingStatus === "upload_failed") return { text: "Upload Failed", tone: "bad" };
  if (["upload_queued", "uploading", "voice_summary_recorded", "recording_detected", "detection_pending"].includes(s.recordingStatus)) return { text: "Upload Pending", tone: "warn" };
  if (s.recordings.some((r) => r.deleted)) return { text: "Recording erased", tone: "muted" };
  return { text: "No Recording Available", tone: "muted" };
}

export const useCallSessions = (siteId: string | null, enabled = true) =>
  useQuery({
    queryKey: [KEY, "list", siteId],
    queryFn: () => apiPage<CallSessionRow>(`/recce-review/call-sessions?siteId=${encodeURIComponent(siteId!)}&limit=50`),
    enabled: !!siteId && enabled,
    refetchInterval: 60_000,
    retry: false, // a 403 (no access to recordings) is a normal answer, not an error to retry
  });

export const useCallAudit = (sessionId: string, enabled: boolean) =>
  useQuery({ queryKey: [KEY, "audit", sessionId], queryFn: () => api<CallAudit>(`/recce-review/call-sessions/${encodeURIComponent(sessionId)}/audit`), enabled });

/** One recording through the authorised stream (fetched only when asked); the object URL is revoked on unmount. */
export function useRecordingUrl(recId: string, enabled: boolean) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    apiBlob(`/recce-review/call-recordings/${encodeURIComponent(recId)}/stream`)
      .then((r) => {
        if (!live) return;
        url = URL.createObjectURL(r.blob);
        setState({ key: recId, url, failed: false });
      })
      .catch(() => live && setState({ key: recId, url: null, failed: true }));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [recId, enabled]);
  const mine = state.key === recId;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}

export function useDeleteRecording() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; reason: string }) => api(`/recce-review/call-recordings/${encodeURIComponent(v.id)}`, { method: "DELETE", body: JSON.stringify({ reason: v.reason }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}
