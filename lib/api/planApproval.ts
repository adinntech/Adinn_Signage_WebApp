import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ApprovalPolicy } from "./inhouseApproval";

/** Recce plan approval by the Operation Head / CMD: one version per "Send for Approval" (backend costing/planApproval.service.ts). */
export type ItemStatus = "PENDING_HEAD" | "PENDING_CMD" | "APPROVED" | "REJECTED";
export type ItemChange = "NEW" | "CHANGED" | "SAME";

export interface PlanDecision {
  stage: "HEAD" | "CMD";
  decision: "APPROVED" | "REJECTED" | "VENDOR_CHANGED";
  by: string;
  byName?: string | null;
  at: string;
  comment?: string | null;
  fromVendorName?: string | null;
  toVendorName?: string | null;
  suggestedVendor?: string | null;
  suggestedVendorName?: string | null;
  /** 2026-12-16: in-house person suggested by the Head on a rejection. */
  suggestedUser?: string | null;
  suggestedUserName?: string | null;
}
export interface PlanItem {
  key: string;
  kind: "IN_HOUSE" | "VENDOR";
  legKey: string;
  legName?: string | null;
  employee: string | null;
  employeeName?: string | null;
  vendor: string | null;
  vendorName?: string | null;
  siteIds: string[];
  shops: number;
  tripStart?: string | null;
  tripEnd?: string | null;
  days: number;
  nights: number;
  routeKm: number;
  travel: number;
  food: number;
  stay: number;
  local: number;
  other: number;
  amount: number;
  needsCmd: boolean;
  status: ItemStatus;
  change: ItemChange;
  carriedFrom?: number | null;
  fingerprint: string;
  decisions: PlanDecision[];
  /** Latest version only: shops of this line already on the phone. */
  onPhone: number | null;
  /** 2026-12-15: a merged line (own shops + a rejected share added), the add-on line of an approved person, a share the Head gave away. */
  parts?: { kind: "ORIGINAL" | "EXTRA"; siteIds: string[]; shops: number; amount: number; releaseAmount?: number | null; fromKey?: string | null; fromName?: string | null }[] | null;
  /** In-house first release (less than the amount); the balance goes after the first part's bills are approved. */
  releaseAmount?: number | null;
  addOnTo?: string | null;
  addOnFrom?: string | null;
  addOnFromName?: string | null;
  givenTo?: string | null;
  givenToName?: string | null;
}
export interface PlanVersionView {
  id: string;
  versionNo: number;
  status: "OPEN" | "SUPERSEDED";
  reason: string | null;
  justification: string | null;
  submittedBy: string | null;
  submittedAt: string;
  policy: { limit: number; mode: string } | null;
  removed: { key: string; label: string }[];
  totals: { amount: number; inHouse: number; vendor: number; shops: number; approved: number; pending: number; rejected: number };
  items: PlanItem[];
}
export interface ApprovalView {
  plan: { status: string; approvalFlow: "HEAD" | null; assignedAt: string | null; /** 2026-12-21: new shop slots Operations is adding (not sent yet). */ newSlots?: { slot: number; areas: number; shops: number }[] } | null;
  policy: ApprovalPolicy;
  versions: PlanVersionView[];
}
export interface VendorLoad {
  id: string;
  name: string;
  district: string | null;
  mobile: string | null;
  ratePerShop: number | null;
  basedHere: boolean;
  workingHere: string[];
  projects: number;
  activeProjects: number;
  shops: number;
  /** Submitted from the phone (completed). */
  submitted: number;
  /** Approved by Operations in Recce Review. */
  approved: number;
  /** Given but not submitted yet. */
  pending: number;
  list: { projectId: string; code: string; /** Client (company) name. */ client?: string | null; campaign: string | null; status: string; shops: number; submitted: number; approved: number; pending: number; districts: string[]; thisProject: boolean }[];
}

/** An in-house recce person and their work. completed = submitted from the mobile app (SUBMITTED / UNDER_REVIEW / APPROVED). */
export interface StaffLoad {
  id: string;
  name: string;
  employeeId: string | null;
  phone: string | null;
  activeProjects: number;
  openShops: number;
  completed: number;
  /** Shops Operations approved in Recce Review. */
  approved: number;
  rework: number;
  lastSubmitAt: string | null;
  workedHere: string[];
  suspense: Suspense;
  list: { projectId: string; code: string; /** Client (company) name. */ client?: string | null; campaign: string | null; status: string; shops: number; completed: number; approved: number; rework: number; open: number; districts: string[]; thisProject: boolean; suspense: Suspense }[];
}
/** Trip cash in rupees. Balance = issued - settled (bills accepted) - returned = what the person still holds. */
export interface Suspense { issued: number; settled: number; returned: number; balance: number }

export const STATUS_LOOK: Record<ItemStatus, { label: string; tone: "warning" | "info" | "success" | "danger" }> = {
  PENDING_HEAD: { label: "Waiting for Operation Head", tone: "warning" },
  PENDING_CMD: { label: "Waiting for CMD", tone: "info" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
};
export const CHANGE_LABEL: Record<ItemChange, string> = { NEW: "New", CHANGED: "Changed", SAME: "Same" };

// Under the cost plan key, so every plan mutation (save, submit, assign) refreshes it too.
const akey = (pid: string) => ["cost", pid, "approval"] as const;
export const useApproval = (pid: string, enabled = true) => useQuery({ queryKey: akey(pid), queryFn: () => api<ApprovalView>(`/projects/${pid}/cost/approval`), enabled: enabled && !!pid });
export const useVendorWorkload = (pid: string, enabled = true) =>
  useQuery({ queryKey: ["cost", pid, "vendor-workload"], queryFn: () => api<VendorLoad[]>(`/projects/${pid}/cost/vendor-workload`), enabled: enabled && !!pid, staleTime: 60_000 });

export const useInhouseWorkload = (pid: string, enabled = true) =>
  useQuery({ queryKey: ["cost", pid, "inhouse-workload"], queryFn: () => api<StaffLoad[]>(`/projects/${pid}/cost/inhouse-workload`), enabled: enabled && !!pid, staleTime: 60_000 });

export type HeadDecisionBody = { itemKey: string; versionNo: number; fingerprint: string; decision: "APPROVE" | "REJECT" | "CHANGE_VENDOR"; comment?: string; vendorId?: string; suggestedVendorId?: string; giveToUserId?: string; suggestedUserId?: string; release?: number };
export type CmdDecisionBody = { itemKey: string; versionNo: number; fingerprint: string; decision: "APPROVE" | "REJECT"; comment?: string };
/** CMD approval of in-house people (2026-12-12): the allowance mail sent to Accounts by itself. */
export interface AllowanceMail { sent: number; people: string[]; missingBank: string[]; error?: string }
/** The toast line for it (empty when nothing was mailed). */
export const allowanceNote = (m?: AllowanceMail | null) =>
  !m ? "" : m.error ? ` · allowance mail failed: ${m.error}` : ` · allowance mail sent to Accounts (${m.people.join(", ")})${m.missingBank.length ? `; bank details missing for ${m.missingBank.join(", ")}` : ""}`;
function useDecision<B>(pid: string, stage: "head" | "cmd") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: B) => api<ApprovalView & { allowanceMail?: AllowanceMail | null }>(`/projects/${pid}/cost/approval/${stage}`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: (data) => {
      qc.setQueryData(akey(pid), data);
      qc.invalidateQueries({ queryKey: ["cost", pid] });
      qc.invalidateQueries({ queryKey: ["plan-approvals"] });
    },
  });
}
export const useHeadDecision = (pid: string) => useDecision<HeadDecisionBody>(pid, "head");
export const useCmdDecision = (pid: string) => useDecision<CmdDecisionBody>(pid, "cmd");

/** Bulk approve (2026-12-10): several ticked lines at once. Lines decided meanwhile come back in `skipped`. */
export type BulkBody = { versionNo: number; items: { itemKey: string; fingerprint: string; release?: number }[]; comment?: string };
export interface BulkResult { approved: number; skipped: { itemKey: string; reason: string }[]; view: ApprovalView; allowanceMail?: AllowanceMail | null }
export function useBulkApprove(pid: string, stage: "head" | "cmd") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: BulkBody) => api<BulkResult>(`/projects/${pid}/cost/approval/${stage}/bulk`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: (data) => {
      qc.setQueryData(akey(pid), data.view);
      qc.invalidateQueries({ queryKey: ["cost", pid] });
      qc.invalidateQueries({ queryKey: ["plan-approvals"] });
    },
  });
}

// ---------- Approver queues (Operation Head / CMD, every project) ----------
export type QueueTab = "pending" | "cmd" | "approved" | "rejected";
export interface QueueRow {
  projectId: string;
  code: string;
  campaign: string | null;
  client: string | null;
  projectStatus: string;
  targetDate: string | null;
  versionNo: number;
  submittedBy: string | null;
  submittedAt: string;
  /** Operations is changing the plan: decisions wait for the next version. */
  editing: boolean;
  people: number;
  vendors: number;
  shops: number;
  total: number;
  inHouse: number;
  vendor: number;
  waitingAmount: number;
  overLimit: number;
  counts: { pendingHead: number; pendingCmd: number; approved: number; rejected: number };
}
export interface ApprovalSummary {
  projects: Record<QueueTab, number>;
  lines: { pendingHead: number; pendingCmd: number; approved: number; rejected: number };
  amounts: { pendingHead: number; pendingCmd: number; approved: number };
}
/** Queue filters (2026-12-10): search, line type, district, staff / vendor name, date sent (YYYY-MM-DD). */
export interface QueueFilter { q?: string; type?: "IN_HOUSE" | "VENDOR"; district?: string; who?: string; from?: string; to?: string }
export const useApprovalQueue = (tab: QueueTab, f: QueueFilter = {}) => {
  const p = new URLSearchParams({ tab });
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  return useQuery({ queryKey: ["plan-approvals", tab, p.toString()], queryFn: () => api<QueueRow[]>(`/plan-approvals?${p.toString()}`), refetchInterval: 60_000, placeholderData: keepPreviousData });
};
export const useApprovalSummary = (enabled = true) => useQuery({ queryKey: ["plan-approvals", "summary"], queryFn: () => api<ApprovalSummary>("/plan-approvals/summary"), refetchInterval: 60_000, enabled });
