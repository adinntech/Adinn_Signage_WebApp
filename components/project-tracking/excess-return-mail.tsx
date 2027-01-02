"use client";

import { AlertTriangle, CheckCircle2, Lock, Send, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useSendExcessReturn, type ExcessPerson, type ExcessReturns } from "@/lib/api/inhouseAllowance";
// Same format as Recce Bills (kept here so the two files do not import each other).
const inr = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "-" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** 2027-01-01: the people whose excess return can be mailed (one person when the filter picks one). Backend decides "show". */
export const excessPeople = (data: ExcessReturns | undefined, userId: string) =>
  (data?.people ?? []).filter((p) => p.show && (!userId || p.userId === userId));

/** "Send excess return mail": only when a person has a verified bill and a verified return not mailed yet. */
export function ExcessReturnButton({ count, onClick }: { count: number; onClick: () => void }) {
  if (!count) return null;
  return (
    <Button size="sm" variant="outline" className="border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]" onClick={onClick}>
      <Send className="size-4" aria-hidden />Send excess return mail{count > 1 ? ` (${count})` : ""}
    </Button>
  );
}

/** Shown on a bill that went in an excess return mail: it can no longer be rejected / un-verified. */
export function ExcessLockTag() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#374151]" title="This bill is in the excess return mail sent to Accounts. It cannot be changed now.">
      <Lock className="size-3" aria-hidden />In return mail
    </span>
  );
}

function Recipients({ label, list }: { label: string; list: string[] }) {
  if (!list.length && label !== "To") return null;
  return (
    <div className="grid grid-cols-[48px_1fr] items-start gap-2 text-sm">
      <span className="pt-0.5 font-semibold text-[#6B7280]">{label}</span>
      <span className="flex flex-wrap gap-1.5">
        {list.length ? list.map((e) => <span key={e} className="rounded-md bg-[#F3F4F6] px-2 py-0.5 text-xs font-medium text-[#111827]">{e}</span>) : <span className="text-xs text-[#B91C1C]">Not set (Admin &gt; Mail settings: INHOUSE_ALLOWANCE)</span>}
      </span>
    </div>
  );
}

function PersonCard({ projectId, p, noRecipients }: { projectId: string; p: ExcessPerson; noRecipients: boolean }) {
  const toast = useToast();
  const send = useSendExcessReturn();
  const fig = (label: string, v: number, sub?: string, strong?: boolean) => (
    <div className={strong ? "rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3" : "rounded-xl border border-[#EEF0F3] p-3"}>
      <p className="text-xs font-medium text-[#6B7280]">{label}</p>
      <p className={strong ? "text-lg font-bold tabular-nums text-[#B91C1C]" : "text-base font-semibold tabular-nums text-[#111827]"}>{inr(v)}</p>
      {sub && <p className="text-[11px] text-[#6B7280]">{sub}</p>}
    </div>
  );
  const onSend = () =>
    send.mutate(
      { projectId, userId: p.userId },
      {
        onSuccess: (r) => toast(`Excess return mail sent to Accounts for ${r.name} (${r.requestId}).`),
        onError: (e) => toast(errorMessage(e), "error"),
      },
    );
  return (
    <section className="space-y-3 rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-[#111827]">
          {p.name}
          {p.employeeId && <span className="ml-1.5 text-xs font-normal text-[#6B7280]">({p.employeeId})</span>}
        </p>
        {p.lastMail && <span className="text-xs text-[#6B7280]">Last return mail {p.lastMail.requestId} · {p.lastMail.status === "SENT" ? "sent" : "failed"}</span>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {fig("Approved amount", p.approved)}
        {fig("Released amount", p.released)}
        {fig("Verified bills", p.bills, `${p.billCount} bill${p.billCount === 1 ? "" : "s"}`)}
        {fig("Amount to return", p.returnAmount, "Verified excess return", true)}
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label="Verified returns in this mail">
        {p.returns.map((r) => (
          <li key={r.id} className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#047857]">
            <Undo2 className="size-3" aria-hidden />{r.returnNo} · {inr(r.amount)}
          </li>
        ))}
      </ul>
      {p.blocked && (
        <p role="alert" className="flex items-start gap-2 rounded-lg bg-[#FFFBEB] px-3 py-2 text-sm text-[#B45309]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />{p.blocked}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F3F4F6] pt-3">
        <p className="flex items-center gap-1.5 text-xs text-[#6B7280]">
          <CheckCircle2 className="size-3.5 text-[#059669]" aria-hidden />After sending, these bills cannot be rejected or un-verified.
        </p>
        <Button size="sm" className="bg-[#DC2626] text-white hover:bg-[#B91C1C]" disabled={!p.canSend || noRecipients} loading={send.isPending} onClick={onSend}>
          <Send className="size-4" aria-hidden />Send to Accounts
        </Button>
      </div>
    </section>
  );
}

/** The mail details (recipients, subject, each person's figures) and one Send per person. Nothing is sent by opening it. */
export function ExcessReturnModal({ data, people, onClose }: { data: ExcessReturns; people: ExcessPerson[]; onClose: () => void }) {
  const noRecipients = !data.to.length;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Send excess return mail" description={`${data.project.code} · ${data.project.name} · mail to Accounts, one per person`} className="max-w-3xl">
      <div className="space-y-4">
        <div className="space-y-2 rounded-xl border border-[#EEF0F3] bg-[#F9FAFB] p-3">
          <Recipients label="To" list={data.to} />
          <Recipients label="Cc" list={data.cc} />
          <Recipients label="Bcc" list={data.bcc} />
          <div className="grid grid-cols-[48px_1fr] gap-2 text-sm">
            <span className="font-semibold text-[#6B7280]">Subject</span>
            <span className="text-[#111827]">{data.subject} - &lt;Request ID&gt;</span>
          </div>
        </div>
        {people.length ? (
          people.map((p) => <PersonCard key={p.userId} projectId={data.project.id} p={p} noRecipients={noRecipients} />)
        ) : (
          <p className="rounded-xl border border-[#EEF0F3] p-4 text-center text-sm text-[#6B7280]">No excess return waiting to be mailed.</p>
        )}
      </div>
    </Modal>
  );
}
