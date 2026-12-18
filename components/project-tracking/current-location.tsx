"use client";

import { Crosshair, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useLatestCapture, useRequestCapture } from "@/lib/api/recceSessions";
import { captureButton, captureMessage, failureText } from "@/lib/capture-status";
import { fmtAt } from "./ui";

/**
 * "Current Location" beside Force End: asks the phone of an ACTIVE session for one extra reading (the phone polls and answers; the
 * browser never reads a phone). Success is shown only after the server stored the reading. Operations / Coordinator only (server checks).
 */
export function CurrentLocationButton({ projectId, sessionId }: { projectId: string; sessionId: string }) {
  const latest = useLatestCapture(projectId, sessionId, true);
  const ask = useRequestCapture(projectId);
  const req = latest.data ?? null;
  const b = captureButton(req, ask.isPending);
  const err = ask.error instanceof ApiError ? (ask.error.code === "CAPTURE_RATE_LIMITED" || ask.error.code === "CAPTURE_IN_PROGRESS" ? ask.error.message : failureText(ask.error.code)) : ask.error ? "Device Unavailable" : null;
  const msg = ask.isError ? `Request not sent: ${err}` : captureMessage(req, fmtAt);
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button variant="outline" size="sm" disabled={b.disabled} aria-busy={b.disabled} onClick={() => { ask.reset(); ask.mutate(sessionId); }}
        className={b.tone === "ok" ? "border-[#BBF7D0] text-[#15803D]" : "border-[#BFDBFE] text-[#1D4ED8] hover:bg-[#EFF6FF]"}>
        {b.disabled ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Crosshair className="size-4" aria-hidden />}{b.label}
      </Button>
      {msg ? <p role="status" className={`max-w-[260px] text-right text-[11px] ${b.tone === "fail" || ask.isError ? "text-[#B91C1C]" : "text-[#4B5563]"}`}>{msg}</p> : null}
    </div>
  );
}
