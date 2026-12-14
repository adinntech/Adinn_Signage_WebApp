import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob } from "@/lib/api";

/**
 * Shop refusal with physical visit proof (Recce Tracking). The recce person sends one camera photo with a fresh GPS fix and a reason;
 * Client Servicing OR Recce Operations approves or rejects it, and either may revert an approved refusal (the shop reopens for normal
 * recce with a fresh contact verification). Every decision, amount and lock is the backend's; the web only shows and asks.
 */
const KEY = "recce-review"; // under the review keys: a review refresh also refreshes these
const VENDOR_KEY = "vendor-summary";
export type RefusalStatus = "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "REVERTED";
export type EntitlementStatus = "NONE" | "ELIGIBLE" | "RATE_UNAVAILABLE" | "NOT_APPLICABLE" | "WITHDRAWN";

export interface RefusalFile { id: string; name: string; size: number; mimeType: string }
export interface RefusalActor { by: string | null; role: string | null; at: string | null; note: string | null }
export interface ShopRefusal {
  id: string;
  siteId: string;
  projectId: string;
  status: RefusalStatus;
  rev: number;
  channel: "VENDOR" | "IN_HOUSE";
  assignee: string | null;
  submittedBy: string | null;
  submittedAt: string;
  reasonCode: string;
  reasonLabel: string;
  remarks: string;
  photo: RefusalFile | null;
  voice: RefusalFile[];
  gps: { lat: number | null; lng: number | null; accuracy: number | null; gpsAt: string | null };
  photoCapturedAt: string;
  receivedAt: string;
  photoSource: string;
  shopLocation: { lat: number; lng: number } | null;
  distanceM: number | null;
  flags: string[];
  contact: { attemptId: string | null; cycle: number; confirmedAt: string | null };
  sessionId: string | null;
  approval: RefusalActor | null;
  rejection: RefusalActor | null;
  revert: { by: string | null; role: string | null; at: string | null; reason: string; previousStatus: string | null; previousEntitlement?: { status: string; ratePaise: number | null; amountPaise: number | null } | null } | null;
  entitlement?: { status: EntitlementStatus; percent: number; ratePaise: number | null; amountPaise: number | null; computedAt: string | null; withdrawnAt: string | null };
  events: { at: string; kind: string; from: string | null; to: string | null; by: string | null; role: string | null; note: string | null }[];
  replayed?: boolean;
}
export interface ShopRefusalsView {
  shop: { id: string; siteCode: string; name: string | null; channel: "VENDOR" | "IN_HOUSE" | null; vendorName: string | null };
  items: ShopRefusal[];
}
/** The small summary on a tracking shop row. */
export interface RefusalRow { id: string; status: RefusalStatus; reasonLabel: string }

export const REFUSAL_LABEL: Record<RefusalStatus, string> = {
  PENDING_REVIEW: "Refusal · Pending Review",
  APPROVED: "Refusal Approved",
  REJECTED: "Refusal Rejected",
  REVERTED: "Refusal Reverted",
};
export const ROLE_LABEL: Record<string, string> = {
  CLIENT_SERVICING: "Client Servicing",
  OPERATIONS: "Recce Operations",
  RECCE_COORDINATOR: "Recce Coordinator",
  SUPER_ADMIN: "Super Admin",
  VENDOR: "Vendor",
  RECCE_EXECUTIVE: "In-house Recce",
};

export const useShopRefusals = (siteId: string | null) =>
  useQuery({ queryKey: [KEY, "shop-refusals", siteId], queryFn: () => api<ShopRefusalsView>(`/recce-review/shops/${encodeURIComponent(siteId!)}/refusals`), enabled: !!siteId, refetchInterval: 60_000 });

function useRefusalAction<T>(fn: (b: T) => Promise<ShopRefusal>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // A decision changes the shop row, the lifecycle counts and the vendor money: refetch, never patch locally.
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: [KEY] }), qc.invalidateQueries({ queryKey: [VENDOR_KEY] })]),
  });
}
const post = (id: string, action: string, body: unknown) => api<ShopRefusal>(`/recce-review/refusals/${encodeURIComponent(id)}/${action}`, { method: "POST", body: JSON.stringify(body) });

export const useApproveRefusal = () => useRefusalAction((b: { id: string; expectedRev: number; comment?: string }) => post(b.id, "approve", { expectedRev: b.expectedRev, ...(b.comment ? { comment: b.comment } : {}) }));
export const useRejectRefusal = () => useRefusalAction((b: { id: string; expectedRev: number; reason: string }) => post(b.id, "reject", { expectedRev: b.expectedRev, reason: b.reason }));
export const useRevertRefusal = () => useRefusalAction((b: { id: string; expectedRev: number; reason: string }) => post(b.id, "revert", { expectedRev: b.expectedRev, reason: b.reason, confirm: true }));

/** The visit photo / a voice note, through the authorised route only when asked; the object URL is revoked on unmount. */
export function useRefusalFileUrl(refusalId: string, fileId: string, enabled: boolean) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  const key = `${refusalId}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    apiBlob(`/recce-review/refusals/${encodeURIComponent(refusalId)}/files/${encodeURIComponent(fileId)}`)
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
  }, [refusalId, fileId, key, enabled]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}

/* ---------------------------------------------------------------- vendor money (Recce Bills -> Vendor) */

/** All amounts in paise, as the backend sends them. */
export interface VendorMoney {
  vendorId: string; name: string; code: string | null; shops: number; rateMissing: number; allocated: number; normalEligible: number; normalShops: number;
  refusalEligible: number; refusalShops: number; refusalPending: number; refusalDeduction: number; pending: number; pendingShops: number; totalEligible: number; paid: number; payable: number;
}
export interface VendorSummary {
  project: { id: string; code: string; name: string; status: string; completed: boolean };
  paymentLocked: boolean;
  paymentNote: string | null;
  paidSource: "NO_LEDGER";
  totals: Omit<VendorMoney, "vendorId" | "name" | "code" | "normalShops"> & { vendors: number };
  vendors: VendorMoney[];
  revertedHistory: { id: string; siteId: string; siteCode: string; shopName: string | null; vendorId: string | null; vendorName: string | null; reasonLabel: string; revertedAt: string | null; revertedBy: string | null; revertedRole: string | null; revertReason: string; previousEntitlementPaise: number | null }[];
}

export const useVendorSummary = (projectId: string | null) =>
  useQuery({
    queryKey: [VENDOR_KEY, projectId],
    queryFn: () => api<VendorSummary>(`/cost/vendor-summary?projectId=${encodeURIComponent(projectId!)}`),
    enabled: !!projectId,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
