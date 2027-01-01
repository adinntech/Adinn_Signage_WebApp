import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiBlob, apiPage, saveBlob, type PageMeta } from "@/lib/api";
import { qs } from "./common";
import type { Decision, RecceStatus } from "./recceReview";
import type { ShopContactBlock } from "./shopContact";
import type { RefusalRow } from "./shopRefusal";

/**
 * Project Tracking (Client Servicing): allocation mind map, shop-wise progress and activity of one project. Reads the same shops
 * and recce submissions as Project Approval; shop review and decisions reuse `useApprovalWorkspace`, `useDecideItem`, `useDecide`.
 * Keys sit under "recce-review", so every review action refreshes these screens too.
 */
const KEY = "recce-review";
const B = "/recce-review";

export type TrackStatus = "NOT_ALLOCATED" | "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED" | "REWORK" | "REJECTED" | "COMPLETED";
export type Channel = "VENDOR" | "IN_HOUSE";

export interface Tally {
  assigned: number;
  completed: number;
  pending: number;
  rejected: number;
  percent: number;
}
export interface TrackMember extends Tally {
  /** Vendor id (VENDOR) or staff login id (IN_HOUSE); "none" = allocated without a vendor / person. */
  id: string;
  name: string;
  channel: Channel;
}
export interface ActivityEvent {
  id: string;
  type: string;
  label: string;
  actor: string;
  role: string;
  at: string;
  reason: string;
  version: number | null;
  siteId: string | null;
  siteCode: string | null;
  shopName: string | null;
  submissionId: string | null;
}
export interface TrackingOverview {
  project: { id: string; code: string; name: string; client: string | null; status: string; requirementType: string | null; district: string | null; startDate: string | null; createdAt: string | null; lastSubmittedAt: string | null };
  counts: {
    total: number;
    vendor: number;
    inhouse: number;
    notAllocated: number;
    vendors: number;
    staff: number;
    completed: number;
    pending: number;
    rejected: number;
    percent: { vendor: number; inhouse: number; completed: number; pending: number; rejected: number };
  };
  branches: { vendor: Tally; inhouse: Tally };
  vendors: TrackMember[];
  staff: TrackMember[];
  activity: ActivityEvent[];
}
export interface TrackShop {
  siteId: string;
  submissionId: string | null;
  siteCode: string;
  shopName: string | null;
  /** The dealer of the shop (shown on the shop tabs). */
  dealerName?: string | null;
  location: string | null;
  district: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  channel: Channel | null;
  memberId: string | null;
  team: string | null;
  allocatedAt: string | null;
  status: TrackStatus;
  recceStatus: RecceStatus | null;
  version: number;
  photoCount: number;
  units: number;
  expectedPhotos: number | null;
  submittedAt: string | null;
  cs: { decision: Decision; decidedAt: string | null } | null;
  ops: { decision: Decision; decidedAt: string | null } | null;
  /** Shop contact verification (newer servers; null when not allocated). */
  contact?: ShopContactBlock | null;
  /** Latest shop refusal (visit proof) of this shop, when one exists. */
  refusal?: RefusalRow | null;
  /** Newer servers: the latest refusal is approved (shown instead of the recce status). */
  refusalApproved?: boolean;
  /** 2026-12-22: board units: total / approved by Operations or CS / approved by the client. */
  boards?: { total: number; team: number; client: number; rework?: number; review?: number };
}
/** The shop's latest refusal is approved: the shop is resolved as refused, its recce status is not shown. */
export const isRefusalApproved = (s: Pick<TrackShop, "refusal" | "refusalApproved">) => s.refusalApproved === true || s.refusal?.status === "APPROVED";
export interface TrackShopFilters {
  channel?: "all" | Channel;
  vendor?: string;
  staff?: string;
  status?: "all" | TrackStatus | "REFUSAL_APPROVED";
  approval?: "all" | "PENDING" | "APPROVED" | "REJECTED";
  district?: string;
  q?: string;
  /** 2026-12-22: Approval view (Shop Details tab). */
  view?: "all" | "team" | "client";
  page: number;
  limit: number;
}
export interface TrackShops {
  items: TrackShop[];
  districts: string[];
  meta: PageMeta;
}

/** view (2026-12-22): Approval view; the mind map lists only shops with a team / client approved board (the counts stay on every shop). */
export const useTrackingOverview = (projectId: string | null, view: "all" | "team" | "client" = "all") =>
  useQuery({ queryKey: [KEY, "tracking", "overview", projectId, view], queryFn: () => api<TrackingOverview>(`${B}/tracking/projects/${projectId}${view !== "all" ? `?view=${view}` : ""}`), enabled: !!projectId, refetchInterval: 60_000 });
export const useTrackingShops = (projectId: string | null, f: TrackShopFilters, enabled = true) =>
  useQuery({ queryKey: [KEY, "tracking", "shops", projectId, f], queryFn: () => api<TrackShops>(`${B}/tracking/projects/${projectId}/shops${qs(f)}`), enabled: !!projectId && enabled, placeholderData: keepPreviousData });
export const useTrackingActivity = (projectId: string | null, page: number, enabled: boolean) =>
  useQuery({ queryKey: [KEY, "tracking", "activity", projectId, page], queryFn: () => apiPage<ActivityEvent>(`${B}/tracking/projects/${projectId}/activity${qs({ page, limit: 20 })}`), enabled: !!projectId && enabled, placeholderData: keepPreviousData });

/** Project Start / End work sessions of every person on the project (read only: the mobile app starts and ends them). */
export interface LifecycleSession {
  id: string;
  startedAt: string;
  startedBy: string | null;
  startGps: { lat: number; lng: number; accuracy: number; deviceTime: string | null; flags: string[] } | null;
  endedAt: string | null;
  endedBy: string | null;
  endKind: "END" | "COMPLETE_END" | "FORCE_END" | "AUTO_END" | null;
}
export interface PersonLifecycle {
  assignee: { id: string; name: string; role: string };
  channel: Channel;
  vendorName: string | null;
  lifecycle: "ACTIVE" | "REWORK_REQUIRED" | "COMPLETED";
  sessionState: "NOT_STARTED" | "IN_PROGRESS" | "ENDED";
  counts: { assigned: number; submitted: number; approved: number; pending: number; rework: number; unclaimed: number };
  startedAt: string | null;
  endedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  sessions: LifecycleSession[];
}
export const useProjectLifecycles = (projectId: string | null) =>
  useQuery({ queryKey: [KEY, "tracking", "lifecycle", projectId], queryFn: () => api<{ project: { id: string; code: string; name: string }; items: PersonLifecycle[] }>(`${B}/tracking/projects/${projectId}/lifecycle`), enabled: !!projectId, refetchInterval: 60_000 });

/** The report PDF of ONE unit of a board (its own size, installation, answers and front photo). `unitKey` empty = a board without units. */
export async function downloadUnitReport(projectId: string, projectCode: string, ref: { siteId: string; boardKey: string; unitKey: string | null }) {
  const { blob, fileName } = await apiBlob(`${B}/tracking/projects/${projectId}/export/unit-pdf${qs({ siteId: ref.siteId, boardKey: ref.boardKey, unitKey: ref.unitKey ?? "" })}`);
  saveBlob(blob, fileName ?? `${projectCode}_${ref.boardKey}_Report.pdf`);
}

/** Recce Tracking export: PDF (every shop), Excel / PPT (fully approved shops). Downloads the file the server builds. */
export type TrackExport = "pdf" | "excel" | "ppt-adinn" | "ppt-lisha";
/** team = boards approved by Operations / Client Servicing; client = boards the client approved, at the client's size. */
/** decided (2026-12-31, PPT only): boards the client approved or cancelled, each tagged CLIENT APPROVED / CLIENT CANCELLED. */
export type ExportScope = "team" | "client" | "decided";
export async function downloadTrackingExport(projectId: string, kind: TrackExport, code: string, scope: ExportScope = "team", client?: string | null) {
  const path = kind.startsWith("ppt") ? `ppt${qs({ template: kind.slice(4), scope })}` : `${kind}${qs({ scope })}`;
  const { blob, fileName } = await apiBlob(`${B}/tracking/projects/${projectId}/export/${path}`);
  if (kind === "pdf") return saveBlob(blob, fileName ?? `${code}_Recce_Report.pdf`);
  // Excel / PPT: always "CompanyName-ProjectCode" (eg "AKASH BAJAJ-84347438.xlsx").
  const base = [client?.trim(), code].filter(Boolean).join("-").replace(/[\\/:*?"<>|]+/g, "-");
  saveBlob(blob, `${base}.${kind === "excel" ? "xlsx" : "pptx"}`);
}

/* ------------------------------------------------ Client approval ------------------------------------------------ */

export type ClientStatus = "PENDING" | "APPROVED" | "REJECTED";
export interface BoardSize { width: number; height: number; unit: string }
export interface ClientEntry {
  no: number; action: "APPROVED" | "REJECTED" | "RESIZED" | "REVERTED"; status: ClientStatus;
  measurement?: BoardSize | null; sqft?: number | null; teamMeasurement?: BoardSize | null; reason?: string | null; reverted?: boolean;
  byName?: string | null; byRole?: string | null; at: string;
}
export interface ClientUnit {
  key: string; label: string; mediaType: string; boardName: string; side: string;
  team: BoardSize | null; teamSqft: number | null; status: ClientStatus; measurement: BoardSize | null; sqft: number | null; resized: boolean; history: ClientEntry[];
}
export interface ClientShop { siteId: string; code: string; name: string; district: string; team: string; channel: string; clientStatus: "PENDING" | "APPROVED" | "PARTLY" | "REJECTED"; units: ClientUnit[] }
export interface ClientBoards { counts: { boards: number; pending: number; approved: number; rejected: number; resized: number }; shops: ClientShop[] }
export interface ClientDecideBody { items: { siteId: string; key: string }[]; action: "APPROVE" | "REJECT" | "RESIZE"; reason?: string; width?: number; height?: number; unit?: string; sqft?: number }

export const useClientBoards = (projectId: string | null) =>
  useQuery({ queryKey: [KEY, "tracking", "client", projectId], queryFn: () => api<ClientBoards>(`${B}/tracking/projects/${projectId}/client`), enabled: !!projectId });
export function useClientDecide(projectId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (b: ClientDecideBody) => api(`${B}/tracking/projects/${projectId}/client/decide`, { method: "POST", body: JSON.stringify(b) }), onSuccess: () => qc.invalidateQueries({ queryKey: [KEY, "tracking", "client", projectId] }) });
}
export function useClientRevert(projectId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (b: { siteId: string; key: string; reason: string }) => api(`${B}/tracking/projects/${projectId}/client/revert`, { method: "POST", body: JSON.stringify(b) }), onSuccess: () => qc.invalidateQueries({ queryKey: [KEY, "tracking", "client", projectId] }) });
}
