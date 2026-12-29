"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock3, Fuel, History, MapPin, Route, Ruler, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangeFilter, EMPTY_RANGE, rangeParams, type DateRange } from "@/components/ui/date-range-filter";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ApiError, errorMessage } from "@/lib/api";
import { approvedDistanceInput } from "@/lib/petrol-distance";
import {
  useApproverApprovePetrol,
  useApproverRejectPetrol,
  useRejectPetrol,
  usePetrolClaim,
  usePetrolClaims,
  usePetrolFileUrl,
  useRequestPetrolCorrection,
  useVerifyPetrol,
  type PetrolApprovalStage,
  type PetrolClaim,
  type PetrolEvidence,
  type PetrolFilter,
  type PetrolJourney,
  type PetrolSide,
  type PetrolStatus,
} from "@/lib/api/petrolClaims";
import { cn } from "@/lib/utils";
import { inr } from "./recce-bills";
import { AmountCut, ApproveAmountModal } from "./approve-amount";
import { TrackingMap, type MapCommand, type MapPerson } from "./tracking-map";
import { fmtAt } from "./ui";

const NA = "Not Available";
const STATUS_VIEW: Record<PetrolStatus, { label: string; color: string; bg: string }> = {
  INCOMPLETE_TRAVEL: { label: "Incomplete Travel", color: "#6B7280", bg: "#F3F4F6" },
  PENDING_VERIFICATION: { label: "Pending Verification", color: "#B45309", bg: "#FFFBEB" },
  VERIFIED: { label: "Verified", color: "#047857", bg: "#ECFDF5" },
  CORRECTION_REQUIRED: { label: "Correction Required", color: "#C2410C", bg: "#FFF7ED" },
  REJECTED: { label: "Rejected", color: "#B42318", bg: "#FEF3F2" },
  NOT_APPLICABLE: { label: "No bike journey", color: "#4B5563", bg: "#F3F4F6" },
};
const FLAG_LABEL: Record<string, string> = {
  READING_BELOW_PREVIOUS: "Reading below previous",
  RANGE_OVERLAPS_OTHER_JOURNEY: "Range overlaps another journey",
  ZERO_DISTANCE: "Zero distance",
  FORCE_ENDED: "Force ended",
  GPS_UNVERIFIED: "GPS unverified",
  GPS_WEAK: "GPS weak",
  GPS_MOCK: "Mock GPS",
};
const MODE_LABEL: Record<string, string> = { WITH_BIKE: "With Bike", PUBLIC_TRANSPORT: "Public Transport", BOTH: "Both (Bike + Public Transport)", BIKE: "Bike (older app)", WITHOUT_BIKE: "Without Bike (older app)" };
const ACTION_LABEL: Record<string, string> = {
  VERIFIED: "Verified", CORRECTION_REQUESTED: "Correction requested", REJECTED: "Rejected",
  EVIDENCE_VERIFIED: "Verified by Operations → Operation Head", EVIDENCE_REJECTED: "Rejected by Operations",
  HEAD_APPROVED: "Approved by Operation Head → CMD", CMD_APPROVED: "Approved by CMD (final)",
  HEAD_REJECTED: "Rejected by Operation Head", CMD_REJECTED: "Rejected by CMD",
  AMOUNT_CHANGED_OPS: "Amount changed by Operations", AMOUNT_CHANGED_HEAD: "Amount changed by Operation Head", AMOUNT_CHANGED_CMD: "Amount changed by CMD",
};
/** 2026-12-23: approval chain after Operations verify. */
const STAGE_VIEW: Record<PetrolApprovalStage, { label: string; color: string; bg: string }> = {
  HEAD: { label: "Waiting Operation Head", color: "#C2410C", bg: "#FFF7ED" },
  CMD: { label: "Waiting CMD", color: "#7C3AED", bg: "#F5F3FF" },
  APPROVED: { label: "CMD Approved", color: "#047857", bg: "#ECFDF5" },
};
const WHO: Record<"HEAD" | "CMD", string> = { HEAD: "Operation Head", CMD: "CMD" };
const REASON_MIN = 5;
const REASON_MAX = 500;

const flagText = (f: string) => FLAG_LABEL[f] ?? f.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const km = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "-" : `${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })} km`);
/**
 * Display of the signed difference (odometer amount - engine estimate; the API value stays signed): the amount without a sign and
 * the direction in words. Under half a paisa reads Matched, so a rounding remainder never shows as a negative zero.
 */
const differenceView = (n: number | null | undefined): { amount: string; direction: string | null } => {
  if (n == null || !Number.isFinite(n)) return { amount: NA, direction: null };
  const paise = Math.round(n * 100);
  if (paise === 0) return { amount: inr(0), direction: "Matched" };
  return { amount: inr(Math.abs(paise) / 100), direction: paise < 0 ? "Below Engine Estimate" : "Above Engine Estimate" };
};

function StatusBadge({ c }: { c: PetrolClaim }) {
  const pending = c.state === "RETURN_TRAVEL_PENDING" && c.status === "INCOMPLETE_TRAVEL";
  const stage = c.approval?.stage;
  const rej = c.status === "REJECTED" && c.approval?.rejectedStage;
  const v = pending ? { label: "Return Travel Pending", color: "#B45309", bg: "#FFFBEB" }
    : stage ? STAGE_VIEW[stage]
    : rej ? { ...STATUS_VIEW.REJECTED, label: `Rejected by ${WHO[rej]}` }
    : STATUS_VIEW[c.status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: v.color, background: v.bg }}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {v.label}
    </span>
  );
}

function Provisional() {
  return <span className="ml-1.5 rounded bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#B45309]">Provisional</span>;
}

function FlagChips({ flags }: { flags: string[] }) {
  if (!flags.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {flags.map((f) => (
        <span key={f} className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
          <AlertTriangle className="size-3" aria-hidden />{flagText(f)}
        </span>
      ))}
    </div>
  );
}

/** Why Verify / Correction / Reject are not available (null = available). */
function lockReason(c: PetrolClaim): string | null {
  if (c.status === "PENDING_VERIFICATION") return null;
  if (c.status === "INCOMPLETE_TRAVEL") return "Waiting for return travel / open journey to be closed.";
  if (c.status === "VERIFIED") return "Verified · now with the Operation Head / CMD.";
  if (c.status === "CORRECTION_REQUIRED") return "Waiting for the employee to correct the readings.";
  if (c.status === "REJECTED") return "Evidence was rejected.";
  return "Public transport has no odometer evidence to verify.";
}

function OdometerPhoto({ claimId, ev, label }: { claimId: string; ev: PetrolEvidence; label: string }) {
  const { url, failed, loading, reason } = usePetrolFileUrl(claimId, ev.photo.id);
  const [zoom, setZoom] = useState(false);
  return (
    <>
      {loading ? (
        <Skeleton className="h-36 w-full rounded-lg" />
      ) : failed || !url ? (
        <p className="grid h-36 place-items-center rounded-lg bg-[#FEF3F2] text-xs text-[#B42318]">{reason ?? "Could not load photo."}</p>
      ) : (
        <button type="button" onClick={() => setZoom(true)} className="block w-full overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]" aria-label={`Zoom ${label} odometer photo`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- blob URL from the authorised route; next/image cannot optimise it. */}
          <img src={url} alt={`${label} odometer`} className="h-36 w-full object-contain" />
        </button>
      )}
      {zoom && url && (
        <Modal open onOpenChange={(o) => !o && setZoom(false)} title={`${label} odometer · ${ev.km.toLocaleString("en-IN")} km`} className="max-w-3xl">
          <div className="grid place-items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL from the authorised route. */}
            <img src={url} alt={`${label} odometer full size`} className="max-h-[75vh] w-auto rounded-lg object-contain" />
          </div>
        </Modal>
      )}
    </>
  );
}

function EvidenceBox({ claimId, ev, label, onLocate }: { claimId: string; ev: PetrolEvidence | null; label: "Start" | "End"; onLocate: () => void }) {
  if (!ev) return <div className="rounded-xl border border-dashed border-[#D1D5DB] p-3 text-sm text-[#6B7280]"><b>{label.toUpperCase()}</b> · not captured yet</div>;
  const g = ev.gps;
  return (
    <div className="space-y-2 rounded-xl border border-[#EEF0F3] bg-white p-3">
      <div className="flex items-center justify-between">
        <b className="text-xs uppercase tracking-wide text-[#6B7280]">{label}</b>
        <span className="text-lg font-bold tabular-nums text-[#111827]">{ev.km.toLocaleString("en-IN")} km</span>
      </div>
      <OdometerPhoto claimId={claimId} ev={ev} label={label} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-[#374151]">
        <dt className="text-[#6B7280]">Captured</dt><dd>{fmtAt(ev.capturedAt)}</dd>
        <dt className="text-[#6B7280]">Received</dt><dd>{fmtAt(ev.receivedAt)}</dd>
        {g ? (
          <>
            <dt className="text-[#6B7280]">Lat / Lng</dt><dd className="tabular-nums">{g.lat.toFixed(6)}, {g.lng.toFixed(6)}</dd>
            <dt className="text-[#6B7280]">Accuracy</dt><dd>{g.accuracy != null ? `±${Math.round(g.accuracy)} m` : "-"}{g.provider ? ` · ${g.provider}` : ""}</dd>
          </>
        ) : (
          <><dt className="text-[#6B7280]">GPS</dt><dd>Not available</dd></>
        )}
      </dl>
      <FlagChips flags={ev.flags} />
      {g && (
        <Button size="sm" variant="outline" onClick={onLocate}><MapPin className="size-4" aria-hidden />View Location</Button>
      )}
    </div>
  );
}

/** Stored GPS points only (Start / End markers). No route is ever drawn between them. */
function LocationModal({ journey, focus, onClose }: { journey: PetrolJourney; focus: "start" | "end"; onClose: () => void }) {
  const persons = useMemo<MapPerson[]>(() => {
    const out: MapPerson[] = [];
    const add = (id: string, name: string, color: string, ev: PetrolEvidence | null) => {
      if (ev?.gps) out.push({ id, name, color, lat: ev.gps.lat, lng: ev.gps.lng, stale: false, live: false });
    };
    add("start", "Start", "#16A34A", journey.start);
    add("end", "End", "#DC2626", journey.end);
    return out;
  }, [journey]);
  const command = useMemo<MapCommand>(() => ({ kind: "person", id: focus, token: 1 }), [focus]);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`Journey ${journey.seq} · stored GPS locations`} className="max-w-3xl">
      <TrackingMap persons={persons} shops={[]} route={[]} routeColor="#2563EB" selectedPersonId={focus} selectedShopId={null} command={command} onPickPerson={() => {}} onPickShop={() => {}} height={380} />
      <p className="mt-2 text-xs text-[#6B7280]">Markers show where each reading was captured. No travel route is drawn.</p>
    </Modal>
  );
}

function JourneyCard({ claim, j }: { claim: PetrolClaim; j: PetrolJourney }) {
  const [open, setOpen] = useState(claim.journeys.length === 1);
  const [loc, setLoc] = useState<"start" | "end" | null>(null);
  const v = { ACTIVE: ["Open", "#B45309"], CLOSED: ["Closed", "#047857"], INCOMPLETE: ["Incomplete", "#6B7280"] }[j.status];
  return (
    <li className="rounded-xl border border-[#EEF0F3] bg-[#F9FAFB]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left">
        <b className="text-sm text-[#111827]">Journey {j.seq}{j.kind === "RETURN" ? " · Return travel" : ""}</b>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold" style={{ color: v[1] }}>{v[0]}</span>
        {j.batch != null && <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">Approved · batch {j.batch}</span>}
        <span className="ml-auto text-sm tabular-nums text-[#374151]">{km(j.distanceKm)} · {inr(j.amount)}</span>
        {j.flags.length > 0 && <AlertTriangle className="size-4 text-[#C2410C]" aria-label="Has flags" />}
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="space-y-3 border-t border-[#EEF0F3] p-3">
          <div className="grid gap-3 md:grid-cols-2">
            <EvidenceBox claimId={claim.id} ev={j.start} label="Start" onLocate={() => setLoc("start")} />
            <EvidenceBox claimId={claim.id} ev={j.end} label="End" onLocate={() => setLoc("end")} />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-[#374151]">
            <span><Ruler className="mr-1 inline size-4 text-[#6B7280]" aria-hidden />Distance <b className="tabular-nums">{km(j.distanceKm)}</b></span>
            <span>Rate <b className="tabular-nums">{j.ratePerKm != null ? `${inr(j.ratePerKm)}/km` : "-"}</b></span>
            <span>Amount <b className="tabular-nums">{inr(j.amount)}</b></span>
            {j.closedBy && <span>Closed by <b>{j.closedBy}</b></span>}
          </div>
          <FlagChips flags={j.flags} />
          {j.history.length > 0 && (
            <div className="rounded-lg border border-[#EEF0F3] bg-white p-2.5">
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Superseded evidence (corrections)</p>
              <ul className="space-y-1 text-xs text-[#374151]">
                {j.history.map((h, i) => (
                  <li key={`${h.replacedAt}-${i}`}>
                    <b>{h.side}</b> · {h.evidence.km.toLocaleString("en-IN")} km · captured {fmtAt(h.evidence.capturedAt)} · replaced {fmtAt(h.replacedAt)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {loc && <LocationModal journey={j} focus={loc} onClose={() => setLoc(null)} />}
    </li>
  );
}

/** 2026-12-23: Operations verify -> Operation Head -> CMD, with who / when / remarks of each step. */
function ChainBox({ c }: { c: PetrolClaim }) {
  const a = c.approval;
  if (!a || (!a.stage && !a.rejectedStage)) return null;
  const ops = c.review?.status === "VERIFIED" || a.stage || a.rejectedStage;
  const step = (label: string, done: boolean, active: boolean, rejected: boolean, info?: string | null) => (
    <li className="flex min-w-0 flex-1 items-start gap-2">
      <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-white", rejected ? "bg-[#DC2626]" : done ? "bg-[#16A34A]" : active ? "bg-[#F97316]" : "bg-[#D1D5DB]")}>
        {rejected ? <XCircle className="size-3.5" aria-hidden /> : done ? <CheckCircle2 className="size-3.5" aria-hidden /> : <Clock3 className="size-3.5" aria-hidden />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[#111827]">{label}</span>
        <span className="block text-xs text-[#6B7280]">{rejected ? "Rejected" : done ? info || "Approved" : active ? "Waiting" : "Not yet"}</span>
      </span>
    </li>
  );
  const fmt = (x: { by: string | null; at: string; remarks: string | null } | null) => (x ? `${x.by ?? ""} · ${fmtAt(x.at)}${x.remarks ? ` · ${x.remarks}` : ""}` : null);
  const st = a.settlement;
  return (
    <div className="space-y-2">
      <ol className="flex flex-col gap-3 rounded-lg border border-[#EEF0F3] bg-[#F9FAFB] p-3 sm:flex-row" aria-label="Petrol approval chain">
        {step("Operations verify", !!ops, false, false, c.review?.by ? `${c.review.by}${c.review.at ? ` · ${fmtAt(c.review.at)}` : ""}` : null)}
        {step("Operation Head", !!a.head, a.stage === "HEAD", a.rejectedStage === "HEAD", fmt(a.head))}
        {step("CMD (final)", !!a.cmd, a.stage === "CMD", a.rejectedStage === "CMD", fmt(a.cmd))}
      </ol>
      {/* 2026-12-24 (Stage E): how the CMD-approved amount is paid. */}
      {st && (
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          {st.fromCash > 0 && <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[#047857]">From cash in hand {inr(st.fromCash)} · settled</span>}
          {st.fromPendingRelease > 0 && <span className="rounded-full bg-[#F0FDFA] px-2.5 py-1 text-[#0F766E]">From pending release {inr(st.fromPendingRelease)} · {st.pendingReleaseDone ? "paid with the release" : "paid with the next release"}</span>}
          {st.overflow > 0 && <span className="rounded-full bg-[#FEF3F2] px-2.5 py-1 text-[#B42318]">Petrol overflow {inr(st.overflow)} · {st.overflowPaidAt ? `paid ${fmtAt(st.overflowPaidAt)}` : "waiting CMD release"}</span>}
        </div>
      )}
    </div>
  );
}

/** 2026-12-24 batches: approved and paid batches before the claim now (locked; the claim amounts above are the claim now only). */
function earlierBatches(c: PetrolClaim) {
  const bs = c.batches ?? [];
  return c.approval?.stage === "APPROVED" ? bs.slice(0, -1) : bs;
}
function EarlierBatches({ c }: { c: PetrolClaim }) {
  const bs = earlierBatches(c);
  if (!bs.length) return null;
  const now = c.journeys.filter((j) => j.batch == null).map((j) => j.seq);
  return (
    <div className="space-y-1.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
      {bs.map((b) => {
        const st = b.settlement;
        const paid = st.overflow > 0 ? (st.overflowPaidAt ? `overflow ${inr(st.overflow)} paid` : `overflow ${inr(st.overflow)} waiting CMD release`) : "";
        const parts = [st.fromCash ? `from cash ${inr(st.fromCash)}` : "", st.fromPendingRelease ? `from pending release ${inr(st.fromPendingRelease)}` : "", paid].filter(Boolean).join(" · ");
        return (
          <p key={b.no}><b>Approved batch {b.no}</b> · Journey {b.journeys.join(", ") || "-"} · <b className="tabular-nums">{inr(b.approved)}</b>{b.claimed > b.approved ? ` of ${inr(b.claimed)}` : ""}{b.cmdAt ? ` · CMD ${fmtAt(b.cmdAt)}` : ""}{parts ? ` · ${parts}` : ""}</p>
        );
      })}
      <p className="text-xs text-[#047857]">Locked. This claim is only for {now.length ? `Journey ${now.join(", ")}` : "the new journeys"}.</p>
    </div>
  );
}

/** Person money for the "to pay" preview: cash in hand and the pending release (rupees). */
export type PetrolMoney = { cash: number; pendingRelease: number };

/** 2026-12-24: pending petrol in one line — cash in hand first, then pending release, the rest is to pay (preview; backend splits at CMD approval). */
function PayPreview({ c, money }: { c: PetrolClaim; money?: PetrolMoney }) {
  const open = ["PENDING_VERIFICATION", "CORRECTION_REQUIRED", "INCOMPLETE_TRAVEL"].includes(c.status) || (c.status === "VERIFIED" && (c.approval?.stage === "HEAD" || c.approval?.stage === "CMD"));
  if (!money || !open) return null;
  const amt = c.status === "VERIFIED" ? c.review?.verifiedAmount ?? c.totals.amount : c.totals.amount;
  if (amt <= 0) return null;
  const cash = Math.min(amt, Math.max(0, money.cash));
  const rel = Math.min(amt - cash, Math.max(0, money.pendingRelease));
  const pay = Math.max(0, amt - cash - rel);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[#E9D5FF] bg-[#FAF5FF] px-4 py-3 text-sm">
      <span className="font-semibold text-[#7C3AED]">Petrol claim</span>
      <b className="tabular-nums text-navy">{inr(amt)}</b>
      <span className="text-[#6B7280]">− Cash in hand</span><b className="tabular-nums text-[#059669]">{inr(cash)}</b>
      {rel > 0 && <><span className="text-[#6B7280]">− Pending release</span><b className="tabular-nums text-[#0D9488]">{inr(rel)}</b></>}
      <span className="text-[#6B7280]">=</span>
      <b className="tabular-nums text-[#DC2626]">{inr(pay)} to pay</b>
      <span className="text-[11px] text-[#6B7280]">(petrol overflow, paid after CMD release)</span>
    </div>
  );
}

function DetailModal({ row, onClose, approver, money }: { row: PetrolClaim; onClose: () => void; approver?: "HEAD" | "CMD"; money?: PetrolMoney }) {
  const toast = useToast();
  const detail = usePetrolClaim(row.id);
  const c = detail.data ?? row; // the row already carries everything but `history`
  const verify = useVerifyPetrol();
  const correct = useRequestPetrolCorrection();
  const reject = useRejectPetrol();
  const apApprove = useApproverApprovePetrol();
  const apReject = useApproverRejectPetrol();
  const [apMode, setApMode] = useState<"approve" | "reject" | null>(null);
  const [distText, setDistText] = useState("");
  const [distReason, setDistReason] = useState("");
  const myTurn = !!approver && c.approval?.stage === approver;
  const apBusy = apApprove.isPending || apReject.isPending;
  const [mode, setMode] = useState<"verify" | "correct" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [journeyId, setJourneyId] = useState("");
  const [side, setSide] = useState<PetrolSide>("BOTH");
  const busy = verify.isPending || correct.isPending || reject.isPending;
  const lock = lockReason(c);
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;
  const needsJourney = mode === "correct" && !journeyId;

  const close = () => { setMode(null); setReason(""); setJourneyId(""); setSide("BOTH"); setDistText(""); setDistReason(""); };
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.code === "STALE_TRAVEL_RECORD") toast("This travel record changed. It has been refreshed; please review it again.", "error");
    else toast(errorMessage(e), "error");
    detail.refetch();
    close();
  };
  const distance = approvedDistanceInput(c.totals.distanceKm, distText, distReason);
  const done = (msg: string) => () => { toast(msg); close(); };

  const submit = () => {
    if (mode === "verify") verify.mutate({ id: c.id, expectedRev: c.rev }, { onSuccess: done("Evidence verified."), onError });
    else if (mode === "correct" && reasonOk && journeyId) correct.mutate({ id: c.id, expectedRev: c.rev, reason: reason.trim(), journeyId, side }, { onSuccess: done("Correction requested."), onError });
    else if (mode === "reject" && reasonOk) reject.mutate({ id: c.id, expectedRev: c.rev, reason: reason.trim() }, { onSuccess: done("Evidence rejected."), onError });
  };

  const engineText = c.engine?.amount != null ? inr(c.engine.amount) : NA;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={`${c.employee.name ?? "Employee"} · Petrol Claim`}
      description={`${MODE_LABEL[c.mode] ?? c.mode} · ${c.sessions.length} project session${c.sessions.length === 1 ? "" : "s"}`}
      className="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge c={c} />
          {c.totals.provisional && <Provisional />}
          <span className="text-xs text-[#6B7280]">Evidence v{c.evidenceVersion}</span>
        </div>
        <ChainBox c={c} />
        <EarlierBatches c={c} />
        {c.review?.verifiedAmount != null && c.status === "VERIFIED" && <AmountCut claimed={c.totals.amount} approved={c.review.verifiedAmount} />}
        <PayPreview c={c} money={money} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="Odometer distance" value={km(c.totals.distanceKm)} provisional={c.totals.provisional} />
          <Fact label={`Odometer amount (${inr(c.rate.perKm)}/km)`} value={inr(c.totals.amount)} provisional={c.totals.provisional} />
          <Fact label="Engine Petrol Estimate" value={engineText} note={c.engine?.routeKm != null ? `Planned route ${km(c.engine.routeKm)} · Round trip` : null} />
          <Fact label="Difference" value={differenceView(c.difference).amount} note={differenceView(c.difference).direction} provisional={c.totals.provisional && c.difference != null} />
        </div>
        <GpsDistanceBox c={c} />

        {c.status === "NOT_APPLICABLE" ? (
          <p className="rounded-lg bg-[#F3F4F6] px-3 py-2 text-sm text-[#4B5563]">No bike journey recorded – no odometer evidence for this person.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-[#F9FAFB] px-3 py-2 text-sm text-[#374151]">
              <span className="font-semibold">Return travel</span>
              <span>{c.returnTravel.declared ? `Declared ${fmtAt(c.returnTravel.declaredAt)}` : "Not declared"}</span>
              <span>{c.returnTravel.closed ? `Closed ${fmtAt(c.returnTravel.closedAt)}` : c.returnTravel.declared ? "Not closed" : ""}</span>
              {c.returnTravel.noFurther && <span>No further travel</span>}
            </div>
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]"><Route className="size-3.5" aria-hidden />Journeys ({c.journeys.length})</p>
              {c.journeys.length === 0 ? <p className="text-sm text-[#6B7280]">No journeys yet.</p> : <ul className="space-y-2">{c.journeys.map((j) => <JourneyCard key={j.id} claim={c} j={j} />)}</ul>}
            </div>
          </>
        )}

        {c.review && c.review.status && (
          <div className="rounded-lg border border-[#EEF0F3] p-3 text-sm text-[#374151]">
            <b>Last review:</b> {ACTION_LABEL[c.review.status] ?? c.review.status}{c.review.by ? ` by ${c.review.by}` : ""}{c.review.role ? ` (${c.review.role})` : ""}{c.review.at ? ` · ${fmtAt(c.review.at)}` : ""}
            {c.review.remarks && <span className="block whitespace-pre-wrap text-xs">{c.review.remarks}</span>}
            {c.review.correction && <span className="block text-xs text-[#C2410C]">Correction asked ({c.review.correction.side}): {c.review.correction.reason}</span>}
          </div>
        )}

        {c.history && c.history.length > 0 && (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]"><History className="size-3.5" aria-hidden />Verification history</p>
            <ol className="space-y-1.5">
              {[...c.history].reverse().map((h, i) => (
                <li key={`${h.at}-${i}`} className="text-sm text-[#374151]">
                  <b>{ACTION_LABEL[h.action] ?? h.action}</b>{h.fromAmount != null && h.amount != null ? ` · ${inr(h.fromAmount)} → ${inr(h.amount)}` : ""}{h.by ? ` · ${h.by}` : ""}{h.role ? ` (${h.role})` : ""}{h.evidenceVersion != null ? ` · evidence v${h.evidenceVersion}` : ""}
                  <span className="block text-xs text-[#6B7280]">{fmtAt(h.at)}</span>
                  {h.reason && <span className="block whitespace-pre-wrap text-xs text-[#B42318]">Reason: {h.reason}</span>}
                </li>
              ))}
            </ol>
          </div>
        )}

        {approver ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF0F3] pt-3">
            {myTurn ? (
              <>
                <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={apBusy} onClick={() => { setReason(""); setApMode("approve"); }}><CheckCircle2 className="size-4" aria-hidden />{approver === "CMD" ? "Final approve" : "Approve → CMD"}</Button>
                <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" disabled={apBusy} onClick={() => { setReason(""); setApMode("reject"); }}><XCircle className="size-4" aria-hidden />Reject</Button>
              </>
            ) : (
              <span className="text-xs text-[#6B7280]">{c.approval?.stage ? STAGE_VIEW[c.approval.stage].label : c.status === "REJECTED" ? "Rejected" : "Not verified by Operations yet"} · nothing to approve here now.</span>
            )}
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF0F3] pt-3">
          <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={!!lock || busy} onClick={() => { setDistText(c.totals.distanceKm.toFixed(2)); setDistReason(""); setMode("verify"); }}><CheckCircle2 className="size-4" aria-hidden />Verify Evidence</Button>
          <Button size="sm" variant="outline" disabled={!!lock || busy} onClick={() => { setReason(""); setJourneyId(c.journeys.find((j) => j.status === "CLOSED")?.id ?? ""); setSide("BOTH"); setMode("correct"); }}>Request Correction</Button>
          <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" disabled={!!lock || busy} onClick={() => { setReason(""); setMode("reject"); }}><XCircle className="size-4" aria-hidden />Reject Evidence</Button>
          {lock && <span className="text-xs text-[#6B7280]">{lock}</span>}
        </div>
        )}
      </div>

      {approver && (
        <Modal
          open={apMode === "reject"}
          onOpenChange={(o) => !o && !apBusy && setApMode(null)}
          title={apMode === "approve" ? (approver === "CMD" ? "Final approve this petrol claim?" : "Approve and send to CMD?") : "Reject this petrol claim?"}
          description={`${c.employee.name ?? "Employee"} · ${km(c.totals.distanceKm)} · ${inr(c.review?.verifiedAmount ?? c.totals.amount)}`}
          className="max-w-md"
          persistent
          footer={
            <>
              <Button variant="outline" onClick={() => setApMode(null)} disabled={apBusy}>Cancel</Button>
              <Button
                variant={apMode === "reject" ? "destructive" : "default"}
                loading={apBusy}
                disabled={apMode === "reject" && !reasonOk}
                onClick={() => {
                  const fail = (e: unknown) => { toast(errorMessage(e), "error"); detail.refetch(); setApMode(null); };
                  if (apMode === "approve") apApprove.mutate({ id: c.id, expectedRev: c.rev, ...(reason.trim() ? { remarks: reason.trim() } : {}) }, { onSuccess: () => { toast(approver === "CMD" ? "Petrol claim approved (final)." : "Petrol claim sent to CMD."); setApMode(null); }, onError: fail });
                  else if (reasonOk) apReject.mutate({ id: c.id, expectedRev: c.rev, reason: reason.trim() }, { onSuccess: () => { toast("Petrol claim rejected."); setApMode(null); }, onError: fail });
                }}
              >
                {apMode === "reject" ? "Reject" : approver === "CMD" ? "Final approve" : "Approve → CMD"}
              </Button>
            </>
          }
        >
          <label htmlFor="petrol-ap-reason" className="text-sm font-medium text-[#111827]">{apMode === "reject" ? <>Reason <span className="text-[#DC2626]">*</span></> : "Remarks (optional)"}</label>
          <Textarea id="petrol-ap-reason" value={reason} maxLength={REASON_MAX} rows={3} onChange={(e) => setReason(e.target.value)} placeholder={apMode === "reject" ? "Shown to the employee in the app" : "Optional note"} className="mt-1.5" />
          {apMode === "reject" && <p className={cn("mt-1 text-xs", reason.trim().length > 0 && !reasonOk ? "text-[#B42318]" : "text-[#6B7280]")}>{reason.trim().length}/{REASON_MAX} · at least {REASON_MIN} characters</p>}
        </Modal>
      )}

      {/* 2026-12-24 part approval: approve with an editable amount (up to the odometer amount, reason when changed). */}
      {approver && apMode === "approve" && (
        <ApproveAmountModal
          title={approver === "CMD" ? "Final approve this petrol claim?" : "Approve and send to CMD?"}
          description={`${c.employee.name ?? "Employee"} · ${km(c.totals.distanceKm)}`}
          claimed={c.totals.amount}
          current={c.review?.verifiedAmount ?? c.totals.amount}
          confirmLabel={approver === "CMD" ? "Final approve" : "Approve → CMD"}
          loading={apBusy}
          onClose={() => setApMode(null)}
          onConfirm={(amount, why) => apApprove.mutate({ id: c.id, expectedRev: c.rev, ...(amount != null ? { amount, reason: why } : {}) }, {
            onSuccess: () => { toast(approver === "CMD" ? "Petrol claim approved (final)." : "Petrol claim sent to CMD."); setApMode(null); },
            onError: (e) => { toast(errorMessage(e), "error"); detail.refetch(); setApMode(null); },
          })}
        />
      )}

      {mode === "verify" && (
        <ApproveAmountModal
          title="Verify this odometer evidence?"
          description={`${c.employee.name ?? "Employee"} · ${km(c.totals.distanceKm)} · sends it to the Operation Head, then CMD`}
          claimed={c.totals.amount}
          current={c.totals.amount}
          confirmLabel="Verify"
          loading={verify.isPending}
          blocked={!distance.ok}
          onClose={() => !busy && close()}
          onConfirm={(amount, why) => verify.mutate({ id: c.id, expectedRev: c.rev, ...(amount != null ? { amount, reason: why } : {}), ...(distance.changed && distance.km != null ? { approvedDistanceKm: distance.km, distanceReason: distReason.trim() } : {}) }, { onSuccess: done(amount != null ? `Evidence verified · ${inr(amount)} approved.` : "Evidence verified."), onError })}
        >
          <div className="space-y-2 rounded-lg border border-[#EEF0F3] p-3">
            <label className="block text-xs font-medium text-[#4B5563]">Approved distance (km)
              <input value={distText} onChange={(e) => setDistText(e.target.value)} inputMode="decimal" aria-label="Approved distance in km" className="mt-1 h-9 w-full rounded-md border border-[#D1D5DB] px-2 text-sm tabular-nums" />
            </label>
            <p className="text-[11px] text-[#6B7280]">Odometer distance {km(c.totals.distanceKm)} stays recorded as evidence. GPS distances are shown for comparison only and never fill this in.</p>
            {distance.changed ? (
              <label className="block text-xs font-medium text-[#4B5563]">Reason for a different distance <span className="text-[#DC2626]">*</span>
                <Textarea value={distReason} maxLength={500} rows={2} onChange={(e) => setDistReason(e.target.value)} className="mt-1" />
              </label>
            ) : null}
            {distance.problem ? <p className="text-xs text-[#B42318]">{distance.problem}</p> : null}
          </div>
        </ApproveAmountModal>
      )}

      <Modal
        open={mode === "correct" || mode === "reject"}
        onOpenChange={(o) => !o && !busy && close()}
        title={mode === "correct" ? "Request correction" : "Reject evidence"}
        description={`${c.employee.name ?? "Employee"} · evidence v${c.evidenceVersion}`}
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            <Button variant={mode === "reject" ? "destructive" : "default"} onClick={submit} loading={correct.isPending || reject.isPending} disabled={!reasonOk || needsJourney}>
              {mode === "correct" ? "Request correction" : "Reject evidence"}
            </Button>
          </>
        }
      >
        {mode === "correct" && (
          <div className="mb-3 grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-[#4B5563]">
              Journey
              <Select value={journeyId} onChange={(e) => setJourneyId(e.target.value)} aria-label="Journey">
                <option value="">Select journey</option>
                {c.journeys.map((j) => <option key={j.id} value={j.id}>Journey {j.seq}{j.kind === "RETURN" ? " (return)" : ""}</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium text-[#4B5563]">
              Reading
              <Select value={side} onChange={(e) => setSide(e.target.value as PetrolSide)} aria-label="Reading side">
                <option value="START">Start</option>
                <option value="END">End</option>
                <option value="BOTH">Both</option>
              </Select>
            </label>
          </div>
        )}
        <label htmlFor="petrol-reason" className="text-sm font-medium text-[#111827]">Reason <span className="text-[#DC2626]">*</span></label>
        <Textarea id="petrol-reason" value={reason} maxLength={REASON_MAX} rows={4} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the employee in the app" className="mt-1.5" />
        <p className={cn("mt-1 text-xs", reason.trim().length > 0 && !reasonOk ? "text-[#B42318]" : "text-[#6B7280]")}>{reason.trim().length}/{REASON_MAX} · at least {REASON_MIN} characters</p>
      </Modal>
    </Modal>
  );
}

/** Phase 9: GPS distances next to the odometer, never added to it and never used for money. */
function GpsDistanceBox({ c }: { c: PetrolClaim }) {
  const g = c.gpsDistance ?? null;
  const d = c.review?.distance ?? null;
  if (!g && !d) return null;
  const m = (v: number | null | undefined) => (v == null ? "Not available" : km(Math.round(v / 10) / 100));
  return (
    <div className="rounded-xl border border-[#EEF0F3] bg-[#FAFAFB] p-3 text-xs text-[#374151]">
      <p className="mb-2 font-semibold text-[#111827]">GPS distance (comparison only · not billing)</p>
      {g ? (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <span>Raw GPS: <b className="tabular-nums">{m(g.rawGpsM)}</b></span>
          <span>Ops-approved GPS: <b className="tabular-nums">{m(g.opsApprovedM)}</b></span>
          <span>Unverified gaps: <b className="tabular-nums">{m(g.unverifiedGapM)}</b>{g.unresolvedGaps ? ` · ${g.unresolvedGaps} to review` : ""}</span>
          <span>Road-matched (Google Roads): <b className="tabular-nums">{g.roadMatchedM == null ? "Not requested" : m(g.roadMatchedM)}</b></span>
        </div>
      ) : null}
      {g ? <p className="mt-1 text-[11px] text-[#9CA3AF]">{g.sessions} session(s) · distance rules v{g.distanceVersion}. Review gaps in Recce Sessions → Verify route.</p> : null}
      {d ? <p className="mt-2 border-t border-[#EEF0F3] pt-2">Approved at Verify: <b className="tabular-nums">{km(d.approvedKm)}</b> (odometer {km(d.odometerKm)}){d.reason ? ` · Reason: ${d.reason}` : ""}</p> : null}
    </div>
  );
}

function Fact({ label, value, provisional, note }: { label: string; value: string; provisional?: boolean; note?: string | null }) {
  return (
    <div className="rounded-xl border border-[#EEF0F3] bg-white p-3">
      <p className="text-xs text-[#6B7280]">{label}</p>
      <p className="text-lg font-bold tabular-nums text-[#111827]">{value}{provisional && <Provisional />}</p>
      {note && <p className="text-xs font-semibold text-[#4B5563]">{note}</p>}
    </div>
  );
}

const CHIPS: { key: keyof NonNullable<ReturnType<typeof usePetrolClaims>["data"]>["summary"]["counts"]; label: string; status: PetrolStatus }[] = [
  { key: "pendingVerification", label: "Pending Verification", status: "PENDING_VERIFICATION" },
  { key: "verified", label: "Verified", status: "VERIFIED" },
  { key: "correctionRequired", label: "Correction Required", status: "CORRECTION_REQUIRED" },
  { key: "rejected", label: "Rejected", status: "REJECTED" },
  { key: "incompleteTravel", label: "Incomplete Travel", status: "INCOMPLETE_TRAVEL" },
];

/** Petrol Claim tab of /recce-tracking: odometer evidence cross-checked against the Recce Engine petrol estimate. Not a payment. */
/** 2026-12-23: also embedded in Recce Bills (personId given): the person comes from Recce Bills. */
/** 2026-12-23: approver = Operation Head / CMD view (approve / reject at their stage; no Operations actions). */
export function PetrolClaimsPanel({ projectId, personId, approver, money }: { projectId: string; personId?: string; approver?: "HEAD" | "CMD"; money?: PetrolMoney }) {
  const toast = useToast();
  const bulkApprove = useApproverApprovePetrol();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [ownUser, setUserId] = useState("");
  const embedded = personId !== undefined;
  const userId = embedded ? personId : ownUser;
  const [mode, setMode] = useState<PetrolFilter["mode"]>("");
  const [status, setStatus] = useState<PetrolStatus | "">("");
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const q = usePetrolClaims(projectId, { userId: userId || undefined, mode: mode || undefined, status, ...rangeParams(range) });
  // Employees come from the unfiltered-by-person rows seen so far, so the person filter keeps its options after picking one.
  const [people, setPeople] = useState<Map<string, string>>(new Map());
  const [openId, setOpenId] = useState<string | null>(null);
  const d = q.data;
  const rows = d?.rows ?? [];
  if (d && rows.some((r) => !people.has(r.employee.id))) {
    const next = new Map(people);
    rows.forEach((r) => next.set(r.employee.id, r.employee.name ?? "Employee"));
    setPeople(next);
  }
  const opened = rows.find((r) => r.id === openId) ?? null;
  const mine = approver ? rows.filter((r) => r.approval?.stage === approver) : [];
  const mineAmount = mine.reduce((n, r) => n + (r.review?.verifiedAmount ?? r.totals.amount), 0);
  // One by one (each with its own revision check); failures are listed, the rest go through.
  const goBulk = async () => {
    setBulkBusy(true);
    let done = 0; const failed: string[] = [];
    for (const r of mine) {
      try { await bulkApprove.mutateAsync({ id: r.id, expectedRev: r.rev }); done += 1; }
      catch (e) { failed.push(`${r.employee.name ?? "Employee"}: ${errorMessage(e)}`); }
    }
    setBulkBusy(false); setBulkOpen(false);
    if (done) toast(`${done} petrol claim(s) ${approver === "CMD" ? "approved (final)" : "sent to CMD"}.`);
    if (failed.length) toast(`Not approved: ${failed.join("; ")}`, "error");
  };

  if (q.isPending) return <div className="space-y-3"><Skeleton className="h-8 w-96 rounded-full" /><Skeleton className="h-48 rounded-2xl" /></div>;
  if (q.isError || !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the petrol claims" />;
  const s = d.summary;

  return (
    <div className="space-y-4">
      {approver && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2">
          <span className="text-sm text-[#9A3412]">Waiting for {approver === "CMD" ? "CMD" : "the Operation Head"}: <b>{mine.length}</b> claim{mine.length === 1 ? "" : "s"} · <b>{inr(mineAmount)}</b></span>
          <Button size="sm" className="ml-auto bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={!mine.length} loading={bulkBusy} onClick={() => setBulkOpen(true)}>
            <CheckCircle2 className="size-4" aria-hidden />{approver === "CMD" ? "Final approve all" : "Approve all → CMD"} ({mine.length})
          </Button>
        </div>
      )}
      {/* 2026-12-24: inside Recce Bills only the table shows (person and Reset are in the Recce Bills filter row). */}
      {!embedded && (
      <div className="flex flex-wrap gap-2">
        {CHIPS.map((c) => {
          const v = STATUS_VIEW[c.status];
          const active = status === c.status;
          return (
            <button key={c.key} type="button" onClick={() => setStatus(active ? "" : c.status)} aria-pressed={active} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold", active ? "border-transparent shadow-sm" : "border-[#E5E7EB] bg-white")} style={{ color: v.color, background: active ? v.bg : undefined }}>
              {c.label}<b className="tabular-nums">{s.counts[c.key]}</b>
            </button>
          );
        })}
      </div>

      )}

      <div className={embedded ? "" : "rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm"}>
        {!embedded && (
        <div className="mb-4 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,11rem)_minmax(0,13rem)_minmax(0,11rem)_minmax(0,1fr)]">
          {!embedded && (
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Employee
            <Select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Employee">
              <option value="">Everyone</option>
              {[...people].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
          </label>
          )}
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Travel mode
            <Select value={mode ?? ""} onChange={(e) => setMode(e.target.value as PetrolFilter["mode"])} aria-label="Travel mode">
              <option value="">All modes</option>
              <option value="WITH_BIKE">With Bike</option>
              <option value="PUBLIC_TRANSPORT">Public Transport</option>
              <option value="BOTH">Both (Bike + Public Transport)</option>
              <option value="BIKE">Bike (older app)</option>
              <option value="WITHOUT_BIKE">Without Bike (older app)</option>
            </Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value as PetrolStatus | "")} aria-label="Verification status">
              <option value="">All statuses</option>
              {(Object.keys(STATUS_VIEW) as PetrolStatus[]).map((k) => <option key={k} value={k}>{STATUS_VIEW[k].label}</option>)}
            </Select>
          </label>
          <div className="min-w-0 [&_legend]:mb-1 [&_legend]:h-4">
            <DateRangeFilter label="Date range" value={range} onChange={setRange} />
          </div>
        </div>
        )}

        {rows.length === 0 ? (
          <EmptyState icon={Fuel} title="No petrol claims" description={userId || mode || status || range.from || range.to ? "No record matches these filters." : "Odometer evidence from the recce team appears here."} />
        ) : (
          <div className="overflow-auto rounded-xl border border-[#EEF0F3]">
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="bg-[#F9FAFB] text-xs uppercase tracking-wide text-[#6B7280]">
                <tr>
                  {["Employee", "Travel Mode", "Project Sessions", "Bike Journeys", "Actual Odometer KM", "Engine Petrol Amount", "Odometer Calculated Amount", "Difference", "Verification Status", ""].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3]">
                {rows.map((r) => {
                  const na = r.status === "NOT_APPLICABLE";
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="px-3 py-2 font-medium text-[#111827]">{r.employee.name ?? "Employee"}</td>
                      <td className="px-3 py-2">{MODE_LABEL[r.mode] ?? r.mode}</td>
                      <td className="px-3 py-2 tabular-nums">{r.sessions.length}</td>
                      <td className="px-3 py-2 tabular-nums">{na ? "-" : r.totals.closedJourneys}</td>
                      <td className="px-3 py-2 tabular-nums">{na ? "-" : km(r.totals.distanceKm)}{!na && r.totals.provisional && <Provisional />}</td>
                      <td className="px-3 py-2 tabular-nums">{r.engine?.amount != null ? inr(r.engine.amount) : NA}</td>
                      <td className="px-3 py-2 tabular-nums">{na ? "-" : inr(r.totals.amount)}{!na && r.totals.provisional && <Provisional />}{r.status === "VERIFIED" && r.review?.cutAmount ? <span className="block text-[11px] font-semibold text-[#B42318]">Approved {inr(r.review.verifiedAmount)} · {inr(r.review.cutAmount)} rejected</span> : null}{earlierBatches(r).length ? <span className="block text-[11px] font-semibold text-[#047857]">+ {inr(earlierBatches(r).reduce((n, b) => n + b.approved, 0))} approved earlier{earlierBatches(r).every((b) => !b.settlement.overflow || b.settlement.overflowPaidAt) ? " (paid)" : ""}</span> : null}</td>
                      <td className="px-3 py-2 tabular-nums">{na ? NA : (() => { const d = differenceView(r.difference); return <>{d.amount}{d.direction && <span className="block text-[11px] font-medium text-[#6B7280]">{d.direction}</span>}</>; })()}</td>
                      <td className="px-3 py-2"><StatusBadge c={r} /></td>
                      <td className="px-3 py-2"><Button size="sm" variant="outline" onClick={() => setOpenId(r.id)}>View Details</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {q.isFetching && !q.isPending && <p className="mt-2 flex items-center gap-1 text-xs text-[#6B7280]"><Clock3 className="size-3" aria-hidden />Refreshing…</p>}
      </div>

      {opened && <DetailModal key={opened.id} row={opened} approver={approver} money={money} onClose={() => setOpenId(null)} />}
      {approver && (
        <ConfirmDialog
          open={bulkOpen}
          onOpenChange={(o) => !o && !bulkBusy && setBulkOpen(false)}
          title={`${approver === "CMD" ? "Final approve" : "Approve and send to CMD"} ${mine.length} petrol claim(s) · ${inr(mineAmount)}?`}
          description={mine.map((r) => `${r.employee.name ?? "Employee"}: ${inr(r.review?.verifiedAmount ?? r.totals.amount)}`).join("; ")}
          confirmLabel={approver === "CMD" ? "Final approve all" : "Approve all"}
          loading={bulkBusy}
          onConfirm={() => void goBulk()}
        />
      )}
    </div>
  );
}
