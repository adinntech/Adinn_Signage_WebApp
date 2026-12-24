"use client";

import { useState } from "react";
import { AlertTriangle, Banknote, CheckCircle2, ChevronDown, Clock3, History, ImageIcon, IndianRupee, Mic, ReceiptIndianRupee, Undo2, Wallet, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangeFilter, EMPTY_RANGE, rangeParams, type DateRange } from "@/components/ui/date-range-filter";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useApproveReturn, useRecceReturns, useRejectReturn, useReturnFileUrl, type RecceReturn, type RecceReturnStatus, type ReturnFile } from "@/lib/api/recceReturns";
import { cn } from "@/lib/utils";
import { inr, Tile } from "./recce-bills";
import { fmtAt } from "./ui";

const STATUS_VIEW: Record<RecceReturnStatus, { label: string; color: string; bg: string }> = {
  PENDING: { label: "Pending Review", color: "#B45309", bg: "#FFFBEB" },
  POSTING: { label: "Posting", color: "#1D4ED8", bg: "#EFF6FF" },
  RETURNED: { label: "Verified · Returned", color: "#047857", bg: "#ECFDF5" },
  REJECTED: { label: "Rejected", color: "#B42318", bg: "#FEF3F2" },
};
const ACTION_LABEL: Record<string, string> = {
  SUBMITTED: "Submitted",
  EDITED: "Edited",
  RESUBMITTED: "Resubmitted",
  REJECTED: "Rejected",
  RETURNED: "Approved · Returned",
};
const plural = (n: number) => `${n} return${n === 1 ? "" : "s"}`;

function ReturnStatus({ ret }: { ret: RecceReturn }) {
  const v = STATUS_VIEW[ret.status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ color: v.color, background: v.bg }}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {ret.resubmitted ? "Resubmitted" : v.label}
    </span>
  );
}

const isAudio = (f: ReturnFile) => (f.mimeType ?? "").startsWith("audio/") || f.kind === "audio";

/** Opens one screenshot / voice note through the authorised route; nothing is fetched until the reviewer clicks it. */
function FileViewer({ returnId, file, onClose }: { returnId: string; file: ReturnFile; onClose: () => void }) {
  const { url, failed, loading } = useReturnFileUrl(returnId, file.id);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={file.name} className="max-w-3xl">
      <div className="grid min-h-48 place-items-center">
        {loading ? (
          <Skeleton className="h-72 w-full rounded-xl" />
        ) : failed || !url ? (
          <p className="text-sm text-[#B42318]">Could not open this file.</p>
        ) : isAudio(file) ? (
          <audio src={url} controls autoPlay className="w-full" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- blob URL from the authorised route; next/image cannot optimise it.
          <img src={url} alt={file.name} className="max-h-[70vh] w-auto rounded-lg object-contain" />
        )}
      </div>
    </Modal>
  );
}

function FileChips({ ret, files, onOpen }: { ret: RecceReturn; files: ReturnFile[]; onOpen: (f: ReturnFile) => void }) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => {
        const Icon = isAudio(f) ? Mic : ImageIcon;
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => onOpen(f)}
            className="inline-flex max-w-56 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6]"
            aria-label={`Open ${f.name} of ${ret.returnNo}`}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{f.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function ReturnHistory({ ret, onOpen }: { ret: RecceReturn; onOpen: (f: ReturnFile) => void }) {
  return (
    <div className="mt-3 grid gap-3 rounded-xl border border-[#EEF0F3] bg-[#F9FAFB] p-3 lg:grid-cols-2">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Versions</p>
        <ol className="space-y-2">
          {[...ret.versions].reverse().map((v) => (
            <li key={v.version} className="rounded-lg border border-[#EEF0F3] bg-white p-2.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-[#111827]">V{v.version}{v.version === ret.currentVersion ? " (current)" : ""}</b>
                <span className="tabular-nums font-semibold text-[#111827]">{inr(v.amount)}</span>
              </div>
              <p className="text-xs text-[#6B7280]">{fmtAt(v.submittedAt)}</p>
              {v.description && <p className="mt-1 whitespace-pre-wrap text-[#374151]">{v.description}</p>}
              <div className="mt-1.5"><FileChips ret={ret} files={[...v.files, ...v.voice]} onOpen={onOpen} /></div>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Activity</p>
        <ol className="space-y-1.5">
          {[...ret.events].reverse().map((e, i) => (
            <li key={`${e.at}-${i}`} className="text-sm text-[#374151]">
              <b>{ACTION_LABEL[e.action] ?? e.action}</b>
              {e.version != null ? ` · V${e.version}` : ""}
              {e.amount != null ? ` · ${inr(e.amount)}` : ""}
              {e.by ? ` · ${e.by}` : ""}
              <span className="block text-xs text-[#6B7280]">{fmtAt(e.at)}</span>
              {e.reason && <span className="block whitespace-pre-wrap text-xs text-[#B42318]">Reason: {e.reason}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function ReturnCard({ ret, onApprove, onReject, onOpen, readOnly }: { ret: RecceReturn; onApprove: () => void; onReject: () => void; onOpen: (f: ReturnFile) => void; readOnly?: boolean }) {
  const [history, setHistory] = useState(false);
  const notFit = ret.status === "PENDING" && ret.balance?.fits === false;
  return (
    <li className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-[#111827]">{ret.returnNo}</b>
            <ReturnStatus ret={ret} />
            {ret.currentVersion > 1 && <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#374151]">V{ret.currentVersion}</span>}
          </div>
          <p className="text-sm text-[#4B5563]">
            {ret.user.name ?? "In-house staff"} · Submitted {fmtAt(ret.submittedAt)}
            {ret.currentVersion > 1 ? ` · Last change ${fmtAt(ret.lastSubmittedAt)}` : ""}
          </p>
          {ret.description ? <p className="whitespace-pre-wrap text-sm text-[#111827]">{ret.description}</p> : <p className="text-sm italic text-[#9CA3AF]">No description</p>}
          <FileChips ret={ret} files={[...ret.files, ...ret.voice]} onOpen={onOpen} />
          {ret.status === "PENDING" && ret.balance && (
            <p className={cn("text-xs", notFit ? "text-[#B42318]" : "text-[#6B7280]")}>
              {ret.user.name ?? "Person"}&apos;s outstanding {inr(ret.balance.outstanding)} · can return now {inr(ret.balance.available)}
              {notFit ? " · more than can be returned now (pending bills come first)" : ""}
            </p>
          )}
          {ret.status === "REJECTED" && ret.rejection && (
            <p className="rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318]">
              Rejected by {ret.rejection.by ?? "Recce Operations"} on {fmtAt(ret.rejection.at)}: <span className="whitespace-pre-wrap">{ret.rejection.reason}</span>
            </p>
          )}
          {ret.status === "RETURNED" && ret.approval && (
            <p className="text-sm text-[#047857]">
              Verified by {ret.approval.by ?? "Recce Operations"} on {fmtAt(ret.approval.at)} · posted to suspense{ret.settlementRef ? ` (${ret.settlementRef})` : ""}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-row items-center gap-2 md:flex-col md:items-end">
          <p className="text-xl font-bold tabular-nums text-[#111827]">{inr(ret.amount)}</p>
          {ret.status === "PENDING" && readOnly && <span className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-semibold text-[#B45309]">Waiting Operations verification</span>}
          {ret.status === "PENDING" && !readOnly && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" onClick={onReject}>
                <XCircle className="size-4" aria-hidden />Reject
              </Button>
              <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" onClick={onApprove}>
                <CheckCircle2 className="size-4" aria-hidden />Verify
              </Button>
            </div>
          )}
        </div>
      </div>
      <button type="button" onClick={() => setHistory((h) => !h)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]" aria-expanded={history}>
        <History className="size-3.5" aria-hidden />History ({ret.versions.length} version{ret.versions.length === 1 ? "" : "s"})
        <ChevronDown className={cn("size-3.5 transition-transform", history && "rotate-180")} aria-hidden />
      </button>
      {history && <ReturnHistory ret={ret} onOpen={onOpen} />}
    </li>
  );
}

const REASON_MIN = 5;
const REASON_MAX = 500;

/** Return Amount tab of /recce-tracking: cash returned by in-house staff on the selected project; approve (= post) or reject each one. */
/** 2026-12-23: also embedded in Recce Bills (personId given): the person comes from Recce Bills and the money tiles there stay. */
/** 2026-12-23: readOnly = Operation Head / CMD view (no verify / reject; Operations only). */
export function RecceReturnsPanel({ projectId, personId, readOnly }: { projectId: string; personId?: string; readOnly?: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<RecceReturnStatus | "">(readOnly || personId !== undefined ? "" : "PENDING"); // 2026-12-24: person tab shows all (pending, returned, rejected)
  const [ownUser, setUserId] = useState("");
  const embedded = personId !== undefined;
  const userId = embedded ? personId : ownUser;
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const q = useRecceReturns(projectId, { status, userId: userId || undefined, ...rangeParams(range) });
  const approve = useApproveReturn();
  const reject = useRejectReturn();
  const [approving, setApproving] = useState<RecceReturn | null>(null);
  const [rejecting, setRejecting] = useState<RecceReturn | null>(null);
  const [reason, setReason] = useState("");
  const [viewing, setViewing] = useState<{ returnId: string; file: ReturnFile } | null>(null);
  const d = q.data;
  const people = d?.people ?? [];
  const money = d?.suspense?.scope === "PERSON" ? people.find((p) => p.id === userId)?.name ?? "Selected person" : "This project · all in-house staff";
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;

  const doApprove = () => {
    if (!approving) return;
    approve.mutate(
      { id: approving.id, expectedVersion: approving.currentVersion },
      {
        onSuccess: (r) => { toast(`${r.returnNo} approved; ${inr(r.amount)} posted as returned.`); setApproving(null); },
        onError: (e) => { toast(errorMessage(e), "error"); setApproving(null); },
      },
    );
  };
  const doReject = () => {
    if (!rejecting || !reasonOk) return;
    reject.mutate(
      { id: rejecting.id, expectedVersion: rejecting.currentVersion, reason: reason.trim() },
      {
        onSuccess: (r) => { toast(`${r.returnNo} rejected.`); setRejecting(null); setReason(""); },
        onError: (e) => toast(errorMessage(e), "error"),
      },
    );
  };

  if (q.isPending) return <div className="space-y-3"><div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div><Skeleton className="h-48 rounded-2xl" /></div>;
  if (q.isError || !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the cash returns" />;

  return (
    <div className="space-y-4">
      {/* Order: Outstanding, Issued, Settled, Pending Return, Returned, Rejected Return. Every figure is the backend's. */}
      {/* 2026-12-23: embedded in Recce Bills, its cards already show Pending / Returned / Rejected Return. */}
      {!embedded && <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        {!embedded && <Tile icon={Wallet} color="#DC2626" label="Outstanding Suspense" amount={d.suspense?.outstanding} sub={money} />}
        {!embedded && <Tile icon={Banknote} color="#2563EB" label="Issued Amount" amount={d.suspense?.issued} sub={money} />}
        {!embedded && <Tile icon={ReceiptIndianRupee} color="#0D9488" label="Settled Amount" amount={d.suspense?.settled} sub={d.suspense?.settled == null ? "Not available" : money} />}
        <Tile icon={Clock3} color="#F59E0B" label="Pending Return" amount={d.summary.pending.amount} sub={plural(d.summary.pending.count)} highlight={d.summary.pending.count > 0} />
        <Tile icon={Undo2} color="#16A34A" label="Returned Amount" amount={d.suspense?.returned} sub={d.suspense?.returned == null ? "Not available" : `${money} · ${plural(d.summary.returned.count)} approved here`} />
        <Tile icon={XCircle} color="#DC2626" label="Rejected Return" amount={d.summary.rejected.amount} sub={plural(d.summary.rejected.count)} />
      </div>}

      <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
        {/* 2026-12-24: embedded (no person column) = Bills layout: Status + full-width date range, bottoms aligned. */}
        <div className={cn("mb-4 grid gap-3", embedded ? "md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:items-end" : "items-start md:grid-cols-[minmax(0,12rem)_minmax(0,14rem)_minmax(0,1fr)]")}>
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            Status
            <Select value={status} onChange={(e) => setStatus(e.target.value as RecceReturnStatus | "")} aria-label="Return status">
              <option value="">All status</option>
              <option value="PENDING">Pending review</option>
              <option value="RETURNED">Verified · Returned</option>
              <option value="REJECTED">Rejected</option>
            </Select>
          </label>
          {!embedded && (
          <label className="space-y-1 text-xs font-medium text-[#4B5563]">
            In-house person
            <Select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="In-house person">
              <option value="">Everyone</option>
              {d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
          )}
          {embedded ? (
            <DateRangeFilter label="Submitted date" value={range} onChange={setRange} />
          ) : (
          <div className="min-w-0 [&_legend]:mb-1 [&_legend]:h-4">
            <DateRangeFilter label="Submitted date" value={range} onChange={setRange} />
          </div>
          )}
        </div>

        {d.returns.length === 0 ? (
          <EmptyState icon={IndianRupee} title="No cash returns" description={userId || range.from || range.to || status !== "PENDING" ? "No return matches these filters." : "Cash returned by the in-house recce team appears here."} />
        ) : (
          <ul className="space-y-3">
            {d.returns.map((r) => (
              <ReturnCard
                key={r.id}
                ret={r}
                readOnly={readOnly}
                onApprove={() => setApproving(r)}
                onReject={() => { setReason(""); setRejecting(r); }}
                onOpen={(file) => setViewing({ returnId: r.id, file })}
              />
            ))}
          </ul>
        )}
        {q.isFetching && !q.isPending && <p className="mt-2 flex items-center gap-1 text-xs text-[#6B7280]"><Clock3 className="size-3" aria-hidden />Refreshing…</p>}
      </div>

      <ConfirmDialog
        open={!!approving}
        onOpenChange={(o) => !o && !approve.isPending && setApproving(null)}
        title="Verify this cash return?"
        confirmLabel="Verify & post"
        loading={approve.isPending}
        onConfirm={doApprove}
      >
        {approving && (
          <div className="space-y-1.5 text-sm text-[#374151]">
            <p><b>{approving.returnNo}</b> · {approving.user.name ?? "In-house staff"} · V{approving.currentVersion}</p>
            <p>Return amount: <b className="tabular-nums">{inr(approving.amount)}</b></p>
            {approving.balance ? (
              <>
                <p>Current outstanding: <b className="tabular-nums">{inr(approving.balance.outstanding)}</b></p>
                <p>Outstanding after approval: <b className="tabular-nums">{inr(approving.balance.outstandingAfter)}</b></p>
                {approving.balance.fits === false && (
                  <p className="flex items-start gap-1.5 rounded-lg bg-[#FEF3F2] px-2.5 py-2 text-[#B42318]">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    More than can be returned now ({inr(approving.balance.available)}); the server will refuse it until pending bills are decided.
                  </p>
                )}
              </>
            ) : (
              <p className="text-[#6B7280]">Outstanding figures are not available from this server.</p>
            )}
            <p className="text-[#6B7280]">The amount is added to the person&apos;s returned suspense (oldest issued allocation first); issued and settled do not change. It cannot be undone here.</p>
          </div>
        )}
      </ConfirmDialog>

      <Modal
        open={!!rejecting}
        onOpenChange={(o) => !o && !reject.isPending && setRejecting(null)}
        title="Reject cash return"
        description={rejecting ? `${rejecting.returnNo} · ${rejecting.user.name ?? "In-house staff"} · ${inr(rejecting.amount)}` : undefined}
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={reject.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={doReject} loading={reject.isPending} disabled={!reasonOk}>Reject return</Button>
          </>
        }
      >
        <label htmlFor="return-reject-reason" className="text-sm font-medium text-[#111827]">Reason <span className="text-[#DC2626]">*</span></label>
        <Textarea
          id="return-reject-reason"
          value={reason}
          maxLength={REASON_MAX}
          rows={4}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Tell the in-house person what to fix (shown to them in the app)"
          className="mt-1.5"
        />
        <p className={cn("mt-1 text-xs", reason.trim().length > 0 && !reasonOk ? "text-[#B42318]" : "text-[#6B7280]")}>
          {reason.trim().length}/{REASON_MAX} · at least {REASON_MIN} characters
        </p>
      </Modal>

      {viewing && <FileViewer returnId={viewing.returnId} file={viewing.file} onClose={() => setViewing(null)} />}
    </div>
  );
}
