import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ItemStatus } from "./planApproval";

/** Project Tracking for the Operation Head / CMD (backend costing/approverTracking.service.ts). Latest plan version only; rupees. */
export interface TrackCounts { approved: number; waiting: number; rejected: number }
/** Suspense Operations gave an in-house person. Balance = issued - settled (bills accepted) - returned = still in hand. */
export interface TrackMoney { allocated: number; issued: number; settled: number; returned: number; balance: number }
/** Recce bills: approved = accepted by Operations (settling / settled). */
export interface TrackBills { count: number; submitted: number; approved: number; pending: number; rejected: number }
export interface TrackProgress { shops: number; done: number; approved: number; rework: number; pending: number }

export interface TrackLine {
  key: string; kind: "IN_HOUSE" | "VENDOR"; legName: string; id: string; name: string;
  shops: number; amount: number; status: ItemStatus; siteIds: string[]; progress: TrackProgress;
}
export interface TrackProject {
  projectId: string; code: string; client: string | null; campaign: string | null; projectStatus: string; targetDate: string | null;
  versionNo: number; submittedAt: string; submittedBy: string | null; editing: boolean;
  shops: number; inHouseShops: number; vendorShops: number; total: number; inHouse: number; vendor: number; approvedAmount: number;
  people: number; vendors: number; inHouseCounts: TrackCounts; vendorCounts: TrackCounts; progress: TrackProgress; suspense: TrackMoney; bills: TrackBills;
}
export interface TrackProjectDetail extends TrackProject {
  lines: TrackLine[];
  staff: { id: string; name: string; suspense: TrackMoney; bills: TrackBills }[];
}
export interface TrackRef { projectId: string; code: string; client: string | null; legName: string; shops: number; amount: number; status: ItemStatus; progress: TrackProgress }
export interface TrackVendor { id: string; name: string; projects: number; shops: number; amount: number; approvedAmount: number; counts: TrackCounts; progress: TrackProgress; list: TrackRef[] }
export interface TrackPerson extends Omit<TrackVendor, "list"> {
  suspense: TrackMoney; bills: TrackBills;
  /** suspense / bills are on the first line of each project only (null on the others). */
  list: (TrackRef & { suspense: TrackMoney | null; bills: TrackBills | null })[];
}
export interface TrackOverview {
  kpi: Omit<TrackProject, "projectId" | "code" | "client" | "campaign" | "projectStatus" | "targetDate" | "versionNo" | "submittedAt" | "submittedBy" | "editing" | "people" | "vendors"> & { projects: number };
  projects: TrackProject[];
  vendors: TrackVendor[];
  people: TrackPerson[];
}

export const useTrackingOverview = () =>
  useQuery({ queryKey: ["approver-tracking"], queryFn: () => api<TrackOverview>("/approver-tracking"), refetchInterval: 120_000, placeholderData: keepPreviousData });
export const useTrackingProject = (projectId: string) =>
  useQuery({ queryKey: ["approver-tracking", projectId], queryFn: () => api<TrackProjectDetail>(`/approver-tracking/projects/${projectId}`), enabled: !!projectId });
