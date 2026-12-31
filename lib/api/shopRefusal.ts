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
  /** 2026-12-30: true until every shop of the vendor is completed. payable = eligible − paid (0 while locked); requested = mail waiting for Accounts. */
  locked: boolean; requested: number; requests: VendorPayment[];
}
/** One vendor payment release mail to Accounts and their answer (amount in paise). */
export interface VendorPayment {
  id: string; requestId: string; kind: "FULL" | "PARTIAL"; amountPaise: number; status: "SENDING" | "SENT" | "FAILED";
  paymentStatus: "PAID" | "REJECTED" | "REVIEW" | null; open: boolean; to: string[]; cc: string[]; subject: string;
  sentAt: string | null; createdAt: string | null; sentByName: string | null; error: string | null; attempts: number; paidAt: string | null;
  reply: { from: string; receivedAt: string | null; snippet: string; reason: string } | null;
}
/** Where one vendor shop stands. A rejected recce is REWORK (the shop goes back to the vendor). */
export type VendorShopStatus = "APPROVED" | "REFUSED" | "REFUSAL_PENDING" | "PENDING_APPROVAL" | "REWORK" | "NOT_STARTED";
export interface VendorShop {
  siteId: string; siteCode: string; shopName: string; vendorId: string; status: VendorShopStatus;
  boards: { total: number; approved: number; rework: number; pending: number };
  ratePaise: number | null; eligible: number; deduction: number; pending: number; refusalId: string | null; updatedAt: string | null;
}
export interface VendorShopHistory { at: string | null; kind: string; title: string; by: string | null; role: string | null; boards: string[]; note: string; amountPaise: number | null }
export interface VendorShopDetail {
  site: { id: string; siteCode: string; shopName: string | null };
  recce: { status: string; version: number } | null;
  boards: {
    key: string; name: string;
    units: { unitId: string; status: string; version: number; measurement: { width?: number | null; height?: number | null; unit?: string | null } | null; approvedBy: { name: string | null; stage: string; at: string | null } | null; photos: { id: string; url: string | null; label: string }[] }[];
  }[];
  refusals: { id: string; status: RefusalStatus; reasonLabel: string; photoFileId: string | null; at: string }[];
  history: VendorShopHistory[];
}
export interface VendorSummary {
  project: { id: string; code: string; name: string; status: string; completed: boolean };
  paymentLocked: boolean;
  paymentNote: string | null;
  paidSource: "NO_LEDGER" | "ACCOUNTS_MAIL";
  /** Recce Operations only: who the payment mail goes to (In-house Allowance > Mail recipients). null for Head / CMD. */
  paymentMail: { to: string[]; cc: string[] } | null;
  totals: Omit<VendorMoney, "vendorId" | "name" | "code" | "normalShops" | "locked" | "requests"> & { vendors: number };
  vendors: VendorMoney[];
  shops: VendorShop[];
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

/** One vendor shop: boards + recce / refusal history. Fetched only when the shop is opened. */
export const useVendorShopDetail = (projectId: string, siteId: string | null) =>
  useQuery({
    queryKey: [VENDOR_KEY, projectId, "shop", siteId],
    queryFn: () => api<VendorShopDetail>(`/cost/vendor-summary/shops/${encodeURIComponent(siteId!)}?projectId=${encodeURIComponent(projectId)}`),
    enabled: !!siteId,
  });

/** Operation Head / CMD: every project with vendor shops (read only). Amounts in paise. */
export interface VendorProjectRow {
  projectId: string; code: string; name: string; client: string; status: string; completed: boolean; locked: boolean;
  vendors: string[]; shops: number;
  counts: { approved: number; refused: number; pending: number; rework: number; notStarted: number };
  allocated: number; totalEligible: number; pending: number; refusalDeduction: number; paid: number; payable: number; requested: number; updatedAt: string | null;
}
export const useVendorProjects = (enabled = true) =>
  useQuery({ queryKey: [VENDOR_KEY, "projects"], queryFn: () => api<VendorProjectRow[]>("/cost/vendor-projects"), enabled, refetchInterval: 60_000 });

/* ---------------------------------------------------------------- 2026-12-30: vendor payment release mail (Recce Operations) */

export interface SendVendorPayment { projectId: string; vendorId: string; kind: "FULL" | "PARTIAL"; amountPaise?: number }
export function useSendVendorPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: SendVendorPayment) => api<{ requestId: string; amountPaise: number; kind: string }>("/cost/vendor-payments", { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [VENDOR_KEY] }),
  });
}
export function useResendVendorPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ requestId: string }>(`/cost/vendor-payments/${encodeURIComponent(id)}/resend`, { method: "POST" }),
    onSettled: () => qc.invalidateQueries({ queryKey: [VENDOR_KEY] }),
  });
}
/** "Check accounts reply": reads the reply mailbox for these request IDs now (the server also reads it every 120 s). */
export function useCheckVendorPaymentReplies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (requestIds: string[]) => api<{ checked: number; outcomes: Record<string, number> }>("/mail-replies/check", { method: "POST", body: JSON.stringify({ requestIds }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [VENDOR_KEY] }),
  });
}
