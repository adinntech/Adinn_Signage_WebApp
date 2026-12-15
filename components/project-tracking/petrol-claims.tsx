"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Bike, CheckCircle2, ChevronDown, Clock3, Fuel, History, Info, MapPin, Route, Ruler, Scale, XCircle, type LucideIcon } from "lucide-react";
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
import {
  useRejectPetrol,
  usePetrolClaim,
  usePetrolClaims,
  usePetrolFileUrl,
  useRequestPetrolCorrection,
  useVerifyPetrol,
  type PetrolClaim,
  type PetrolEvidence,
  type PetrolFilter,
  type PetrolJourney,
  type PetrolSide,
  type PetrolStatus,
} from "@/lib/api/petrolClaims";
import { cn } from "@/lib/utils";
import { inr } from "./recce-bills";
import { TrackingMap, type MapCommand, type MapPerson } from "./tracking-map";
import { fmtAt } from "./ui";

const NA = "Not Available";
const STATUS_VIEW: Record<PetrolStatus, { label: string; color: string; bg: string }> = {
  INCOMPLETE_TRAVEL: { label: "Incomplete Travel", color: "#6B7280", bg: "#F3F4F6" },
  PENDING_VERIFICATION: { label: "Pending Verification", color: "#B45309", bg: "#FFFBEB" },
  VERIFIED: { label: "Verified", color: "#047857", bg: "#ECFDF5" },
  CORRECTION_REQUIRED: { label: "Correction Required", color: "#C2410C", bg: "#FFF7ED" },
  REJECTED: { label: "Rejected", color: "#B42318", bg: "#FEF3F2" },
  NOT_APPLICABLE: { label: "Public Transport – no odometer", color: "#4B5563", bg: "#F3F4F6" },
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
const MODE_LABEL: Record<string, string> = { BIKE: "Bike", PUBLIC_TRANSPORT: "Public Transport" };
const ACTION_LABEL: Record<string, string> = { VERIFIED: "Verified", CORRECTION_REQUESTED: "Correction requested", REJECTED: "Rejected" };
const REASON_MIN = 5;
const REASON_MAX = 500;

const flagText = (f: string) => FLAG_LABEL[f] ?? f.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const km = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "-" : `${n.toLocaleString("en-IN", { maximumFractionDigits: 1 })} km`);
const signed = (n: number | null | undefined) => (n == null ? NA : `${n < 0 ? "-" : n > 0 ? "+" : ""}${inr(Math.abs(n))}`);

function StatusBadge({ c }: { c: PetrolClaim }) {
  const pending = c.state === "RETURN_TRAVEL_PENDING" && c.status === "INCOMPLETE_TRAVEL";
  const v = pending ? { label: "Return Travel Pending", color: "#B45309", bg: "#FFFBEB" } : STATUS_VIEW[c.status];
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
  if (c.status === "VERIFIED") return "Already verified.";
  if (c.status === "CORRECTION_REQUIRED") return "Waiting for the employee to correct the readings.";
  if (c.status === "REJECTED") return "Evidence was rejected.";
  return "Public transport has no odometer evidence to verify.";
}

function OdometerPhoto({ claimId, ev, label }: { claimId: string; ev: PetrolEvidence; label: string }) {
  const { url, failed, loading } = usePetrolFileUrl(claimId, ev.photo.id);
  const [zoom, setZoom] = useState(false);
  return (
    <>
      {loading ? (
        <Skeleton className="h-36 w-full rounded-lg" />
      ) : failed || !url ? (
        <p className="grid h-36 place-items-center rounded-lg bg-[#FEF3F2] text-xs text-[#B42318]">Could not load photo.</p>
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

function DetailModal({ row, onClose }: { row: PetrolClaim; onClose: () => void }) {
  const toast = useToast();
  const detail = usePetrolClaim(row.id);
  const c = detail.data ?? row; // the row already carries everything but `history`
  const verify = useVerifyPetrol();
  const correct = useRequestPetrolCorrection();
  const reject = useRejectPetrol();
  const [mode, setMode] = useState<"verify" | "correct" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [journeyId, setJourneyId] = useState("");
  const [side, setSide] = useState<PetrolSide>("BOTH");
  const busy = verify.isPending || correct.isPending || reject.isPending;
  const lock = lockReason(c);
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;
  const needsJourney = mode === "correct" && !journeyId;

  const close = () => { setMode(null); setReason(""); setJourneyId(""); setSide("BOTH"); };
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.code === "STALE_TRAVEL_RECORD") toast("This travel record changed. It has been refreshed; please review it again.", "error");
    else toast(errorMessage(e), "error");
    detail.refetch();
    close();
  };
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

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="Odometer distance" value={km(c.totals.distanceKm)} provisional={c.totals.provisional} />
          <Fact label={`Odometer amount (${inr(c.rate.perKm)}/km)`} value={inr(c.totals.amount)} provisional={c.totals.provisional} />
          <Fact label="Engine Petrol Estimate" value={engineText} />
          <Fact label="Difference" value={signed(c.difference)} provisional={c.totals.provisional && c.difference != null} />
        </div>

        {c.mode === "PUBLIC_TRANSPORT" || c.status === "NOT_APPLICABLE" ? (
          <p className="rounded-lg bg-[#F3F4F6] px-3 py-2 text-sm text-[#4B5563]">Public Transport – no odometer evidence for this person.</p>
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
                  <b>{ACTION_LABEL[h.action] ?? h.action}</b>{h.by ? ` · ${h.by}` : ""}{h.role ? ` (${h.role})` : ""}{h.evidenceVersion != null ? ` · evidence v${h.evidenceVersion}` : ""}
                  <span className="block text-xs text-[#6B7280]">{fmtAt(h.at)}</span>
                  {h.reason && <span className="block whitespace-pre-wrap text-xs text-[#B42318]">Reason: {h.reason}</span>}
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF0F3] pt-3">
          <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={!!lock || busy} onClick={() => setMode("verify")}><CheckCircle2 className="size-4" aria-hidden />Verify Evidence</Button>
          <Button size="sm" variant="outline" disabled={!!lock || busy} onClick={() => { setReason(""); setJourneyId(c.journeys.find((j) => j.status === "CLOSED")?.id ?? ""); setSide("BOTH"); setMode("correct"); }}>Request Correction</Button>
          <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" disabled={!!lock || busy} onClick={() => { setReason(""); setMode("reject"); }}><XCircle className="size-4" aria-hidden />Reject Evidence</Button>
          {lock && <span className="text-xs text-[#6B7280]">{lock}</span>}
        </div>
      </div>

      <ConfirmDialog
        open={mode === "verify"}
        onOpenChange={(o) => !o && !busy && close()}
        title="Verify this odometer evidence?"
        confirmLabel="Verify Evidence"
        loading={verify.isPending}
        onConfirm={submit}
      >
        <div className="space-y-1.5 text-sm text-[#374151]">
          <p><b>{c.employee.name ?? "Employee"}</b> · {km(c.totals.distanceKm)} · {inr(c.totals.amount)}</p>
          <p className="text-[#6B7280]">Verification only confirms the odometer evidence. It does not change any payment, suspense or Recce Engine figure.</p>
        </div>
      </ConfirmDialog>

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

function Card({ icon: Icon, color, label, value, sub }: { icon: LucideIcon; color: string; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[#EEF0F3] bg-white p-3.5 shadow-sm">
      <span className="grid size-11 shrink-0 place-items-center rounded-full" style={{ background: `${color}14`, color }}><Icon className="size-5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-[#4B5563]">{label}</p>
        <p className="text-xl font-bold leading-tight tabular-nums text-[#111827]">{value}</p>
        {sub && <p className="text-[11px] text-[#6B7280]">{sub}</p>}
      </div>
    </div>
  );
}

function Fact({ label, value, provisional }: { label: string; value: string; provisional?: boolean }) {
  return (
    <div className="rounded-xl border border-[#EEF0F3] bg-white p-3">
      <p className="text-xs text-[#6B7280]">{label}</p>
      <p className="text-lg font-bold tabular-nums text-[#111827]">{value}{provisional && <Provisional />}</p>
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
export function PetrolClaimsPanel({ projectId }: { projectId: string }) {
  const [userId, setUserId] = useState("");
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

  if (q.isPending) return <div className="space-y-3"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div><Skeleton className="h-48 rounded-2xl" /></div>;
  if (q.isError || !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the petrol claims" />;
  const s = d.summary;
  const anyProvisional = rows.some((r) => r.totals.provisional);

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-sm text-[#1D4ED8]">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />For cross-verification only. Existing Recce Engine and suspense calculations remain unchanged.
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card icon={Fuel} color="#2563EB" label="Engine Petrol Estimate" value={s.engineAmount == null ? NA : inr(s.engineAmount)} sub={s.engineUnavailable > 0 ? `${s.engineUnavailable} employee(s) without an engine figure` : "Recce Engine"} />
        <Card icon={Ruler} color="#0D9488" label="Odometer Distance" value={km(s.odometerDistanceKm)} sub={anyProvisional ? "includes provisional" : undefined} />
        <Card icon={Bike} color="#9333EA" label="Odometer Calculated Amount" value={inr(s.odometerAmount)} sub={`${inr(d.ratePerKm)}/km${anyProvisional ? " · includes provisional" : ""}`} />
        <Card icon={Scale} color="#F59E0B" label="Difference" value={signed(s.difference)} sub={s.difference == null ? undefined : `Informational · ${s.comparableEmployees} comparable employee(s)`} />
      </div>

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

      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Employee
            <Select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Employee">
              <option value="">Everyone</option>
              {[...people].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Travel mode
            <Select value={mode ?? ""} onChange={(e) => setMode(e.target.value as PetrolFilter["mode"])} aria-label="Travel mode">
              <option value="">All modes</option>
              <option value="BIKE">Bike</option>
              <option value="PUBLIC_TRANSPORT">Public Transport</option>
              <option value="BOTH">Both</option>
            </Select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value as PetrolStatus | "")} aria-label="Verification status">
              <option value="">All statuses</option>
              {(Object.keys(STATUS_VIEW) as PetrolStatus[]).map((k) => <option key={k} value={k}>{STATUS_VIEW[k].label}</option>)}
            </Select>
          </label>
          <div className="space-y-1 text-xs font-medium text-[#4B5563]">
            Date range
            <DateRangeFilter label="Date range" value={range} onChange={setRange} />
          </div>
        </div>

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
                      <td className="px-3 py-2 tabular-nums">{na ? "-" : inr(r.totals.amount)}{!na && r.totals.provisional && <Provisional />}</td>
                      <td className="px-3 py-2 tabular-nums">{na ? NA : signed(r.difference)}</td>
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

      {opened && <DetailModal key={opened.id} row={opened} onClose={() => setOpenId(null)} />}
    </div>
  );
}
