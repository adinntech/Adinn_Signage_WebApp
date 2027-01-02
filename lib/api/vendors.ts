import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BankDetails } from "@/lib/api/bank";
import { api, apiBlob, apiPage, saveBlob } from "@/lib/api";
import { qs } from "./common";
import { newRequestKey } from "./sales";
import { formData, type FileRef } from "./files";

export type VendorType = "ONE_MAN" | "ORGANIZATION";
export type VendorStatus = "PENDING_KYC" | "ACTIVE" | "INACTIVE" | "BLACKLISTED";
export const VENDOR_TYPE_LABEL: Record<VendorType, string> = { ONE_MAN: "One-man / Freelancer", ORGANIZATION: "Organization" };
export const VENDOR_STATUS_LABEL: Record<VendorStatus, string> = { PENDING_KYC: "Pending KYC", ACTIVE: "Active", INACTIVE: "Inactive", BLACKLISTED: "Blacklisted" };
export const KYC_ITEMS = [
  { key: "pan", label: "PAN card" },
  { key: "gst", label: "GST certificate" },
  { key: "bank", label: "Cancelled cheque (bank proof)" },
  { key: "address", label: "Address proof" },
  { key: "aadhaar", label: "Aadhaar card" },
] as const;
export type KycKey = (typeof KYC_ITEMS)[number]["key"];
/** A scan can also be filed under "other": a document that was missed. It is not part of the checklist. */
export type KycDocKey = KycKey | "other";

/**
 * The documents that must be uploaded (the server applies the same rule). With the new form (`hasGst` set): PAN, cancelled
 * cheque, and the GST certificate for a GST vendor or the Aadhaar for one without GST. Older vendors: PAN and cancelled
 * cheque, plus GST for an organization. Address proof and other documents (the vendor agreement) are optional.
 */
export function requiredDocKeys(v: { type?: VendorType | undefined; hasGst?: boolean | null | undefined }): KycKey[] {
  if (v.hasGst === true) return ["pan", "gst", "bank"];
  if (v.hasGst === false) return ["pan", "aadhaar", "bank"];
  return v.type === "ORGANIZATION" ? ["pan", "gst", "bank"] : ["pan", "bank"];
}

/** State and district of a pincode (looked up by the backend). Runs only for a complete 6-digit pincode. */
export interface PincodeInfo { pincode: string; state: string; district: string; areas: string[]; /** Only the state is known; the person types the city. */ partial?: boolean }
type RegReply = { receivedAt?: string; at?: string; detectedVendorNo?: string };
/**
 * The newest reply from Accounts that carries a vendor ID and came AFTER the saved ID (a correction), or null.
 * "After" = the mail time OR the time it was read is later than the save: the mail's own clock can be a few seconds (or a
 * minute) behind the save even when the mail was sent after it. Used by the vendor list and the vendor ID dialog alike.
 */
export function correctionReply(
  reg: { vendorIdAt?: string; reply?: RegReply; replyHistory?: RegReply[] } | undefined,
  savedNo: string | undefined,
): { vendorNo: string } | null {
  if (!reg?.vendorIdAt || !savedNo) return null;
  const saved = new Date(reg.vendorIdAt).getTime();
  const t = (x?: string) => (x ? new Date(x).getTime() : 0);
  const rows = [...(reg.replyHistory ?? []), ...(reg.reply ? [reg.reply] : [])].filter((r) => r.detectedVendorNo);
  const newest = rows.sort((a, b) => Math.max(t(b.receivedAt), t(b.at)) - Math.max(t(a.receivedAt), t(a.at)))[0];
  if (!newest?.detectedVendorNo || newest.detectedVendorNo === savedNo) return null;
  return t(newest.receivedAt) > saved || t(newest.at) > saved ? { vendorNo: newest.detectedVendorNo } : null;
}

export const usePincode = (pin: string) =>
  useQuery({ queryKey: ["vendors", "pincode", pin], queryFn: () => api<PincodeInfo>(`/vendors/pincode/${pin}`), enabled: /^[1-9]\d{5}$/.test(pin), retry: false, staleTime: 3_600_000 });

/** A KYC scan stored for a vendor; `docType` is the checklist item it proves. */
export interface KycFile extends FileRef {
  docType: KycDocKey;
  uploadedAt?: string;
}

export interface Vendor {
  _id: string;
  code: string;
  name: string;
  type: VendorType;
  typeName?: string;
  contactPerson?: string;
  designation?: string;
  mobile: string;
  mobileAlt?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  aadhaar?: string;
  /** Registered with GST? Set by the new registration form; older vendors have no value. */
  hasGst?: boolean;
  address?: string;
  pincode?: string;
  state?: string;
  district?: string;
  serviceAreas?: string[];
  bank?: { accountName?: string; accountNo?: string; ifsc?: string };
  ratePerShop?: number;
  farRatePerShop?: number;
  skills?: string[];
  shopsPerDay?: number;
  availability?: "AVAILABLE" | "BUSY";
  /** Set when the vendor was registered from Zoho: only then is it listed in Vendor master with its cost. */
  zohoContactId?: string;
  registration?: { mailSentAt?: string; vendorIdAt?: string; draft?: { savedAt?: string }; reply?: { from: string; receivedAt?: string; detectedVendorNo?: string; status?: string; reason?: string; snippet?: string }; idHistory?: { at?: string; byName?: string; from?: string; to?: string }[]; replyHistory?: { from: string; receivedAt?: string; at?: string; snippet?: string; detectedVendorNo?: string; note?: string; status?: string; reason?: string }[] };
  createdBy?: { name?: string } | string | null;
  updatedBy?: { name?: string } | string | null;
  updatedAt?: string;
  status: VendorStatus;
  statusReason?: string;
  kyc?: Partial<Record<KycKey, boolean>> & { verifiedAt?: string };
  notes?: string;
  source?: "MANUAL" | "IMPORT" | "ZOHO";
  zohoVendorNo?: string;
  kycFiles?: KycFile[];
  allocatedShops?: number;
  createdAt: string;
}
export interface VendorInput {
  name: string;
  type: VendorType;
  typeName?: string;
  contactPerson?: string;
  designation?: string;
  mobile: string;
  mobileAlt?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  aadhaar?: string;
  hasGst?: boolean;
  /** The full registration form: the server then requires every detail. Not stored. */
  fullDetails?: boolean;
  address?: string;
  pincode?: string;
  state?: string;
  district?: string;
  serviceAreas?: string[];
  bank?: { accountName?: string; accountNo?: string; ifsc?: string };
  ratePerShop?: number;
  farRatePerShop?: number;
  skills?: string[];
  shopsPerDay?: number;
  availability?: "AVAILABLE" | "BUSY";
  notes?: string;
  zohoContactId?: string;
  zohoVendorNo?: string;
}
export interface VendorSummary { PENDING_KYC: number; ACTIVE: number; INACTIVE: number; BLACKLISTED: number; ALL: number; NEW: number; NEW_PENDING_KYC: number; NEW_ACTIVE: number }
export interface VendorListParams { page?: number; limit?: number; q?: string; status?: VendorStatus | ""; type?: VendorType | ""; sort?: string }

export interface ImportRowResult { row: number; name: string; ok: boolean; duplicate?: string; errors: { field: string; message: string }[] }
export interface ImportReport { fileName: string; total: number; valid: number; duplicates: number; errors: number; created: number; rows: ImportRowResult[] }

const key = ["vendors"] as const;

export function useVendors(params: VendorListParams) {
  return useQuery({
    queryKey: [...key, "list", params],
    queryFn: () => apiPage<Vendor>(`/vendors${qs(params)}`).then((r) => ({ ...r, summary: (r.meta as unknown as { summary: VendorSummary }).summary })),
    placeholderData: keepPreviousData,
  });
}
/** One vendor by id (opened from a notification link). */
export const useVendor = (id: string | undefined) => useQuery({ queryKey: [...key, "one", id], queryFn: () => api<Vendor>(`/vendors/${id}`), enabled: !!id });

export function useActiveVendors(enabled = true) {
  return useQuery({ queryKey: [...key, "active"], queryFn: () => api<Vendor[]>("/vendors/active"), enabled, staleTime: 30_000 });
}
function useVendorMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => { void qc.invalidateQueries({ queryKey: ["zoho"] }); return qc.invalidateQueries({ queryKey: key }); } });
}
export const useSaveVendor = () =>
  useVendorMutation(({ id, body }: { id?: string; body: Partial<VendorInput> }) =>
    id ? api<Vendor>(`/vendors/${id}`, { method: "PATCH", body: JSON.stringify(body) }) : api<Vendor>("/vendors", { method: "POST", body: JSON.stringify(body) }),
  );
export const useSetKyc = () => useVendorMutation(({ id, body }: { id: string; body: Partial<Record<KycKey, boolean>> }) => api<Vendor>(`/vendors/${id}/kyc`, { method: "PUT", body: JSON.stringify(body) }));
export const useSetVendorStatus = () =>
  useVendorMutation(({ id, status, reason }: { id: string; status: VendorStatus; reason?: string }) => api<Vendor>(`/vendors/${id}/status`, { method: "POST", body: JSON.stringify({ status, reason }) }));
export const useDeleteVendor = () => useVendorMutation((id: string) => api(`/vendors/${id}`, { method: "DELETE" }));
export const useImportVendors = () =>
  useVendorMutation(({ file, commit }: { file: File; commit: boolean }) => {
    const fd = new FormData();
    fd.append("file", file);
    return api<ImportReport>(`/vendors/import${qs({ commit: commit ? "true" : undefined })}`, { method: "POST", body: fd });
  });

/** What a Zoho Books vendor number resolves to: the registration form fields, and the vendor already holding it (if any). */
export interface ZohoVendorLookup {
  contactId: string;
  vendorNo?: string;
  vendor: Partial<Pick<VendorInput, "name" | "type" | "contactPerson" | "mobile" | "email" | "gstin" | "pan" | "address" | "district">> & { status: "ACTIVE" | "INACTIVE" };
  existing: { id: string; code: string; name: string; status: VendorStatus } | null;
}
/** Fetches one Zoho vendor by number. Runs only when the Fetch button is pressed, never while typing. */
export const useLookupZohoVendor = () =>
  useMutation({
    // A vendor number (typed) or a Zoho contact id (a row of the Zoho vendors list).
    mutationFn: (by: { vendorNo: string } | { contactId: string }) =>
      api<ZohoVendorLookup>("vendorNo" in by ? `/vendors/zoho/${by.vendorNo}` : `/vendors/zoho-directory/${by.contactId}/details`),
  });

/** A row of the stored copy of Zoho's vendor list. `vendor` is set only once Operations has registered it. */
export interface ZohoVendorRow {
  /** Payment account; null until added. */
  bank?: BankDetails | null;
  _id: string;
  zohoContactId: string;
  vendorNo?: string | null;
  name: string;
  email?: string | null;
  mobile?: string | null;
  gstin?: string | null;
  pan?: string | null;
  city?: string | null;
  address?: string | null;
  createdByName?: string | null;
  zohoCreatedAt?: string | null;
  zohoStatus: "active" | "inactive";
  vendor: { id: string; code: string; status: VendorStatus } | null;
  price: ZohoPrice;
}
/** Counts for the tiles. Zoho is read live and its list is not stored, so only vendors that got a cost (and registered ones) are counted. */
export interface ZohoDirectoryStatus {
  live: boolean;
  costed: number;
  registered: number;
  /** true when the backend lists only the Signage creditors unless told otherwise (ZOHO_SIGNAGE_CREDITORS_ONLY). */
  signageOnlyDefault: boolean;
  contactCode: string;
  /** Zoho's own counts for the chosen scope; counted page by page in the background, so null until `ready`. */
  zoho: { ready: boolean; counting: boolean; counted: number; error?: string; total: number | null; active: number | null; inactive: number | null };
}
export interface ZohoDirectoryParams { page?: number; limit?: number; q?: string; status?: "active" | "inactive" | ""; registered?: "yes" | "no" | ""; price?: "set" | "missing" | ""; signageOnly?: "true" | "false" | ""; /** comma separated cities */ cities?: string }

/** The cities found in the Zoho vendors' addresses (with the vendor count) and how far the addresses have been read from Zoho. */
export interface ZohoCityChoices { cities: { name: string; count: number }[]; sync: { running: boolean; done: number; total: number; signageTotal: number; signageLeft: number; error: string | null } }
export const useZohoVendorCities = () => useQuery({ queryKey: ["zoho", "directory-cities"], queryFn: () => api<ZohoCityChoices>("/vendors/zoho-directory/cities"), refetchInterval: (q) => (q.state.data?.sync.running ? 8000 : false) });
export function useStartZohoCitySync() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api("/vendors/zoho-directory/cities/sync", { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["zoho", "directory-cities"] }) });
}

/** The Zoho vendor list is read from Zoho Books on every call (nothing is stored); "price: set" is read from the stored vendors with a cost. */
export function useZohoDirectory(params: ZohoDirectoryParams, enabled = true) {
  return useQuery({ queryKey: ["zoho", "directory", params], queryFn: () => apiPage<ZohoVendorRow>(`/vendors/zoho-directory${qs(params)}`), placeholderData: keepPreviousData, enabled, refetchInterval: params.cities ? (q) => (((q.state.data?.meta as { syncing?: boolean } | undefined)?.syncing) ? 10000 : false) : params.price === "set" ? (q) => (q.state.data?.data.some((r) => r.price.approval?.status === "PENDING") ? 20000 : false) : false });
}
/** signageOnly: true / false picks which Zoho vendors are counted; left out, the backend's setting is used. Polls while Zoho is still being counted. */
export function useZohoDirectoryStatus(signageOnly?: boolean | null, count = false) {
  const p = `?${signageOnly == null ? "" : `signageOnly=${signageOnly}&`}count=${count}`;
  return useQuery({
    queryKey: ["zoho", "directory-status", signageOnly ?? "default", count],
    queryFn: () => api<ZohoDirectoryStatus>(`/vendors/zoho-directory/status${p}`),
    refetchInterval: (q) => { const z = q.state.data?.zoho; return count && z && !z.ready && !z.error ? 2500 : false; },
  });
}

/** A vendor type of the registration form; `rules` is the rule class it follows. */
export interface VendorTypeOption { _id: string; name: string; rules: VendorType; builtIn?: boolean }
export const useVendorTypes = () => useQuery({ queryKey: [...key, "types"], queryFn: () => api<VendorTypeOption[]>("/vendors/types"), staleTime: 60_000 });
export function useAddVendorType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name: string; rules: VendorType }) => api<VendorTypeOption>("/vendors/types", { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "types"] }),
  });
}

/** The registration request mail: defaults, the files that will be attached, and what was sent before. */
export interface RegistrationMailDraft {
  mail: { enabled: boolean; identities: string[] };
  vendorType: VendorType;
  hasGst: boolean | null;
  /** The documents the vendor must have before the mail can go. */
  required: KycKey[];
  /** Recipients from Admin panel > Mail settings. */
  groups: string[];
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  defaults: { subject: string; body: string };
  hasDraft: boolean;
  /** Required documents that are not uploaded yet (labels). */
  missing: string[];
  attachments: { fileId: string; name: string; size: number; docType: KycDocKey }[];
  registration: { mailSentAt?: string; vendorIdAt?: string; reply?: { from: string; receivedAt: string; snippet?: string; detectedVendorNo?: string; status?: string; reason?: string } } | null;
  zohoVendorNo: string | null;
  /** The mail being written: who first saved it and who saved it last. Null when there is no draft. */
  draft: { subject: string; createdAt: string; createdBy: string | null; updatedAt: string; updatedBy: string | null } | null;
  history: {
    _id: string; requestId?: string | null; from?: string; to: string[]; cc: string[]; bcc: string[]; subject: string; body?: string; status: "SENT" | "FAILED" | "SKIPPED"; error?: string; attachmentNames: string[];
    writtenAt: string; writtenBy: string | null; lastEditedAt: string; sentAt: string; sentBy: string | null;
  }[];
}
export const useRegistrationMail = (vendorId: string | undefined) =>
  useQuery({ queryKey: [...key, "mail", vendorId], // gcTime 0: closing the mail drops the copy, so opening it again always reads the latest saved draft from the server.
    queryFn: () => api<RegistrationMailDraft>(`/vendors/${vendorId}/registration-mail`), enabled: !!vendorId, staleTime: 0, gcTime: 0 });
export function useSendRegistrationMail(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { to: string[]; cc: string[]; bcc?: string[] | undefined; subject: string; body: string; requestKey?: string | undefined; from?: string | undefined }) =>
      api<RegistrationMailDraft>(`/vendors/${vendorId}/registration-mail`, { method: "POST", body: JSON.stringify({ ...b, requestKey: b.requestKey ?? newRequestKey() }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}
/** What the company already knows about a typed GST number: the Zoho Books vendor and the registered vendor with it. */
/** What the GST portal says about a GST number (through the paid lookup service). */
export interface GstPortalDetails {
  gstin: string; legalName: string | null; tradeName: string | null; status: string | null; constitution: string | null; taxpayerType: string | null; registrationDate: string | null;
  state: string | null; pan: string | null; address: string | null; district: string | null; pincode: string | null; natureOfBusiness: string[];
}
export type GstPortal = { available: false; reason: "NOT_CONFIGURED" } | { available: true; details: GstPortalDetails; error: null } | { available: true; details: null; error: string };
export interface GstCheck {
  gstin: string;
  portal: GstPortal;
  zoho: { name: string; vendorNo: string | null; status: "active" | "inactive"; city: string | null; zohoContactId: string } | null;
  registered: { id: string; name: string; code: string; status: VendorStatus } | null;
}
/** Runs by itself once a complete GST number is typed. */
export const useGstCheck = (gstin: string, enabled: boolean) =>
  useQuery({ queryKey: [...key, "gst", gstin], queryFn: () => api<GstCheck>(`/vendors/gst/${gstin}`), enabled, staleTime: 5 * 60_000, retry: false });

/** Save as Draft / autosave of the mail being written. */
export function useSaveRegistrationDraft(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string }) => api<{ savedAt: string }>(`/vendors/${vendorId}/registration-mail/draft`, { method: "PUT", body: JSON.stringify(b) }),
    // Keep the open copy and the vendor list in step with what was just saved (switching tabs must not show an older draft).
    onSuccess: (r, b) => {
      qc.setQueryData<RegistrationMailDraft>([...key, "mail", vendorId], (old) => (old ? { ...old, ...b, hasDraft: true, draft: { subject: b.subject, createdAt: old.draft?.createdAt ?? r.savedAt, createdBy: old.draft?.createdBy ?? null, updatedAt: r.savedAt, updatedBy: old.draft?.updatedBy ?? null } } : old));
      void qc.invalidateQueries({ queryKey: [...key, "list"] });
    },
  });
}
/** Throws the draft away; the mail returns to the default text. */
export function useDiscardRegistrationDraft(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<RegistrationMailDraft>(`/vendors/${vendorId}/registration-mail/draft`, { method: "DELETE" }),
    onSuccess: (r) => { qc.setQueryData([...key, "mail", vendorId], r); void qc.invalidateQueries({ queryKey: [...key, "list"] }); },
  });
}
/** Accounts replied with the vendor ID: type it to proceed. */
export const useSetVendorId = () => useVendorMutation(({ id, vendorNo }: { id: string; vendorNo: string }) => api<Vendor>(`/vendors/${id}/vendor-id`, { method: "POST", body: JSON.stringify({ vendorNo }) }));

/** Vendor price management: price per shop of a Zoho vendor (typed in the list). */
/** `pending`: a typed cost above the company rate, waiting for the approver's reply (the old cost stays until then). */
export interface PendingRate { requestId: string; ratePerShop: number | null; farRatePerShop: number | null; limitRate: number | null; limitFar: number | null }
/** The latest amount request of a vendor: waiting, approved or not approved, with every reply read and every change. */
export interface RateApproval {
  requestId: string;
  status: "PENDING" | "APPROVED" | "NOT_APPROVED";
  ratePerShop: number | null;
  farRatePerShop: number | null;
  limitRate: number | null;
  limitFar: number | null;
  appliedRate: number | null;
  appliedFar: number | null;
  decidedAt?: string;
  decidedBy?: string;
  history: { at?: string; receivedAt?: string; from?: string; snippet?: string; outcome?: string }[];
}
export interface ZohoPrice { ratePerShop: number | null; farRatePerShop: number | null; skills: string[]; source: "VENDOR" | "ZOHO" | null; createdAt?: string; updatedAt?: string; pending?: PendingRate; approval?: RateApproval }
/** Every cost change of a vendor (who, old and new, from the audit log), its amount requests and the latest request with the replies read. */
export interface CostHistory {
  changes: { at: string; by: string; ratePerShop: { from: number | null; to: number | null } | null; farRatePerShop: { from: number | null; to: number | null } | null }[];
  requests: { requestId: string; at: string; status: string; requested: { ratePerShop: number | null; farRatePerShop: number | null }; limit: { ratePerShop: number | null; farRatePerShop: number | null }; decidedAt: string | null }[];
  /** Every reply read for any amount request of the vendor, newest mail first. */
  replies: (RateApproval["history"][number] & { requestId: string; requestStatus: string; requested: { ratePerShop: number | null; farRatePerShop: number | null } })[];
  approval: RateApproval | null;
}
/** Live: "Get reply" refreshes every query, so a reply just read shows in the open dialog. */
export const useCostHistory = (contactId: string, enabled = true, pollMs: number | false = false) => useQuery({ queryKey: ["zoho", "price-history", contactId], queryFn: () => api<CostHistory>(`/vendors/zoho-directory/${contactId}/price-history`), staleTime: 0, enabled: enabled && !!contactId, refetchInterval: pollMs });
/** Operations changes the status of an amount request by hand. */
export function useChangeRateStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, decision, reason }: { requestId: string; decision: "NOT_APPROVED"; reason?: string }) => api(`/vendors/rate-approvals/${requestId}/decision`, { method: "PUT", body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }) }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["zoho"] }), qc.invalidateQueries({ queryKey: key })]),
  });
}
/** The company rates (Admin > Cost Rates): a vendor cost above them is sent for approval. */
export const useCompanyRates = () => useQuery({ queryKey: [...key, "company-rates"], queryFn: () => api<{ ratePerShop: number; farRatePerShop: number }>("/vendors/company-rates"), staleTime: 60_000 });
export interface VendorSkill { _id: string; name: string }
export const useVendorSkills = () => useQuery({ queryKey: [...key, "skills"], queryFn: () => api<VendorSkill[]>("/vendors/skills"), staleTime: 60_000 });
export function useAddVendorSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<VendorSkill>("/vendors/skills", { method: "POST", body: JSON.stringify({ name }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "skills"] }),
  });
}
export function useSaveVendorBank() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ contactId, bank }: { contactId: string; bank: BankDetails }) => api<BankDetails>(`/vendors/zoho-directory/${contactId}/bank`, { method: "PUT", body: JSON.stringify(bank) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["zoho"] }),
  });
}

export function useSetZohoPrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ contactId, ratePerShop, farRatePerShop, skills }: { contactId: string; ratePerShop: number | null; farRatePerShop: number | null; skills?: string[] }) =>
      api<ZohoPrice>(`/vendors/zoho-directory/${contactId}/price`, { method: "PUT", body: JSON.stringify({ ratePerShop, farRatePerShop, ...(skills ? { skills } : {}) }) }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["zoho"] }), qc.invalidateQueries({ queryKey: key })]),
  });
}

/** KYC scans: upload (one document type at a time) and remove. Both return the refreshed vendor. */
export function useKycFiles() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: key });
  const upload = useMutation({
    mutationFn: ({ id, docType, files }: { id: string; docType: KycDocKey; files: File[] }) => api<Vendor>(`/vendors/${id}/kyc-files`, { method: "POST", body: formData(files, { docType }) }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: ({ id, fileId }: { id: string; fileId: string }) => api<Vendor>(`/vendors/${id}/kyc-files/${fileId}`, { method: "DELETE" }), onSuccess: done });
  return { upload, remove };
}

export async function downloadVendorTemplate() {
  const { blob, fileName } = await apiBlob("/vendors/template");
  saveBlob(blob, fileName ?? "vendor-template.xlsx");
}
export type ExportFormat = "xlsx" | "csv";
/** Registered vendors, every row matching the filters (all pages). */
export async function downloadVendors(format: ExportFormat, filters: { q?: string | undefined; status?: VendorStatus | "" | undefined; type?: VendorType | "" | undefined } = {}) {
  const { blob, fileName } = await apiBlob(`/vendors/export${qs({ format, ...filters })}`);
  saveBlob(blob, fileName ?? `registered-vendors.${format}`);
}
/** Zoho vendors, every row matching the search and status (all pages). */
export async function downloadZohoVendors(format: ExportFormat, filters: { q?: string | undefined; status?: "active" | "inactive" | "" | undefined; price?: "set" | "missing" | "" | undefined } = {}) {
  const { blob, fileName } = await apiBlob(`/vendors/zoho-directory/export${qs({ format, ...filters })}`);
  saveBlob(blob, fileName ?? `zoho-vendors.${format}`);
}

/** A mobile-app login that belongs to a vendor company; it sees only that vendor's shops. */
export interface VendorLogin { id: string; name: string; email: string | null; hasEmail: boolean; mustChangeMpin: boolean; phone: string | null; employeeId: string | null; isActive: boolean }
export interface VendorLoginInput { name: string; phone: string; employeeId: string; email: string; mpin: string }
/** Live Zoho Books details of a registered vendor, used to fill the Add login form. */
export const useVendorZohoDetails = (vendorId?: string, enabled = true) =>
  useQuery({ queryKey: ["zoho", "vendor-details", vendorId], queryFn: () => api<ZohoVendorLookup>(`/vendors/${vendorId}/zoho-details`), enabled: enabled && !!vendorId, staleTime: 60_000, retry: false });
export const useVendorLogins =(vendorId?: string) =>
  useQuery({ queryKey: [...key, "logins", vendorId], queryFn: () => api<VendorLogin[]>(`/vendors/${vendorId}/logins`), enabled: !!vendorId });
/** Default login (username = name letters + last 4 of vendor ID, MPIN = last 4 of vendor ID). Does nothing when the vendor already has one. */
export function useEnsureVendorLogin(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ created: boolean; skipped?: "NO_VENDOR_ID"; username?: string; user: VendorLogin | null }>(`/vendors/${vendorId}/logins/ensure`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "logins", vendorId] }),
  });
}
/** Recce Operations puts the default MPIN back (last 4 digits of the vendor ID); the vendor must change it at next sign-in. */
export function useResetVendorMpin(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api<{ user: VendorLogin }>(`/vendors/${vendorId}/logins/${userId}/reset-mpin`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "logins", vendorId] }),
  });
}
export function useCreateVendorLogin(vendorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: VendorLoginInput) => api<VendorLogin>(`/vendors/${vendorId}/logins`, { method: "POST", body: JSON.stringify({ ...b, authMethod: "MPIN" }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "logins", vendorId] }),
  });
}

/** The shops of one route, when the rate report is made from a project's plan. */
export interface RateReportArea { id: string; areaName: string; siteIds: string[]; routeSiteIds?: string[]; origin?: { lat: number; lng: number; name?: string }; far?: boolean }

/** Makes the vendor rate report PDF (the server keeps a copy in storage) and saves it to this computer. */
export function useRateReport() {
  return useMutation({
    mutationFn: async ({ contactId, name, project }: { contactId: string; name: string; project?: RateReportArea }) => {
      const r = await apiBlob(`/vendors/zoho-directory/${contactId}/rate-report`, { method: "POST", body: JSON.stringify(project ? { project } : {}) });
      saveBlob(r.blob, r.fileName ?? `Rate_Report_${name.replace(/[^A-Za-z0-9]+/g, "_")}.pdf`);
    },
  });
}
