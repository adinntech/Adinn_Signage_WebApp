import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob } from "@/lib/api";
import { qs } from "./common";

/**
 * Petrol Claim (odometer cross-verification) on /recce-tracking. NOT a payment: the web only shows the backend's figures and
 * records an evidence decision. Existing Recce Engine and suspense numbers are never touched.
 */
const KEY = "petrol-claims";

export type PetrolMode = "BIKE" | "PUBLIC_TRANSPORT" | "BOTH" | "WITH_BIKE" | "WITHOUT_BIKE";
export type PetrolState = "TRAVEL_IN_PROGRESS" | "RETURN_TRAVEL_PENDING" | "TRAVEL_COMPLETED";
export type PetrolStatus = "INCOMPLETE_TRAVEL" | "PENDING_VERIFICATION" | "VERIFIED" | "CORRECTION_REQUIRED" | "REJECTED" | "NOT_APPLICABLE";
export type PetrolSide = "START" | "END" | "BOTH";
export type PetrolApprovalStage = "HEAD" | "CMD" | "APPROVED";

export interface PetrolEvidence {
  photo: { id: string; name: string; mimeType: string; size: number };
  km: number;
  capturedAt: string;
  receivedAt: string;
  gps: { lat: number; lng: number; accuracy: number | null; provider: string | null; fixAt: string | null; mock: boolean | null } | null;
  flags: string[];
}

export interface PetrolJourney {
  id: string;
  seq: number;
  kind: "PROJECT" | "RETURN";
  status: "ACTIVE" | "CLOSED" | "INCOMPLETE";
  sessionId: string | null;
  start: PetrolEvidence | null;
  end: PetrolEvidence | null;
  distanceKm: number | null;
  ratePerKm: number | null;
  amount: number | null;
  flags: string[];
  closedBy: string | null;
  history: { side: string; replacedAt: string; evidence: PetrolEvidence }[];
  /** 2026-12-24: the approved batch this journey belongs to (null = in the claim now). */
  batch?: number | null;
}

/** 2026-12-24: one CMD-approved batch of journeys and how it was paid. */
export interface PetrolBatch {
  no: number;
  journeys: number[];
  claimed: number;
  approved: number;
  cmdAt: string | null;
  settlement: { fromCash: number; fromPendingRelease: number; pendingReleaseDone: boolean; overflow: number; overflowPaidAt: string | null };
}

export interface PetrolClaim {
  id: string;
  projectId: string;
  employee: { id: string; name: string | null };
  mode: PetrolMode | string;
  sessions: { sessionId: string; mode: string; startedAt: string }[];
  state: PetrolState;
  returnTravel: { declared: boolean; closed: boolean; noFurther: boolean; declaredAt: string | null; closedAt: string | null };
  status: PetrolStatus;
  evidenceVersion: number;
  rev: number;
  /** 2026-12-24 batches: every journey (approved batches too); totals = the claim now. */
  allTotals?: { distanceKm: number; amount: number };
  batches?: PetrolBatch[];
  totals: { distanceKm: number; amount: number; closedJourneys: number; openJourneys: number; incompleteJourneys: number; provisional: boolean };
  rate: { perKm: number };
  engine: { amount: number | null; routeKm: number | null; source: string | null; versionNo: number | null } | null;
  difference: number | null;
  review: {
    status: string | null;
    by: string | null;
    role: string | null;
    at: string | null;
    remarks: string | null;
    verifiedAmount: number | null;
    /** 2026-12-24 part approval: odometer amount − approved amount (null = nothing cut). */
    cutAmount?: number | null;
    verifiedEvidenceVersion: number | null;
    correction: { journeyId: string; side: PetrolSide; reason: string } | null;
    /** Phase 9: distance decision kept at Verify (odometer as recorded, the approved figure and its reason, GPS snapshot of that moment). */
    distance?: { odometerKm: number; approvedKm: number; reason: string | null; gps: PetrolGpsDistance | null; at: string } | null;
  } | null;
  /** Phase 9 (detail only): GPS distance figures of this person's sessions; read only, never billing. */
  gpsDistance?: PetrolGpsDistance | null;
  /** 2026-12-23: Operations verify -> Operation Head -> CMD (final). stage null = not in the chain. */
  approval?: {
    stage: PetrolApprovalStage | null;
    head: { by: string | null; at: string; remarks: string | null } | null;
    cmd: { by: string | null; at: string; remarks: string | null } | null;
    rejectedStage: "HEAD" | "CMD" | null;
    /** 2026-12-24 (Stage E): how the CMD-approved amount is paid; null before CMD. */
    settlement?: { fromCash: number; fromPendingRelease: number; pendingReleaseDone: boolean; overflow: number; overflowPaidAt: string | null } | null;
  };
  journeys: PetrolJourney[];
  history?: { at: string; action: string; by: string | null; role: string | null; journeyId: string | null; reason: string | null; evidenceVersion: number | null; amount: number | null; fromAmount?: number | null }[];
}

export interface PetrolClaimList {
  projectId: string;
  ratePerKm: number;
  summary: {
    engineAmount: number | null;
    engineUnavailable: number;
    odometerDistanceKm: number;
    odometerAmount: number;
    difference: number | null;
    comparableEmployees: number;
    approval?: Record<PetrolApprovalStage, { count: number; amount: number }>;
    settlement?: { fromAllocation: number; overflowWaiting: number; overflowPaid: number };
    counts: { pendingVerification: number; verified: number; correctionRequired: number; rejected: number; incompleteTravel: number };
  };
  rows: PetrolClaim[];
}

export interface PetrolFilter {
  userId?: string;
  mode?: PetrolMode | "";
  status?: PetrolStatus | "";
  from?: string;
  to?: string;
  stage?: PetrolApprovalStage | "";
}

export function usePetrolClaims(projectId: string | null, f: PetrolFilter, enabled = true) {
  return useQuery({
    queryKey: [KEY, projectId, f],
    queryFn: () => api<PetrolClaimList>(`/cost/petrol-claims${qs({ projectId, ...f })}`),
    enabled: !!projectId && enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** 2026-12-24: projects with petrol claims waiting for the logged-in Operation Head / CMD (Recce Bills page). */
export interface ApproverPetrolProject { projectId: string; code: string; name: string | null; client: string | null; count: number; amount: number; people: string[] }
export function useApproverPetrolProjects(enabled = true) {
  return useQuery({
    queryKey: [KEY, "approver-projects"],
    queryFn: () => api<ApproverPetrolProject[]>("/cost/petrol-claims/approvals"),
    enabled,
    refetchInterval: 60_000,
  });
}

export function usePetrolClaim(id: string | null) {
  return useQuery({
    queryKey: [KEY, "detail", id],
    queryFn: () => api<PetrolClaim>(`/cost/petrol-claims/${id}`),
    enabled: !!id,
    refetchInterval: 60_000,
  });
}

function usePetrolAction<T extends { id: string }>(path: string, body: (b: T) => Record<string, unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: T) => api<PetrolClaim>(`/cost/petrol-claims/${b.id}/${path}`, { method: "POST", body: JSON.stringify(body(b)) }),
    // Always refetch (also after a 409 STALE_TRAVEL_RECORD); never patched locally.
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export const useVerifyPetrol = () =>
  usePetrolAction("verify", (b: { id: string; expectedRev: number; remarks?: string; amount?: number; reason?: string; approvedDistanceKm?: number; distanceReason?: string }) => ({ expectedRev: b.expectedRev, ...(b.remarks ? { remarks: b.remarks } : {}), ...(b.amount != null ? { amount: b.amount, reason: b.reason } : {}), ...(b.approvedDistanceKm != null ? { approvedDistanceKm: b.approvedDistanceKm, distanceReason: b.distanceReason } : {}) }));
export const useRequestPetrolCorrection = () =>
  usePetrolAction("request-correction", (b: { id: string; expectedRev: number; reason: string; journeyId: string; side: PetrolSide }) => ({ expectedRev: b.expectedRev, reason: b.reason, journeyId: b.journeyId, side: b.side }));
export const useRejectPetrol = () =>
  usePetrolAction("reject", (b: { id: string; expectedRev: number; reason: string }) => ({ expectedRev: b.expectedRev, reason: b.reason }));

/** 2026-12-23: Operation Head / CMD decision (the backend takes the stage from the login). */
export const useApproverApprovePetrol = () =>
  usePetrolAction("approver-approve", (b: { id: string; expectedRev: number; remarks?: string; amount?: number; reason?: string }) => ({ expectedRev: b.expectedRev, ...(b.remarks ? { remarks: b.remarks } : {}), ...(b.amount != null ? { amount: b.amount, reason: b.reason } : {}) }));
export const useApproverRejectPetrol = () =>
  usePetrolAction("approver-reject", (b: { id: string; expectedRev: number; reason: string }) => ({ expectedRev: b.expectedRev, reason: b.reason }));

export const fetchPetrolFile = (id: string, fileId: string) => apiBlob(`/cost/petrol-claims/${id}/files/${fileId}`);

/** Odometer photo through the authorised route; the object URL is revoked when the viewer closes / the photo changes. */
export function usePetrolFileUrl(id: string, fileId: string, enabled = true) {
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean; reason?: string }>({ key: "", url: null, failed: false });
  const key = `${id}/${fileId}`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let url: string | null = null;
    fetchPetrolFile(id, fileId)
      .then((r) => {
        if (!live) return;
        if (!r.blob.size || (r.blob.type && !r.blob.type.startsWith("image/"))) {
          setState({ key, url: null, failed: true, reason: "The stored file is empty or is not an image." });
          return;
        }
        url = URL.createObjectURL(r.blob);
        setState({ key, url, failed: false });
      })
      .catch((e: unknown) => {
        if (!live) return;
        const status = (e as { status?: number })?.status;
        const reason =
          status === 404 ? "The photo file is missing from storage."
          : status === 401 || status === 403 ? "You are not allowed to view this photo."
          : status === 0 ? "Could not reach the server."
          : "The photo could not be loaded.";
        setState({ key, url: null, failed: true, reason });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, fileId, key, enabled]);
  const mine = state.key === key;
  return { url: mine ? state.url : null, failed: mine && state.failed, reason: mine ? state.reason : undefined, loading: enabled && !(mine && (state.url || state.failed)) };
}

export interface PetrolGpsDistance { distanceVersion: number; sessions: number; rawGpsM: number; opsApprovedM: number; unverifiedGapM: number; unresolvedGaps: number; roadMatchedM: number | null; roadMatchedSessions: number }

