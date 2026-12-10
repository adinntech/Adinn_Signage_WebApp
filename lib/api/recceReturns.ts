import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob } from "@/lib/api";
import { qs } from "./common";
import type { BillEvent, BillFile, BillVersion, CountAmount } from "./recceBills";

/**
 * In-house recce cash returns, reviewed by Recce Operations / Coordinator on /recce-tracking.
 * Approve = post: the backend adds the amount to the person's `returned` suspense (outstanding drops; issued and settled stay).
 * The web never recalculates suspense; it shows what the backend sends.
 */
const KEY = "recce-returns";

export type RecceReturnStatus = "PENDING" | "REJECTED" | "POSTING" | "RETURNED";
export type ReturnFile = BillFile;

export interface RecceReturn {
  id: string;
  returnNo: string;
  batchId: string;
  projectId: string;
  user: { id: string; name: string | null };
  status: RecceReturnStatus;
  resubmitted: boolean;
  currentVersion: number;
  amount: number;
  description: string;
  files: ReturnFile[];
  voice: ReturnFile[];
  submittedAt: string;
  lastSubmittedAt: string;
  updatedAt: string;
  editable: boolean;
  rejection: { by: string | null; at: string; reason: string; version: number | null } | null;
  approval: { by: string | null; at: string; version: number | null } | null;
  returnedAt: string | null;
  settlementRef: string | null;
  versions: BillVersion[];
  events: BillEvent[];
  /**
   * The person's ledger position on this project, from the backend: current outstanding, the outstanding after approving
   * this request (pending only), what it may use, and whether it fits now. Null when not sent.
   */
  balance: { outstanding: number; outstandingAfter: number | null; available: number; fits: boolean | null } | null;
}

export interface RecceReturnList {
  projectId: string;
  summary: {
    total: CountAmount;
    pending: CountAmount;
    returned: CountAmount;
    rejected: CountAmount;
  };
  /** Ledger figures of the project (one person when filtered), as sent. */
  suspense?: { issued: number; outstanding: number; settled?: number; returned?: number; scope: "PROJECT" | "PERSON" };
  people: { id: string; name: string }[];
  returns: RecceReturn[];
}

export interface ReturnFilter {
  status?: RecceReturnStatus | "";
  userId?: string;
  from?: string;
  to?: string;
}

export function useRecceReturns(projectId: string | null, f: ReturnFilter, enabled = true) {
  return useQuery({
    queryKey: [KEY, projectId, f],
    queryFn: () => api<RecceReturnList>(`/cost/recce-returns${qs({ projectId, ...f })}`),
    enabled: !!projectId && enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

function useReturnAction<T>(fn: (b: T) => Promise<RecceReturn>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Approval changes the person's suspense, which the bill tab shows too: refetch both (never patched locally).
    onSettled: () => {
      qc.invalidateQueries({ queryKey: [KEY] });
      qc.invalidateQueries({ queryKey: ["recce-bills"] });
    },
  });
}

export function useApproveReturn() {
  return useReturnAction((b: { id: string; expectedVersion: number }) =>
    api<RecceReturn>(`/cost/recce-returns/${b.id}/approve`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion }) }),
  );
}

export function useRejectReturn() {
  return useReturnAction((b: { id: string; expectedVersion: number; reason: string }) =>
    api<RecceReturn>(`/cost/recce-returns/${b.id}/reject`, { method: "POST", body: JSON.stringify({ expectedVersion: b.expectedVersion, reason: b.reason }) }),
  );
}

export const fetchReturnFile = (returnId: string, fileId: string) => apiBlob(`/cost/recce-returns/${returnId}/files/${fileId}`);

/** Screenshot / voice note through the authorised route; the object URL is revoked when the viewer closes. */
export function useReturnFileUrl(returnId: string, fileId: string, enabled = true) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key: "", url: null, failed: false });
  const key = `${returnId}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    fetchReturnFile(returnId, fileId)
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
  }, [returnId, fileId, key, enabled]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, loading: enabled && !(mine && (state.url || state.failed)) };
}
