import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, apiBlob } from "@/lib/api";

/**
 * Shop contact verification (read only for Recce Operations / Coordinator / Client Servicing). The recce person calls the shop owner
 * on the app; "No" puts the shop On Hold with a reason, text and voice remarks. The web only shows what the backend sends.
 */
const KEY = "recce-review"; // under the review keys: every review refresh also refreshes these
export type ContactStatus = "CONTACT_PENDING" | "ON_HOLD" | "CONTACT_CONFIRMED";

export interface ShopContactBlock {
  status: ContactStatus;
  required: boolean;
  locked: boolean;
  canRetry: boolean;
  attemptCount: number;
  lastAttemptAt: string | null;
  heldAt: string | null;
  latestHoldReason: { code: string; label: string } | null;
  confirmedAt: string | null;
}
export interface ContactAttempt {
  id: string;
  attemptNo: number;
  attended: boolean;
  reasonCode: string | null;
  reasonLabel: string | null;
  remarks: string;
  voice: { id: string; name: string; size: number; mimeType: string }[];
  previousStatus: ContactStatus;
  newStatus: ContactStatus;
  userType: "VENDOR" | "IN_HOUSE";
  by: string | null;
  createdAt: string;
}
export interface ShopContactDetail {
  project: { id: string; code: string; name: string };
  shop: { id: string; siteCode: string; name: string | null };
  assigned: { name: string | null; userType: "VENDOR" | "IN_HOUSE" | null };
  contact: ShopContactBlock;
  history: ContactAttempt[];
}

export const CONTACT_LABEL: Record<ContactStatus, string> = {
  CONTACT_PENDING: "Contact Pending",
  ON_HOLD: "On Hold",
  CONTACT_CONFIRMED: "Contact Confirmed",
};

const path = (siteId: string) => `/recce-review/shops/${encodeURIComponent(siteId)}/contact`;

export const useShopContact = (siteId: string | null) =>
  useQuery({ queryKey: [KEY, "shop-contact", siteId], queryFn: () => api<ShopContactDetail>(path(siteId!)), enabled: !!siteId, refetchInterval: 60_000 });

/** A contact voice note through the authorised route (fetched only when asked); the object URL is revoked on unmount. */
export function useContactVoiceUrl(siteId: string, attemptId: string, fileId: string, enabled: boolean) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  const key = `${siteId}/${attemptId}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    apiBlob(`/recce-review/shops/${encodeURIComponent(siteId)}/contact-attempts/${encodeURIComponent(attemptId)}/voice/${encodeURIComponent(fileId)}`)
      .then((r) => {
        if (!live) return;
        url = URL.createObjectURL(r.blob);
        setState({ key, url, failed: false });
      })
      .catch(() => live && setState({ key, url: null, failed: true }));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [siteId, attemptId, fileId, key, enabled]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}
