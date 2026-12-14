import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, apiBlob, saveBlob } from "@/lib/api";
import type { ItemChange, ItemStatus } from "./planApproval";

/** Project Tracking for the Signage Head / CMD (backend costing/approverTracking.service.ts). Latest plan version only; rupees. */
/** waiting = head (waiting for Signage Head) + cmd (waiting for CMD). */
export interface TrackCounts { approved: number; waiting: number; rejected: number; head: number; cmd: number }
/** Suspense Operations gave an in-house person. Balance = issued - settled (bills accepted) - returned = still in hand. */
export interface TrackMoney { allocated: number; issued: number; settled: number; returned: number; balance: number }
/** Recce bills: approved = accepted by Operations (settling / settled). */
export interface TrackBills { count: number; submitted: number; approved: number; pending: number; rejected: number }
export interface TrackProgress { shops: number; done: number; approved: number; rework: number; pending: number }
export interface TrackDecision {
  stage: "HEAD" | "CMD"; decision: "APPROVED" | "REJECTED" | "VENDOR_CHANGED"; byName: string | null; at: string; comment: string | null;
  fromVendorName: string | null; toVendorName: string | null; suggestedVendorName: string | null;
}
export interface TrackTrip { start: string | null; end: string | null; days: number; nights: number; km: number; travel: number; food: number; stay: number; local: number; other: number }

export interface TrackLine {
  key: string; kind: "IN_HOUSE" | "VENDOR"; legName: string; id: string; name: string;
  shops: number; amount: number; status: ItemStatus; siteIds: string[]; progress: TrackProgress;
  change: ItemChange; carriedFrom: number | null; needsCmd: boolean; trip: TrackTrip; decisions: TrackDecision[];
}
export interface TrackProject {
  projectId: string; code: string; client: string | null; campaign: string | null; projectStatus: string; targetDate: string | null;
  /** List columns (2026-12-14). */
  startDate: string | null; orderNo: string | null; csPerson: string | null; opsPerson: string | null;
  versionNo: number; submittedAt: string; submittedBy: string | null; editing: boolean;
  reason: string | null; justification: string | null; mode: string | null; areas: string[]; lastActivity: string;
  shops: number; inHouseShops: number; vendorShops: number; total: number; inHouse: number; vendor: number; approvedAmount: number;
  people: number; vendors: number; inHouseCounts: TrackCounts; vendorCounts: TrackCounts; progress: TrackProgress; suspense: TrackMoney; bills: TrackBills;
}
export interface TrackProjectDetail extends TrackProject {
  lines: TrackLine[];
  staff: { id: string; name: string; suspense: TrackMoney; bills: TrackBills }[];
}
export interface TrackRef { projectId: string; code: string; client: string | null; legName: string; shops: number; amount: number; status: ItemStatus; progress: TrackProgress; decisions: TrackDecision[] }
export interface TrackVendor { id: string; name: string; projects: number; shops: number; amount: number; approvedAmount: number; counts: TrackCounts; progress: TrackProgress; list: TrackRef[] }
export interface TrackPerson extends Omit<TrackVendor, "list"> {
  suspense: TrackMoney; bills: TrackBills;
  /** suspense / bills are on the first line of each project only (null on the others). */
  list: (TrackRef & { suspense: TrackMoney | null; bills: TrackBills | null })[];
}
export interface TrackOverview {
  kpi: { projects: number; shops: number; inHouseShops: number; vendorShops: number; total: number; inHouse: number; vendor: number; approvedAmount: number; inHouseCounts: TrackCounts; vendorCounts: TrackCounts; progress: TrackProgress; suspense: TrackMoney; bills: TrackBills };
  projects: TrackProject[];
  vendors: TrackVendor[];
  people: TrackPerson[];
}

/** Shops, Money & bills and Activity tabs of one project. */
export interface TrackRecords {
  shops: { id: string; siteId: string; reports: TrackReport[]; status: string; channel: "VENDOR" | "IN_HOUSE" | null; assignee: string | null; version: number; submittedAt: string | null; approvedAt: string | null; units: number }[];
  bills: { id: string; billNo: string; userId: string; person: string | null; status: "PENDING" | "REJECTED" | "SETTLING" | "SETTLED"; amount: number; versions: number; description: string; files: number; submittedAt: string; approvedBy: string | null; approvedAt: string | null; rejectedBy: string | null; rejectedAt: string | null; rejectionReason: string | null; settledAt: string | null }[];
  suspense: { id: string; userId: string; person: string | null; area: string | null; shops: number; status: "PENDING_ISSUE" | "ISSUED" | "SETTLED" | "CANCELLED"; estimated: number; allocated: number; issued: number; settled: number; returned: number; balance: number; remarks: string | null; history: { at: string; action: string; by: string | null; note: string | null }[] }[];
  activity: { id: string; at: string; user: string | null; role: string | null; action: string; entity: string; reason: string | null }[];
}

export const useTrackingOverview = () =>
  useQuery({ queryKey: ["approver-tracking"], queryFn: () => api<TrackOverview>("/approver-tracking"), refetchInterval: 120_000, placeholderData: keepPreviousData });
export const useTrackingProject = (projectId: string) =>
  useQuery({ queryKey: ["approver-tracking", projectId], queryFn: () => api<TrackProjectDetail>(`/approver-tracking/projects/${projectId}`), enabled: !!projectId });
/** Loaded only when the Shops, Money & bills or Activity tab opens. */
/** Mind map (2026-12-14): Client Servicing side, project dates / people, phone holders, cash returns, allowance mails. */
export interface TrackContact { name: string; designation: string | null; phone: string | null; email: string | null; isPrimary: boolean }
export interface TrackFlow {
  project: {
    id: string; code: string; name: string; campaign: string | null; status: string; statusReason: string | null; estimationCode: string | null; shops: number; origin: string | null;
    createdAt: string | null; createdBy: string | null; operations: string | null; assignedAt: string | null; assignedBy: string | null;
    plannedStart: string | null; plannedEnd: string | null; actualStart: string | null; planStatus: string | null;
  };
  order: null | {
    orderNo: string; createdAt: string | null; createdBy: string | null;
    client: { name: string | null; clientId: string | null; email: string | null; phone: string | null; address: string } | null;
    handoverType: "ASO" | "SHOP_DETAILS" | "SHOP_MEASUREMENT" | null; contacts: TrackContact[]; poc: TrackContact[];
    shopList: { file: string | null; total: number | null }; documents: number; messages: number; handoverDoneAt: string | null; handoverDoneBy: string | null;
    rateCard: { required: boolean; choice: "INCLUDED" | "SKIPPED" | null; revision: number | null; doneAt: string | null; doneBy: string | null };
    emails: { kind: string; requestId: string | null; status: string; error: string | null; subject: string | null; to: string[]; cc: string[]; at: string | null; rateCard: number | null; attachments: string[] }[];
    codes: { projectCode: string | null; estimationCode: string | null; clientId: string | null; savedAt: string | null; savedBy: string | null };
    assign: { to: string | null; by: string | null; at: string | null; note: string | null };
  };
  mobile: { userId: string; name: string | null; channel: "IN_HOUSE" | "VENDOR" | null; vendorId: string | null; shops: number; firstAt: string | null; lastAt: string | null }[];
  unassigned: number;
  returns: { id: string; userId: string; person: string | null; status: "PENDING" | "REJECTED" | "POSTING" | "RETURNED"; amount: number; submittedAt: string | null; approvedAt: string | null; rejectionReason: string | null }[];
  allowances: { id: string; requestId: string; userId: string; person: string | null; amount: number; status: "SENT" | "FAILED"; source: "MANUAL" | "CMD_APPROVAL"; rows: { from: string; to: string; description: string; days: number; perDay: number; amount: number }[]; sentAt: string | null; error: string | null }[];
}
export const useTrackingFlow = (projectId: string) =>
  useQuery({ queryKey: ["approver-tracking", projectId, "flow"], queryFn: () => api<TrackFlow>(`/approver-tracking/projects/${projectId}/flow`), enabled: !!projectId, staleTime: 60_000 });

export const useTrackingRecords = (projectId: string, enabled: boolean) =>
  useQuery({ queryKey: ["approver-tracking", projectId, "records"], queryFn: () => api<TrackRecords>(`/approver-tracking/projects/${projectId}/records`), enabled: enabled && !!projectId, staleTime: 60_000 });

/** A shop's final report PDF (built on the recce phone), one per version / scope / language. */
export interface TrackReport { id: string; versionNo: number; scope: string; lang: string; size: number; at: string | null }

/** The project's rate card from Client Servicing's Rate Card step (INCLUDED = sent to Operations with the request email). */
export interface TrackRateCard {
  state: "READY" | "SKIPPED" | "NONE"; required: boolean; choice: "INCLUDED" | "SKIPPED" | null; doneAt: string | null;
  includedRevision: number | null; latestRevision: number | null;
  revisions: {
    revision: number; label: string; quotationRef: string; clientName: string; clientAddress: string | null;
    contact: { name?: string | null; designation?: string | null; phone?: string | null; email?: string | null } | null;
    quotationDate: string; subject: string; createdAt: string | null; terms: string | null; hasPdf: boolean;
    items: { particulars: string; specifications: string | null; unit: string; masterRate: number | null; quotedRate: number; overrideReason: string | null }[];
    changes: { field: string | null; oldValue: unknown; newValue: unknown; changeType: "ADDED" | "UPDATED" | "REMOVED" | null; reason: string | null }[];
  }[];
}
export const useTrackingRateCard = (projectId: string, enabled: boolean) =>
  useQuery({ queryKey: ["approver-tracking", projectId, "rate-card"], queryFn: () => api<TrackRateCard>(`/approver-tracking/projects/${projectId}/rate-card`), enabled: enabled && !!projectId, staleTime: 60_000 });

const B = "/approver-tracking/projects";
/** Opens a private PDF in a new tab (`download`: saves it). The bytes come through the API with the login; no public link. */
async function openPdf(path: string, name: string, download?: boolean) {
  // Open the tab before the request, or the browser blocks it as a popup.
  const tab = download ? null : window.open("", "_blank");
  try {
    const { blob, fileName } = await apiBlob(`${path}?disposition=${download ? "attachment" : "inline"}`);
    if (!tab) return saveBlob(blob, fileName ?? name);
    tab.location.href = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
  } catch (e) {
    tab?.close();
    throw e;
  }
}
export const openRateCardPdf = (projectId: string, revision: number, label: string, download?: boolean) =>
  openPdf(`${B}/${projectId}/rate-card/${revision}/pdf`, `rate-card-${label}.pdf`, download);
export const openShopReport = (projectId: string, submissionId: string, r: TrackReport, download?: boolean) =>
  openPdf(`${B}/${projectId}/reports/${submissionId}/${r.id}`, `report_V${r.versionNo}_${r.lang}.pdf`, download);
/** The Recce Tracking PDF of the whole project (all shops, front photo). */
export async function downloadRecceReport(projectId: string, code: string) {
  const { blob, fileName } = await apiBlob(`${B}/${projectId}/export/pdf`);
  saveBlob(blob, fileName ?? `${code}_Recce_Report.pdf`);
}
