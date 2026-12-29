import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob } from "@/lib/api";
import { qs } from "./common";

/**
 * In-house recce daily bills, reviewed by Recce Operations / Coordinator on /recce-tracking.
 * Approve = settle: the backend moves the amount into the person's settled suspense (outstanding drops). The web never
 * recalculates suspense; it shows the counts and amounts the backend sends.
 */
const KEY = "recce-bills";

export type RecceBillStatus = "PENDING" | "REJECTED" | "SETTLING" | "SETTLED";
export type BillStage = "OPS" | "HEAD" | "CMD";
/** 2026-12-16: where a bill is: with Operations (to verify / verified), with the Head, with CMD, rejected above, or done. */
export type BillStep = "TO_VERIFY" | "VERIFIED" | "WITH_HEAD" | "WITH_CMD" | "REJECTED_ABOVE" | RecceBillStatus;
export type BillStatusFilter = RecceBillStatus | Exclude<BillStep, RecceBillStatus>;

export interface BillFile {
  id: string;
  name: string;
  mimeType: string | null;
  size: number | null;
  kind: string | null;
}
export interface BillVersion {
  version: number;
  amount: number;
  description: string;
  files: BillFile[];
  voice: BillFile[];
  submittedAt: string;
}
export interface BillEvent {
  at: string;
  action: string;
  version: number | null;
  amount: number | null;
  /** 2026-12-24: AMOUNT_CHANGED_*: amount before the change. */
  fromAmount?: number | null;
  reason: string | null;
  by: string | null;
}
export interface RecceBill {
  id: string;
  billNo: string;
  batchId: string;
  projectId: string;
  user: { id: string; name: string | null };
  status: RecceBillStatus;
  resubmitted: boolean;
  currentVersion: number;
  amount: number;
  /** 2026-12-24 part approval: claimed amount and the rejected part (null = nothing cut). */
  claimedAmount?: number | null;
  cutAmount?: number | null;
  description: string;
  files: BillFile[];
  voice: BillFile[];
  submittedAt: string;
  lastSubmittedAt: string;
  updatedAt: string;
  editable: boolean;
  /** 2026-12-15: whose turn a PENDING bill is (Operations -> Operation Head -> CMD); null when not pending. Older servers: absent. */
  stage?: BillStage | null;
  verified?: boolean;
  step?: BillStep;
  opsApproval?: { by: string | null; at: string } | null;
  headApproval?: { by: string | null; at: string } | null;
  rejection: { by: string | null; at: string; reason: string; version: number | null; stage?: BillStage } | null;
  approval: { by: string | null; at: string; version: number | null } | null;
  settledAt: string | null;
  settlementRef: string | null;
  versions: BillVersion[];
  events: BillEvent[];
  /**
   * 2026-12-19: the part above the released cash (null = none). adjust: inside the allocation, taken off the pending release;
   * pay: above the allocation, paid to the person at CMD's approval. predicted = open bill (what it would be now).
   */
  overflow?: { adjust: number; pay: number; adjustedAt: string | null; paidAt: string | null; predicted: boolean; /** 2026-12-29: Accounts' answer on the overflow mail. */ accounts?: OverflowAccountsStatus } | null;
}
/** 2026-12-19: one in-house suspense with a balance still to release ("Release pending amount"). */
export interface PendingRelease {
  id: string; userId: string; name: string | null; area: string;
  allocation: number; firstRelease: number; approvedUsed: number; balance: number;
  /** Approved overflow taken off the balance; net = what the person gets now. */
  adjust: number; net: number; openBills: number; ready: boolean; needMore: number;
}
export interface OverflowMoney {
  allocation: number; released: number; pendingRelease: number;
  /** payApproved (2026-12-20): CMD-approved overflow above the allocation, waiting for CMD to release it (2026-12-21). */
  overflow: { count: number; waiting: number; adjustPending: number; adjusted: number; paid: number; payApproved?: number };
  /** 2026-12-24 (Stage E): CMD-approved petrol: from the cash held (within), from the pending release (adjust), above the allocation (pay), paid. */
  petrol?: { within: number; adjust: number; pay: number; paid: number };
}
/** 2026-12-20: one person's CMD-approved overflow above the allocation, for "Release overflow amount". */
export interface OverflowPayout {
  userId: string; name: string | null; allocation: number; issued: number; approvedBills: number; approvedCount: number; overflow: number;
  bills: { id: string; billNo: string; amount: number; overflow: number; approvedAt: string | null; petrol?: boolean }[];
}
export interface CountAmount {
  count: number;
  amount: number;
}
/** The excess of the project (one person when filtered) exactly as the backend calculates it for the phone; never recalculated here. */
export interface ProjectExcess {
  excessAmount: number;
  issued: number;
  outstanding: number;
  settled: number;
  returned: number;
  submittedBillsAmount: number;
  submittedBillsCount: number;
  billStatus: { pending: number; settling: number };
  recognizedExpense: number;
  people: { userId: string; name: string | null; excessAmount: number }[];
}
export interface RecceBillList {
  projectId: string;
  summary: {
    total: CountAmount;
    pending: CountAmount;
    rejected: CountAmount & { partCut?: CountAmount };
    settled: CountAmount;
    /** Approved by Recce Operations (approve = settle): SETTLING + SETTLED, current version of each bill once. Newer servers only. */
    approved?: CountAmount;
    toVerify?: CountAmount;
    verified?: CountAmount;
    withHead?: CountAmount;
    withCmd?: CountAmount;
    rejectedAbove?: CountAmount;
    submittedBillsAmount: number;
    submittedBillsCount: number;
  };
  /** Issued / outstanding suspense of this project from the backend ledger (one person when filtered). Shown as sent. */
  suspense?: { issued: number; outstanding: number; settled?: number; returned?: number; scope: "PROJECT" | "PERSON"; excess?: ProjectExcess };
  people: { id: string; name: string }[];
  bills: RecceBill[];
  money?: OverflowMoney;
  releases?: PendingRelease[];
  payouts?: OverflowPayout[];
  /** 2026-12-29: Accounts' answer on the overflow release mails (the person picked, or the whole project). */
  overflowAccounts?: OverflowAccounts | null;
}
/** 2026-12-29: Accounts' answer on an overflow release mail (from their reply in the thread, or marked by hand). FAILED = the mail did not go. */
export type OverflowAccountsStatus = "PAID" | "AWAITING" | "REJECTED" | "REVIEW" | "FAILED";
export interface OverflowAccounts { paid: number; awaiting: number; rejected: number; review: number; failed: number; mails: number; last: { status: string | null; from: string | null; at: string | null; snippet: string | null } | null }
export interface BillFilter {
  status?: BillStatusFilter | "";
  userId?: string;
  from?: string;
  to?: string;
}

export function useRecceBills(projectId: string | null, f: BillFilter, enabled = true) {
  return useQuery({
    queryKey: [KEY, projectId, f],
    queryFn: () => api<RecceBillList>(`/cost/recce-bills${qs({ projectId, ...f })}`),
    enabled: !!projectId && enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

function useBillAction<T>(fn: (b: T) => Promise<RecceBill>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Approval changes the person's suspense too, so every bill list is refetched (never patched locally).
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export function useApproveBill() {
  return useBillAction((b: { id: string; expectedVersion: number; amount?: number; reason?: string }) =>
    api<RecceBill>(`/cost/recce-bills/${b.id}/approve`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion, ...(b.amount != null ? { amount: b.amount, reason: b.reason } : {}) }) }),
  );
}

export function useRejectBill() {
  return useBillAction((b: { id: string; expectedVersion: number; reason: string }) =>
    api<RecceBill>(`/cost/recce-bills/${b.id}/reject`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion, reason: b.reason }) }),
  );
}

/** 2026-12-16: verify many, take a verification back, move the verified bills to the Operation Head. */
export function useVerifyBills() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: { id: string; expectedVersion: number }[]) => api<{ verified: number; skipped: { id: string; reason: string }[] }>("/cost/recce-bills/verify-bulk", { method: "POST", body: JSON.stringify({ items }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}
export function useUnverifyBill() {
  return useBillAction((b: { id: string }) => api<RecceBill>(`/cost/recce-bills/${b.id}/unverify`, { method: "POST" }));
}
export function useReleaseOverflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { projectId: string; userId: string }) => api<{ released: number; bills: string[]; mail: { sent: number; requestId?: string; error?: string } }>("/cost/recce-bills/overflow/release", { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => { qc.invalidateQueries({ queryKey: [KEY] }); qc.invalidateQueries({ queryKey: ["inhouse-mails"] }); },
  });
}

export function useMoveToHead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { projectId: string; userId?: string }) => api<{ moved: number; amount: number }>("/cost/recce-bills/move-to-head", { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export const fetchBillFile = (billId: string, fileId: string) => apiBlob(`/cost/recce-bills/${billId}/files/${fileId}`);

/**
 * Bill picture / PDF / voice note, streamed through the authorised route (no public link). The object URL is revoked when
 * the viewer closes or the file changes.
 */
export function useBillFileUrl(billId: string, fileId: string, enabled = true, fetcher: typeof fetchBillFile = fetchBillFile) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  const key = `${billId}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    fetcher(billId, fileId)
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
  }, [billId, fileId, key, enabled, fetcher]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}

/* ---------------------------------------------- Operation Head / CMD bill approval (2026-12-15) */

export type ApproverStage = "HEAD" | "CMD";
export type ApproverBill = RecceBill & { project: { code: string | null; name: string | null; client: string | null } };

export type ApproverTab = "pending" | "approved" | "rejected";
export function useApproverBills(stage: ApproverStage, tab: ApproverTab, projectId?: string) {
  return useQuery({
    queryKey: [KEY, "approver", stage, tab, projectId ?? ""],
    queryFn: () => api<ApproverBill[]>(`/cost/recce-bills/approvals${qs({ stage, tab, projectId })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}
export type ApproverCounts = Record<ApproverTab, CountAmount>;
export const useApproverCounts = (stage: ApproverStage, projectId?: string) =>
  useQuery({ queryKey: [KEY, "approver-counts", stage, projectId ?? ""], queryFn: () => api<ApproverCounts>(`/cost/recce-bills/approvals/counts${qs({ stage, projectId })}`), refetchInterval: 60_000 });
export interface ApproverPerson {
  id: string; name: string | null; employeeId: string | null; approved: number; issued: number; settled: number; returned: number; outstanding: number;
  /** 2026-12-19 (newer servers): allocation not released yet and the person's overflow. */
  pendingRelease?: number; overflow?: OverflowMoney["overflow"] | null; petrol?: OverflowMoney["petrol"] | null;
  /** 2026-12-21 (newer servers): the Operations page figures for this person. */
  summary?: { submittedBillsCount: number; submittedBillsAmount: number; approved: { count: number; amount: number }; rejected: { count: number; amount: number; partCut?: { count: number; amount: number } } };
  excessAmount?: number | null;
  /** 2026-12-25: latest bill submission and latest bill change of the person on this project. */
  lastSubmittedAt?: string | null; lastUpdatedAt?: string | null;
  /** 2026-12-29: Accounts' answer on this person's overflow release mails. */
  overflowAccounts?: OverflowAccounts | null;
}
/** payouts (2026-12-21): CMD-approved overflow waiting for CMD to release it. */
export interface ApproverProject { id: string; code: string; name: string | null; client: string | null; people: ApproverPerson[]; payouts?: OverflowPayout[] }
export const useApproverProject = (projectId: string) =>
  useQuery({ queryKey: [KEY, "approver-project", projectId], queryFn: () => api<ApproverProject>(`/cost/recce-bills/approvals/projects/${projectId}`), enabled: !!projectId });

export function useApproverDecide(stage: ApproverStage) {
  return useBillAction((b: { id: string; expectedVersion: number; decision: "APPROVE" | "REJECT"; reason?: string; amount?: number }) =>
    api<RecceBill>(`/cost/recce-bills/${b.id}/${stage.toLowerCase()}`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion, decision: b.decision, reason: b.reason, ...(b.amount != null ? { amount: b.amount } : {}) }) }),
  );
}

export function useApproverBulk(stage: ApproverStage) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: { id: string; expectedVersion: number }[]) =>
      api<{ approved: number; skipped: { id: string; reason: string }[] }>(`/cost/recce-bills/${stage.toLowerCase()}/bulk`, { method: "POST", body: JSON.stringify({ items }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export const fetchApproverBillFile = (billId: string, fileId: string) => apiBlob(`/cost/recce-bills/${billId}/approver-files/${fileId}`);
