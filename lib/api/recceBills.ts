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
  description: string;
  files: BillFile[];
  voice: BillFile[];
  submittedAt: string;
  lastSubmittedAt: string;
  updatedAt: string;
  editable: boolean;
  rejection: { by: string | null; at: string; reason: string; version: number | null } | null;
  approval: { by: string | null; at: string; version: number | null } | null;
  settledAt: string | null;
  settlementRef: string | null;
  versions: BillVersion[];
  events: BillEvent[];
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
    rejected: CountAmount;
    settled: CountAmount;
    /** Approved by Recce Operations (approve = settle): SETTLING + SETTLED, current version of each bill once. Newer servers only. */
    approved?: CountAmount;
    submittedBillsAmount: number;
    submittedBillsCount: number;
  };
  /** Issued / outstanding suspense of this project from the backend ledger (one person when filtered). Shown as sent. */
  suspense?: { issued: number; outstanding: number; scope: "PROJECT" | "PERSON"; excess?: ProjectExcess };
  people: { id: string; name: string }[];
  bills: RecceBill[];
}
export interface BillFilter {
  status?: RecceBillStatus | "";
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
  return useBillAction((b: { id: string; expectedVersion: number }) =>
    api<RecceBill>(`/cost/recce-bills/${b.id}/approve`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion }) }),
  );
}

export function useRejectBill() {
  return useBillAction((b: { id: string; expectedVersion: number; reason: string }) =>
    api<RecceBill>(`/cost/recce-bills/${b.id}/reject`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion, reason: b.reason }) }),
  );
}

export const fetchBillFile = (billId: string, fileId: string) => apiBlob(`/cost/recce-bills/${billId}/files/${fileId}`);

/**
 * Bill picture / PDF / voice note, streamed through the authorised route (no public link). The object URL is revoked when
 * the viewer closes or the file changes.
 */
export function useBillFileUrl(billId: string, fileId: string, enabled = true) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  const key = `${billId}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    fetchBillFile(billId, fileId)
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
  }, [billId, fileId, key, enabled]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}
