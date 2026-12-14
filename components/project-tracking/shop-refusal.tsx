"use client";

import { useState } from "react";
import { Ban, CheckCircle2, ChevronDown, Clock3, History, ImageIcon, MapPin, Mic, Play, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { REFUSAL_LABEL, ROLE_LABEL, useApproveRefusal, useRefusalFileUrl, useRejectRefusal, useRevertRefusal, useShopRefusals, type RefusalStatus, type ShopRefusal } from "@/lib/api/shopRefusal";
import { cn } from "@/lib/utils";
import { inr } from "./recce-bills";
import { fmtAt } from "./ui";

/** Client Servicing OR Recce Operations / Coordinator (Super Admin too) decide and revert; the backend enforces the same. */
const DECIDERS = new Set(["CLIENT_SERVICING", "OPERATIONS", "RECCE_COORDINATOR", "SUPER_ADMIN"]);
const REASON_MIN = 5;
const REASON_MAX = 500;
const rupees = (paise: number | null | undefined) => (paise == null ? null : paise / 100);

const TONE: Record<RefusalStatus, string> = {
  PENDING_REVIEW: "bg-[#FFFBEB] text-[#B45309]",
  APPROVED: "bg-[#FEF2F2] text-[#B91C1C]",
  REJECTED: "bg-[#F3F4F6] text-[#374151]",
  REVERTED: "bg-[#EFF6FF] text-[#1D4ED8]",
};

export function RefusalBadge({ status }: { status: RefusalStatus }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[status])}>
      <Ban className="size-3" aria-hidden />
      {REFUSAL_LABEL[status]}
    </span>
  );
}

const FLAG_LABEL: Record<string, string> = {
  GPS_UNVERIFIED: "GPS accuracy above 50 m",
  GPS_WEAK: "Weak GPS (above 200 m)",
  NO_SHOP_LOCATION: "Shop location not on record",
};

/** The visit photo, fetched through the authorised route when the reviewer opens it. */
function VisitPhoto({ r }: { r: ShopRefusal }) {
  const [on, setOn] = useState(false);
  const { url, failed, loading } = useRefusalFileUrl(r.id, r.photo?.id ?? "", on && !!r.photo);
  if (!r.photo) return <p className="text-xs text-[#B91C1C]">No visit photo on record.</p>;
  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)} className="grid h-40 w-full place-items-center rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] text-sm font-semibold text-[#2563EB] hover:bg-[#F3F4F6] sm:w-56">
        <span className="flex items-center gap-1.5"><ImageIcon className="size-4" aria-hidden />View visit photo</span>
      </button>
    );
  }
  if (loading) return <Skeleton className="h-40 w-full rounded-xl sm:w-56" />;
  if (failed || !url) return <p className="text-xs text-[#B91C1C]">Could not load the visit photo.</p>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element -- authorised blob URL */}
      <img src={url} alt="Shop visit proof" className="h-40 w-full rounded-xl object-cover shadow-sm ring-1 ring-[#EEF0F3] sm:w-56" />
    </a>
  );
}

function Voice({ refusalId, file }: { refusalId: string; file: { id: string; name: string } }) {
  const [on, setOn] = useState(false);
  const { url, failed, loading } = useRefusalFileUrl(refusalId, file.id, on);
  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2 py-1 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]">
        <Play className="size-3.5" aria-hidden /> <Mic className="size-3.5 text-[#6B7280]" aria-hidden /> {file.name}
      </button>
    );
  }
  if (loading) return <Skeleton className="h-9 w-64 rounded-lg" />;
  if (failed || !url) return <p className="text-xs text-[#B91C1C]">Could not load this voice note.</p>;
  return <audio controls autoPlay src={url} className="h-9 max-w-full" aria-label={`Voice note ${file.name}`} />;
}

const who = (a: { by: string | null; role: string | null } | null) => (a ? [a.by ?? "-", a.role ? ROLE_LABEL[a.role] ?? a.role : null].filter(Boolean).join(" · ") : "-");

function Entitlement({ r }: { r: ShopRefusal }) {
  const e = r.entitlement;
  if (!e || r.channel !== "VENDOR") return <p className="text-xs text-[#6B7280]">In-house recce: no vendor refusal payment.</p>;
  if (e.status === "NONE") return <p className="text-xs text-[#6B7280]">No refusal payment until the visit proof is approved.</p>;
  if (e.status === "RATE_UNAVAILABLE") return <p className="text-xs font-semibold text-[#B45309]">Approved, but no vendor rate is on record for this shop: refusal amount not calculated.</p>;
  if (e.status === "WITHDRAWN") return <p className="text-xs text-[#1D4ED8]">Refusal payment withdrawn on revert (was {inr(rupees(r.revert?.previousEntitlement?.amountPaise ?? e.amountPaise))}).</p>;
  return <p className="text-xs font-semibold text-[#047857]">Refusal payment: {e.percent}% of {inr(rupees(e.ratePaise))} = {inr(rupees(e.amountPaise))} (paid only after the project is completed)</p>;
}

function RefusalItem({ r, canDecide, latest, onApprove, onReject, onRevert }: { r: ShopRefusal; canDecide: boolean; latest: boolean; onApprove: () => void; onReject: () => void; onRevert: () => void }) {
  const [history, setHistory] = useState(false);
  return (
    <li className={cn("rounded-xl border p-3", latest ? "border-[#EEF0F3] bg-white" : "border-dashed border-[#E5E7EB] bg-[#FAFAFA]")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RefusalBadge status={r.status} />
          <span className="text-xs text-[#6B7280]">Submitted {fmtAt(r.submittedAt)} by {r.submittedBy ?? "-"} ({r.channel === "VENDOR" ? "Vendor" : "In-house"})</span>
        </div>
        {canDecide && (
          <div className="flex gap-2">
            {r.status === "PENDING_REVIEW" && (
              <>
                <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" onClick={onReject}><XCircle className="size-4" aria-hidden />Reject</Button>
                <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" onClick={onApprove}><CheckCircle2 className="size-4" aria-hidden />Approve</Button>
              </>
            )}
            {r.status === "APPROVED" && (
              <Button size="sm" variant="outline" className="border-[#93C5FD] text-[#1D4ED8] hover:bg-[#EFF6FF]" onClick={onRevert}><RotateCcw className="size-4" aria-hidden />Revert Refusal</Button>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-[14rem_1fr]">
        <VisitPhoto r={r} />
        <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
          <div><dt className="text-[#6B7280]">Refusal reason</dt><dd className="font-semibold text-[#111827]">{r.reasonLabel}</dd></div>
          <div>
            <dt className="text-[#6B7280]">Photo GPS</dt>
            <dd className="font-semibold text-[#111827]">
              {r.gps.lat != null && r.gps.lng != null ? (
                <a className="inline-flex items-center gap-1 text-[#2563EB] hover:underline" href={`https://www.google.com/maps?q=${r.gps.lat},${r.gps.lng}`} target="_blank" rel="noreferrer">
                  <MapPin className="size-3.5" aria-hidden />{r.gps.lat.toFixed(5)}, {r.gps.lng.toFixed(5)}
                </a>
              ) : "-"}
              {r.gps.accuracy != null && <span className="font-normal text-[#6B7280]"> · ±{Math.round(r.gps.accuracy)} m</span>}
            </dd>
          </div>
          <div><dt className="text-[#6B7280]">Photo taken</dt><dd className="font-semibold text-[#111827]">{fmtAt(r.photoCapturedAt)}</dd></div>
          <div><dt className="text-[#6B7280]">GPS read</dt><dd className="font-semibold text-[#111827]">{fmtAt(r.gps.gpsAt)}</dd></div>
          <div>
            <dt className="text-[#6B7280]">Distance from shop location</dt>
            <dd className="font-semibold text-[#111827]">{r.distanceM != null ? `≈ ${r.distanceM.toLocaleString("en-IN")} m (straight line)` : "Shop location not available"}</dd>
          </div>
          <div><dt className="text-[#6B7280]">Contact confirmed</dt><dd className="font-semibold text-[#111827]">{fmtAt(r.contact.confirmedAt)}{r.contact.cycle > 0 ? ` · verification ${r.contact.cycle + 1}` : ""}</dd></div>
          {r.remarks && <div className="sm:col-span-2"><dt className="text-[#6B7280]">Remarks</dt><dd className="whitespace-pre-wrap break-words text-[#111827]">{r.remarks}</dd></div>}
          {r.voice.length > 0 && <div className="flex flex-wrap gap-2 sm:col-span-2">{r.voice.map((v) => <Voice key={v.id} refusalId={r.id} file={v} />)}</div>}
          {r.flags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 sm:col-span-2">
              {r.flags.map((f) => <span key={f} className="inline-flex items-center gap-1 rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]"><ShieldAlert className="size-3" aria-hidden />{FLAG_LABEL[f] ?? f}</span>)}
            </div>
          )}
          <p className="text-[11px] text-[#6B7280] sm:col-span-2">GPS and the photo support the visit; the reviewer decides whether the visit is accepted.</p>
          {r.approval && <div className="sm:col-span-2"><dt className="text-[#6B7280]">Approved</dt><dd className="text-[#047857]"><b>{who(r.approval)}</b> · {fmtAt(r.approval.at)}{r.approval.note ? ` · ${r.approval.note}` : ""}</dd></div>}
          {r.rejection && <div className="sm:col-span-2"><dt className="text-[#6B7280]">Rejected</dt><dd className="text-[#B42318]"><b>{who(r.rejection)}</b> · {fmtAt(r.rejection.at)} · <span className="whitespace-pre-wrap">{r.rejection.note}</span></dd></div>}
          {r.revert && <div className="sm:col-span-2"><dt className="text-[#6B7280]">Reverted</dt><dd className="text-[#1D4ED8]"><b>{who(r.revert)}</b> · {fmtAt(r.revert.at)} · <span className="whitespace-pre-wrap">{r.revert.reason}</span></dd></div>}
          <div className="sm:col-span-2"><Entitlement r={r} /></div>
        </dl>
      </div>
      <button type="button" onClick={() => setHistory((h) => !h)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]" aria-expanded={history}>
        <History className="size-3.5" aria-hidden />History ({r.events.length})
        <ChevronDown className={cn("size-3.5 transition-transform", history && "rotate-180")} aria-hidden />
      </button>
      {history && (
        <ol className="mt-2 space-y-1.5 rounded-lg bg-[#F9FAFB] p-2.5">
          {[...r.events].reverse().map((e, i) => (
            <li key={`${e.at}-${i}`} className="text-xs text-[#374151]">
              <b>{e.kind.charAt(0) + e.kind.slice(1).toLowerCase()}</b> · {who(e)} · {fmtAt(e.at)}
              {e.note && <span className="block whitespace-pre-wrap text-[#6B7280]">{e.note}</span>}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** Shop Refusal review of one shop (Recce Tracking shop panel): evidence, approve / reject, Revert Refusal, history. */
export function ShopRefusalCard({ siteId }: { siteId: string }) {
  const toast = useToast();
  const { user } = useAuth();
  const q = useShopRefusals(siteId);
  const approve = useApproveRefusal();
  const reject = useRejectRefusal();
  const revert = useRevertRefusal();
  const [approving, setApproving] = useState<ShopRefusal | null>(null);
  const [rejecting, setRejecting] = useState<ShopRefusal | null>(null);
  const [reverting, setReverting] = useState<ShopRefusal | null>(null);
  const [reason, setReason] = useState("");
  const canDecide = !!user && DECIDERS.has(user.role);
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;
  const busy = approve.isPending || reject.isPending || revert.isPending;

  if (q.isPending) return <Skeleton className="h-24 rounded-2xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the shop refusal" />;
  const d = q.data;
  if (d.items.length === 0) return null; // never refused: nothing to show
  const latest = d.items[0]!;

  const done = (msg: string, close: () => void) => ({
    onSuccess: (r: ShopRefusal) => { toast(r.replayed ? "Already done." : msg); close(); setReason(""); },
    onError: (e: unknown) => { toast(errorMessage(e), "error"); close(); },
  });

  return (
    <section className={cn("rounded-2xl border bg-white p-4 shadow-sm", latest.status === "PENDING_REVIEW" ? "border-[#FCD34D]" : "border-[#EEF0F3]")} aria-label="Shop refusal review">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#111827]"><Ban className="size-4 text-[#B91C1C]" aria-hidden /> Shop Refusal Review</h3>
          <p className="text-xs text-[#6B7280]">{d.shop.name ?? "-"} #{d.shop.siteCode}{d.shop.vendorName ? ` · ${d.shop.vendorName}` : ""}</p>
        </div>
        <RefusalBadge status={latest.status} />
      </div>
      <ol className="mt-3 space-y-3">
        {d.items.map((r, i) => (
          <RefusalItem
            key={r.id}
            r={r}
            latest={i === 0}
            canDecide={canDecide && i === 0}
            onApprove={() => setApproving(r)}
            onReject={() => { setReason(""); setRejecting(r); }}
            onRevert={() => { setReason(""); setReverting(r); }}
          />
        ))}
      </ol>
      {(q.isFetching || busy) && <p className="mt-2 flex items-center gap-1 text-xs text-[#6B7280]"><Clock3 className="size-3" aria-hidden />Refreshing…</p>}

      <ConfirmDialog
        open={!!approving}
        onOpenChange={(o) => !o && !approve.isPending && setApproving(null)}
        title="Approve this shop refusal?"
        confirmLabel="Approve refusal"
        loading={approve.isPending}
        onConfirm={() => approving && approve.mutate({ id: approving.id, expectedRev: approving.rev }, done("Refusal approved.", () => setApproving(null)))}
      >
        <p className="text-sm text-[#374151]">The visit proof is accepted: the shop counts as resolved (not as a completed recce){approving?.channel === "VENDOR" ? " and the vendor becomes eligible for 50% of the shop rate, paid after the project is completed" : ""}.</p>
      </ConfirmDialog>

      <Modal
        open={!!rejecting}
        onOpenChange={(o) => !o && !reject.isPending && setRejecting(null)}
        title="Reject shop refusal"
        description={rejecting ? `${d.shop.name ?? ""} #${d.shop.siteCode} · ${rejecting.reasonLabel}` : undefined}
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={reject.isPending}>Cancel</Button>
            <Button variant="destructive" loading={reject.isPending} disabled={!reasonOk} onClick={() => rejecting && reject.mutate({ id: rejecting.id, expectedRev: rejecting.rev, reason: reason.trim() }, done("Refusal rejected.", () => setRejecting(null)))}>Reject refusal</Button>
          </>
        }
      >
        <ReasonField id="refusal-reject-reason" value={reason} onChange={setReason} placeholder="Tell the recce person why the visit proof is not accepted (shown in the app)" />
      </Modal>

      <Modal
        open={!!reverting}
        onOpenChange={(o) => !o && !revert.isPending && setReverting(null)}
        title="Revert Shop Refusal?"
        description="This will reopen the shop for normal Recce, require fresh contact verification, and withdraw the existing refusal payment eligibility."
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={() => setReverting(null)} disabled={revert.isPending}>Cancel</Button>
            <Button loading={revert.isPending} disabled={!reasonOk} onClick={() => reverting && revert.mutate({ id: reverting.id, expectedRev: reverting.rev, reason: reason.trim() }, done("Refusal reverted. The shop is reopened for recce.", () => setReverting(null)))}>Confirm Revert</Button>
          </>
        }
      >
        {reverting && (
          <div className="mb-3 space-y-1 text-sm text-[#374151]">
            <p><b>{d.shop.name ?? "-"}</b> #{d.shop.siteCode}</p>
            <p>Refusal reason: <b>{reverting.reasonLabel}</b></p>
            <p>Approved: {who(reverting.approval)} · {fmtAt(reverting.approval?.at ?? null)}</p>
            <Entitlement r={reverting} />
          </div>
        )}
        <ReasonField id="refusal-revert-reason" value={reason} onChange={setReason} placeholder="Why is the refusal reverted? (shown to the recce person)" />
      </Modal>
    </section>
  );
}

function ReasonField({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const n = value.trim().length;
  return (
    <>
      <label htmlFor={id} className="text-sm font-medium text-[#111827]">Reason <span className="text-[#DC2626]">*</span></label>
      <Textarea id={id} value={value} maxLength={REASON_MAX} rows={4} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="mt-1.5" />
      <p className={cn("mt-1 text-xs", n > 0 && n < REASON_MIN ? "text-[#B42318]" : "text-[#6B7280]")}>{n}/{REASON_MAX} · at least {REASON_MIN} characters</p>
    </>
  );
}
