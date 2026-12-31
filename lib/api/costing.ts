import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { StoredFile } from "./pipeline";
import type { ZohoPrice } from "./vendors";

export type Channel = "VENDOR" | "IN_HOUSE";
export type PlanStatus = "DRAFT" | "APPROVAL_PENDING" | "APPROVED" | "REJECTED" | "CONFIRMED" | "ASSIGNED";
export type ClientDecision = "PENDING" | "ACCEPTED" | "REJECTED";
export const CHANNEL_LABEL: Record<Channel, string> = { IN_HOUSE: "In-house team", VENDOR: "Vendor" };

/** The company rates admin fixes. */
/** One row of the in-house cost with its own working, written by the server. */
export interface BreakdownLine { key: string; label: string; how: string; amount: number; edited?: string }
export interface CostRates {
  vendorRatePerShop: number;
  vendorFarRatePerShop: number;
  vendorFarKm: number;
  foodPerDay: number;
  stayPerNight: number;
  fuelRatePerKm: number;
  localPerDay: number; localBusPerDay?: number; busHomeLocalPerTrip?: number; busLocalPerKm?: number;
  thresholdPerShop: number;
  worstCasePerShop: number;
  overVendorPercent: number;
}

export interface LegCalc {
  vendor: { perShopRate: number; normalRate?: number; farRate?: number; far: boolean; farAvailable?: boolean; negotiated: boolean; shopCost: number; other: number; total: number; perShop: number };
  inHouse: { meals: number; days: number; nights: number; datesAssumed: boolean; routeKm: number; food: number; stay: number; stayAuto?: number; fuel: number; local: number; other: number; subtotal: number; total: number; perShop: number; /** Margin added on the travel cost for the cash advance (suspense); not in `total`. */ suspenseBuffer?: number; transport: "BIKE" | "BUS"; suggestedTransport: "BIKE" | "BUS"; lines?: BreakdownLine[]; sharedBy?: number };
  comparison: { difference: number; inHouseSavingPercent: number; inHouseOverVendorPercent: number; cheaper: Channel };
  flags: { inHouseOverThreshold: boolean; inHouseWorstCase: boolean; inHouseOverVendor: boolean; vendorOverThreshold: boolean };
  needsApproval: Record<Channel, boolean>;
  recommended: Channel;
  reasons: string[];
}
/** One area (normally a district) of the project and how it will be done. */
/** Areas done in ONE run (start point, area, area, back): the run, its km and how it splits between the areas (by shops). */
/** One run through several routes. `areas` are in the order the team visits them; each has what it would cost (in-house) on its own round trip. */
export interface TripInfo { key: string; number: number; areas: { key: string; name: string; shops: number; soloKm: number; soloTotal: number }[]; shops: number; routeKm: number; share: number; days: number; nights: number; tripCost: number; separateCost: number; saving: number }
/** One saved run: its areas, shops, km, days and the cost of the whole run. */
/** A run in a saved plan; `areas` in visiting order, each with its share of the run's km and rupees and its km on its own round trip. */
export interface PlanTrip { key: string; areas: { key: string; name: string; shops: number; km: number; total: number; soloKm: number | null }[]; shops: number; km: number; days: number; nights: number; total: number }
export interface PlanLeg {
  key: string;
  /** Set when this area is one stop of a run that covers several areas; its km, days and cost are its share of the run. */
  trip?: { key: string; shops: number; km: number; solo?: { routeKm?: number | null; firstShopKm?: number | null } | null } | null;
  /** Chosen by the smart plan and not changed since. */
  autoSelected?: boolean;
  /** A group of nearby shops made by the smart plan (its shops can be added or removed). */
  clustered?: boolean;
  /** 2026-12-20: shop slot of this area (unset = Slot 1). */
  slot?: number | null;
  /** Split off: the rejected in-house line (IN_HOUSE:<area>:<user>) whose shops became this vendor area. */
  splitFrom?: string | null;
  name: string;
  district?: string;
  shops: number;
  distanceKm: number;
  routeKm?: number | null;
  deadline?: string;
  channel?: Channel | null;
  vendor?: string | null;
  vendorName?: string | null;
  vendorRate?: number | null;
  cardRate?: number | null;
  vendorOther: number;
  tripStart?: string;
  tripEnd?: string;
  clientsShared: number;
  otherAmount: number;
  /** Trip dates given by Operations: food and stay follow the Recce cost rate settings. */
  scheduled?: boolean;
  transport?: "BIKE" | "BUS" | null;
  transportReason?: string | null;
  stayOverride?: boolean | null;
  stayAmountOverride?: number | null;
  stayReason?: string | null;
  /** The vendor travelling (far) price was switched on by Operations. */
  farPrice?: boolean | null;
  vendorKm?: number | null;
  cardFarRate?: number | null;
  calc: LegCalc;
}
export interface PlanTotals {
  shops: number;
  legs: number;
  chosenLegs: number;
  chosenTotal: number;
  recommendedTotal: number;
  perShop: number;
  inHouseShops: number;
  vendorShops: number;
  needsApproval: boolean;
  reasons: string[];
}
export interface DistrictSummary { key: string; name: string | null; shops: number; located: number; distanceKm: number | null }
export interface CostView {
  /** 2026-12-22: slots whose areas are approved or waiting for approval: read only in Pre-setup. */
  lockedSlots?: { slot: number; status: "APPROVED" | "PENDING" }[];
  plan: {
    _id: string | null;
    status: PlanStatus;
    justification?: string;
    reviewRemark?: string;
    reviewedAt?: string;
    assignedAt?: string;
    /** HEAD: sent through the Operation Head approval (versions). */
    approvalFlow?: "HEAD" | null;
    /** 2026-12-21: areas of a new shop slot are ready to send; the sent lines stay with the Head. */
    newSlotPending?: boolean;
    clientDecision: ClientDecision;
    clientRemark?: string;
    legs: PlanLeg[];
    /** The recce window Operations entered (India wall-clock). */
    schedule?: { start: string; end: string } | null;
  };
  saved: boolean;
  rates: CostRates;
  policy: CostRates;
  totals: PlanTotals;
  /** Areas done in one run, one row per run. */
  trips?: PlanTrip[];
  districts: DistrictSummary[];
  project: { deadline?: string; origin: { name: string; lat: number; lng: number } | null; status: string };
  shopsRecorded: number;
  totalSqft: number;
  inHouseByCategory: { food: number; stay: number; fuel: number; other: number; total: number };
  clientCost: { total: number; perShop: number; perSqft: number | null } | null;
  actual: { all: number; approved: number; pending: number; rejected: number; withoutProof: number; byCategory: Record<string, number>; perShop: number };
}
export interface RouteInfo { key: string; located: number; missing: number; roadDistance: boolean; totalKm: number; days: { day: number; km: number; minutes: number | null; stops: number; source: "ROAD" | "ESTIMATE"; googleUrl: string; googleAddressUrl: string }[] }
/** Google Maps links built from the shops' written addresses (work before the shops are located). */
export interface LegLinks { key: string; shops: number; days: { day: number; stops: number; googleUrl: string }[] }
export const fetchLegLinks = (pid: string, legKey: string) => api<LegLinks>(`/projects/${pid}/cost/legs/${encodeURIComponent(legKey)}/map-links`);

/** The recce engine's list for one area (used to reassign a rejected line): in-house cost and every priced vendor. */
export interface LegOptionVendor { vendorId: string; name: string; place: string | null; covers: boolean; nearKm: number | null; busy: boolean; perShopRate: number; total: number; perShop: number; tags: string[]; /** Has its own rate card (else the company rate). */ hasRate?: boolean; serviceAreas?: string[] }
export interface LegOptions {
  key: string; name: string; shops: number; channel: Channel | null; vendorId: string | null;
  inHouse: { total: number; perShop: number; days: number; nights: number };
  recommended: { channel: Channel; vendorId: string | null };
  vendors: LegOptionVendor[];
}
/** `all`: every active vendor (manual choice). `shops`: priced for one person's share of a split area. */
export const useLegOptions = (pid: string, legKey: string | null, o: { all?: boolean; shops?: number } = {}) => {
  const p = new URLSearchParams();
  if (o.all) p.set("all", "1");
  if (o.shops) p.set("shops", String(o.shops));
  const qs = p.toString();
  return useQuery({ queryKey: ["cost", pid, "options", legKey, qs], queryFn: () => api<LegOptions>(`/projects/${pid}/cost/legs/${encodeURIComponent(legKey!)}/options${qs ? `?${qs}` : ""}`), enabled: !!pid && !!legKey });
};

/** The real road route (Google, two-wheeler) through shops in order and back to the start. `ok: false` carries the reason, never a made-up line. */
export type RoadPath = { stops: number; missing: number } & ({ ok: true; provider: string | null; mode: string | null; km: number; minutes: number; path: [number, number][]; /** Per shop: `pin` = the exact spot of its address (like the Google Maps pin), `road` = where the road line meets it. */ stopsAt: { siteId: string; pin: { lat: number; lng: number }; road: { lat: number; lng: number }; exact: boolean }[]; /** Where the road line starts, in front of the start point. */ originRoad: { lat: number; lng: number } | null; /** What Google calls the spot the start point sits on. */ originAddress: string | null } | { ok: false; issue: string });
/** Fetched once per route and kept for an hour (the server also caches it), because every road lookup is a paid Google call. */
export function useRoadPath(pid: string, siteIds: string[], origin: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: ["road-path", pid, origin?.lat, origin?.lng, siteIds.join(",")],
    queryFn: () => api<RoadPath>(`/projects/${pid}/cost/road-path`, { method: "POST", body: JSON.stringify({ siteIds, ...(origin ? { origin: { lat: origin.lat, lng: origin.lng } } : {}) }) }),
    enabled: !!pid && siteIds.length > 0 && !!origin,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
}

/** What Operations types for an area; the numbers come back from the server. */
export interface LegInput {
  key: string;
  name: string;
  district?: string;
  shops: number;
  distanceKm: number;
  routeKm?: number | null;
  deadline?: string;
  channel?: Channel | null;
  vendorId?: string | null;
  vendorRate?: number | null;
  vendorOther: number;
  tripStart?: string;
  tripEnd?: string;
  clientsShared: number;
  otherAmount: number;
  transport?: "BIKE" | "BUS" | null;
  transportReason?: string | null;
  stayOverride?: boolean | null;
  stayAmountOverride?: number | null;
  stayReason?: string | null;
}
export const legToInput = (l: PlanLeg): LegInput => ({
  key: l.key, name: l.name, ...(l.district ? { district: l.district } : {}), shops: l.shops, distanceKm: l.distanceKm, routeKm: l.routeKm ?? null,
  ...(l.deadline ? { deadline: l.deadline } : {}), channel: l.channel ?? null, vendorId: l.vendor ?? null, vendorRate: l.vendorRate ?? null, vendorOther: l.vendorOther ?? 0,
  ...(l.tripStart ? { tripStart: l.tripStart } : {}), ...(l.tripEnd ? { tripEnd: l.tripEnd } : {}), clientsShared: l.clientsShared ?? 1, otherAmount: l.otherAmount ?? 0,
  transport: l.transport ?? null, transportReason: l.transportReason ?? null,
  stayOverride: l.stayOverride ?? null, stayAmountOverride: l.stayAmountOverride ?? null, stayReason: l.stayReason ?? null,
});

const key = (pid: string) => ["cost", pid] as const;

export function useCost(pid: string) {
  return useQuery({ queryKey: key(pid), queryFn: () => api<CostView>(`/projects/${pid}/cost`), enabled: !!pid });
}
function usePlanMutation<V, R = CostView>(pid: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(pid) });
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["allocation", pid] });
      qc.invalidateQueries({ queryKey: ["sites", pid] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}
const post = <R = CostView>(url: string, body?: unknown) => api<R>(url, { method: "POST", body: JSON.stringify(body ?? {}) });
export const useSyncPlan = (pid: string) => usePlanMutation(pid, () => post(`/projects/${pid}/cost/sync`));
export const useSavePlan = (pid: string) => usePlanMutation(pid, (b: { legs: LegInput[]; refreshRates?: boolean }) => api<CostView>(`/projects/${pid}/cost`, { method: "PUT", body: JSON.stringify(b) }));
export const useRouteLeg = (pid: string) => usePlanMutation(pid, (legKey: string) => post<CostView & { route: RouteInfo }>(`/projects/${pid}/cost/legs/${encodeURIComponent(legKey)}/route`));
/** Send for Approval (Operation Head). In-house areas name their person; several people = each with their own shops. Returns the approval view. */
export const useSubmitPlan = (pid: string) => usePlanMutation(pid, (b: { justification?: string; inhouse: { legKey: string; userId: string; siteIds?: string[]; fromKey?: string; release?: number }[] }) => post<unknown>(`/projects/${pid}/cost/submit`, b));
export const costKey = (pid: string) => key(pid);
export const useDecidePlan = (pid: string) => usePlanMutation(pid, (b: { approve: boolean; remark?: string }) => post(`/projects/${pid}/cost/decide`, b));
export const useAssignPlan = (pid: string) => usePlanMutation(pid, () => post<CostView & { assigned: number; skipped: string[]; stage: string | null; vendorsWithoutLogin: { id: string; name: string; email: string | null; mobile: string | null }[] }>(`/projects/${pid}/cost/assign`));

/** After the shops are assigned: per area, the mobile logins to choose from and who already holds its shops. */
export interface LegLogins {
  key: string; name: string; channel: Channel; vendorName: string | null; vendorId?: string | null; shops: number; unassigned: number;
  logins: { id: string; name: string; phone: string | null; employeeId: string | null }[];
  holders: { userId: string; shops: number; assignedAt: string | null; assignedBy: string | null }[];
  /** Head approval flow: the approved people (in-house) or vendor of the area. */
  approved?: { userId: string | null; name: string | null; shops: number; amount: number }[];
  /** Head flow, in-house split: people of the area not approved yet (their shops wait). */
  notReady?: { name: string | null; shops: number; status: "PENDING_HEAD" | "PENDING_CMD" | "REJECTED" }[];
}
export const useLegLogins = (pid: string, enabled: boolean) => useQuery({ queryKey: [...key(pid), "logins"], queryFn: () => api<LegLogins[]>(`/projects/${pid}/cost/logins`), enabled: enabled && !!pid });
export const useAssignLogins = (pid: string) => usePlanMutation(pid, (b: { legs: { key: string; userId: string }[]; suspense?: unknown; idempotencyKey?: string }) => post<{ given: number; legs: LegLogins[] }>(`/projects/${pid}/cost/assign-logins`, b));
export const useClientDecision = (pid: string) => usePlanMutation(pid, (b: { decision: ClientDecision; remark?: string }) => post(`/projects/${pid}/cost/client-decision`, b));

/** Company rates (admin fixes them; everyone who plans reads them). */
export const usePolicy = () => useQuery({ queryKey: ["cost-policy"], queryFn: () => api<CostRates>("/cost-policy") });
export function useSavePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: Partial<CostRates>) => api<CostRates>("/cost-policy", { method: "PUT", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cost-policy"] }),
  });
}

/* ------------------------------- expense claims ------------------------------ */

export type ExpenseCategory = "TRAVEL" | "FUEL" | "FOOD" | "STAY" | "OTHER";
export const EXPENSE_LABEL: Record<ExpenseCategory, string> = { TRAVEL: "Travel", FUEL: "Fuel", FOOD: "Food", STAY: "Stay", OTHER: "Other" };
export interface ExpenseClaim {
  _id: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  note?: string;
  receiptFileId?: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewRemark?: string;
  submittedBy?: { _id: string; name: string; role?: string };
  reviewedBy?: { name: string };
}
export interface ExpenseList {
  items: ExpenseClaim[];
  totals: { all: number; approved: number; pending: number; rejected: number; withoutProof: number };
  byCategory: Record<string, number>;
}
const ekey = (pid: string) => ["expenses", pid] as const;

export function useExpenses(pid: string) {
  return useQuery({ queryKey: ekey(pid), queryFn: () => api<ExpenseList>(`/projects/${pid}/expenses`), enabled: !!pid, refetchInterval: 30_000 });
}
function useExpenseMutation<V>(pid: string, fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ekey(pid) });
      qc.invalidateQueries({ queryKey: key(pid) });
      qc.invalidateQueries({ queryKey: ["files", pid] });
    },
  });
}
export const useAddExpense = (pid: string) =>
  useExpenseMutation(pid, async (b: { category: ExpenseCategory; amount: number; date: string; note?: string; receipt?: File | null; receiptFileId?: string }) => {
    let receiptFileId = b.receiptFileId;
    if (b.receipt) {
      const fd = new FormData();
      fd.set("category", "RECCE_EXPENSE");
      fd.append("files", b.receipt);
      receiptFileId = (await api<StoredFile[]>(`/projects/${pid}/files`, { method: "POST", body: fd }))[0]?.id;
    }
    return api(`/projects/${pid}/expenses`, { method: "POST", body: JSON.stringify({ category: b.category, amount: b.amount, date: b.date, note: b.note, receiptFileId }) });
  });
export const useReviewExpense = (pid: string) =>
  useExpenseMutation(pid, (b: { id: string; status: "APPROVED" | "REJECTED" | "PENDING"; remark?: string }) => api(`/expenses/${b.id}/review`, { method: "POST", body: JSON.stringify({ status: b.status, remark: b.remark }) }));
export const useDeleteExpense = (pid: string) => useExpenseMutation(pid, (id: string) => api(`/expenses/${id}`, { method: "DELETE" }));

/* ------------------------------ smart suggestion ------------------------------ */

export interface SuggestVendor { vendorId: string; name: string; local: boolean; skillMatch: boolean; skills: string[]; perShopRate: number; normalRate?: number; farRate?: number; far?: boolean; farAvailable?: boolean; awayKm?: number | null; total: number; perShop: number; needsApproval: boolean; shopsPerDay?: number | null; days?: number | null; nearKm?: number | null; covers?: boolean; rateSource?: "VENDOR" | "COMPANY"; pendingRate?: number | null; tags?: string[]; registered?: boolean; place?: string | null; /** The cost saved in Vendor master. */ cardRate?: number | null; cardFarRate?: number | null }
export interface SuggestProposal {
  key: string; name: string; district: string; towns: string[]; siteIds: string[]; shops: number; located: number; distanceKm: number; firstKm?: number; routeKm: number;
  /** The Recce engine's day plan: shops per day inside the working window (null when the earlier estimate was used). */
  stayForced?: boolean;
  /** Operations switched the vendor travelling (far) price on for this area. */
  farOn?: boolean;
  fieldPlan?: { days: number; nights: number; stay: boolean; stayNeeded?: boolean; /** A bus trip that goes and comes back the same day (leaves `startTime`, back by `endTime`). */ dayTrip?: boolean; startTime?: string; endTime?: string; perDay: number[]; shopsPerFullDay: number; driveMinutesOneWay: number; sameDayCapacity: number; minutesPerShop: number; workStart: string; workEnd: string } | null;
  inHouse: { total: number; perShop: number; needsApproval: boolean; days: number; nights: number; travel: number; local: number; food: number; stay: number; stayAuto?: number; transport?: "BIKE" | "BUS"; lines?: BreakdownLine[]; sharedBy?: number };
  vendors: SuggestVendor[];
  zohoNearby?: ZohoNearby[];
  recommended: { channel: Channel; vendorId: string | null; vendorName: string | null; total: number; perShop: number };
  reasons: string[]; warnings: string[];
  /** Set when this area shares one run with other areas (its km, days and cost are its share). */
  trip?: TripInfo | null;
}
export interface Verification { total: number; verified: number; unverified: number; noAddress: number; allVerified: boolean }
export interface ZohoNearby { zohoContactId: string; vendorNo?: string | null; name: string; city: string; mobile?: string | null; ratePerShop: number | null; match: "AREA" | "DISTRICT" }
export const useReadiness = (pid: string) => useQuery({ queryKey: [...key(pid), "readiness"], queryFn: () => api<Verification>(`/projects/${pid}/cost/readiness`), enabled: !!pid, refetchInterval: 30_000 });
export interface SuggestResult { schedule?: { start: string; end: string } | null; unlocated?: number; base?: { name: string; lat: number; lng: number; isDefault: boolean }; applied: boolean; verification?: Verification; groupBy: "area" | "district"; proposals: SuggestProposal[]; totals: { shops: number; areas: number; suggested: number; allInHouse: number; allVendor: number; inHouseShops: number; vendorShops: number; trips?: number; tripSaving?: number } }
export type PlannerMode = "BOTH" | "VENDOR" | "IN_HOUSE";
export interface PlanShop { id: string; name: string; location: string; district: string; planArea: string | null; lat: number | null; lng: number | null; pincode?: string; address?: string; /** 2026-12-20: shop Slot (1 = first list). */ slot?: number }
export interface PlanHistoryRow { _id: string; action: string; reason?: string; at: string; user?: { name?: string; role?: string } | null; changes: { field: string; oldValue: unknown; newValue: unknown }[] }
export const usePlanShops = (pid: string, enabled = true) => useQuery({ queryKey: [...key(pid), "shops"], queryFn: () => api<PlanShop[]>(`/projects/${pid}/cost/shops`), enabled: enabled && !!pid });

/** A split in-house area: each person's own trip (own km, days, travel, food, stay), worked out by the server. */
export interface PersonTrip { userId: string | null; shops: number; routeKm: number; days: number; nights: number; tripStart: string; tripEnd: string; travel: number; food: number; stay: number; local: number; other: number; total: number }
export function useSplitPreview(pid: string, legKey: string, parts: { userId?: string; siteIds: string[] }[]) {
  const ok = parts.length > 1 && parts.every((p) => p.siteIds.length > 0);
  const body = { parts: parts.map((p) => ({ ...(p.userId ? { userId: p.userId } : {}), siteIds: p.siteIds })) };
  return useQuery({
    queryKey: [...key(pid), "split", legKey, JSON.stringify(body)],
    queryFn: () => post<{ key: string; parts: PersonTrip[]; total: number }>(`/projects/${pid}/cost/legs/${encodeURIComponent(legKey)}/split-preview`, body),
    enabled: !!pid && ok,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}
export const usePlanHistory = (pid: string, enabled = true) => useQuery({ queryKey: [...key(pid), "history"], queryFn: () => api<PlanHistoryRow[]>(`/projects/${pid}/cost/history`), enabled: enabled && !!pid });
/**
 * Operations changes a vendor's price per shop from the route card. It is the Vendor master cost (every project uses it, and above the company rate
 * it waits for approval); the server writes who changed it, when and from what into this project's planning history.
 */
export function useSetPlanVendorRate(pid: string, vendorId: string, areaName: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { contactId: string; ratePerShop: number | null; farRatePerShop: number | null; skills?: string[] }) =>
      api<ZohoPrice>(`/projects/${pid}/cost/vendor-rate`, { method: "PUT", body: JSON.stringify({ vendorId, areaName, ratePerShop: v.ratePerShop, farRatePerShop: v.farRatePerShop, ...(v.skills ? { skills: v.skills } : {}) }) }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["zoho"] }), qc.invalidateQueries({ queryKey: ["vendors"] }), qc.invalidateQueries({ queryKey: [...key(pid), "history"] })]),
  });
}
export interface BasePlace { _id: string; name: string; lat: number; lng: number }
export const useBases = () => useQuery({ queryKey: ["cost-bases"], queryFn: () => api<BasePlace[]>("/base-locations"), staleTime: 60_000 });
export const findPlace = (address: string) => api<{ lat: number; lng: number; exact: boolean; quality: string }>("/base-locations/find", { method: "POST", body: JSON.stringify({ address }) });
export function useAddBase() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (b: { name: string; lat: number; lng: number }) => api<BasePlace>("/base-locations", { method: "POST", body: JSON.stringify(b) }), onSuccess: () => qc.invalidateQueries({ queryKey: ["cost-bases"] }) });
}
/** Edits one area's trip dates and stay. Days, nights, meals, food and stay are worked out again on the server; old and new values go to the history. */
export interface TripEdit { tripStart: string; tripEnd: string; stayOverride: boolean | null; stayAmountOverride: number | null; stayReason?: string | null; transport?: "BIKE" | "BUS" | null; transportReason?: string | null; reason: string }
export const useEditLegTrip = (pid: string) => usePlanMutation(pid, (v: { key: string; body: TripEdit }) => api<CostView>(`/projects/${pid}/cost/legs/${encodeURIComponent(v.key)}/trip`, { method: "PUT", body: JSON.stringify(v.body) }));
/** Switches the chosen vendor's travelling (far) price on or off for a saved area. The reason and both prices go to the history. */
export const useSetFarPrice = (pid: string) => usePlanMutation(pid, (v: { key: string; on: boolean; reason: string }) => api<CostView>(`/projects/${pid}/cost/legs/${encodeURIComponent(v.key)}/far-price`, { method: "PUT", body: JSON.stringify({ on: v.on, reason: v.reason }) }));
export const useChoosePlan =(pid: string) => usePlanMutation(pid, (b: { areaKey: string; channel: Channel; vendorId?: string }) => post(`/projects/${pid}/cost/choose`, b));
/** A rejected in-house share of a shared area becomes a new area for a vendor (the other people keep their lines). */
export const useSplitToVendor = (pid: string) => usePlanMutation(pid, (b: { lineKey: string; vendorId: string }) => post(`/projects/${pid}/cost/split-to-vendor`, b));
export const useEditPlanShops = (pid: string) => usePlanMutation(pid, (b: { areaKey: string; add: string[]; remove: string[]; reason: string }) => post(`/projects/${pid}/cost/edit-shops`, b));
export const useSuggestPlan = (pid: string) =>
  usePlanMutation(pid, (b: { skills: string[]; requireSkills: boolean; apply: boolean; groupBy: "area" | "district"; mode?: PlannerMode; overrides?: Record<string, string>; stayAreas?: Record<string, boolean>; farAreas?: Record<string, boolean>; separateAreas?: Record<string, boolean>; schedule?: { start: string; end: string }; slot?: number }) => post<SuggestResult>(`/projects/${pid}/cost/suggest`, b));
