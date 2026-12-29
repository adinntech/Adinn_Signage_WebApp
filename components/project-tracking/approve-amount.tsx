"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * 2026-12-24 part approval: the amount line of a bill / petrol claim. Cut = claimed − approved, shown as rejected.
 * Backend figures only.
 */
export function AmountCut({ claimed, approved, className }: { claimed: number | null | undefined; approved: number; className?: string }) {
  if (claimed == null || claimed <= approved) return null;
  return (
    <span className={className ?? "inline-flex flex-wrap items-center gap-1.5 rounded-full bg-[#FEF3F2] px-2.5 py-0.5 text-xs font-semibold text-[#B42318]"}>
      Part approved · {inr(approved)} of <s className="font-medium">{inr(claimed)}</s> · {inr(claimed - approved)} rejected
    </span>
  );
}

/**
 * Verify / approve with an editable amount (Operations, Operation Head, CMD). Leaving the amount as it is approves it unchanged;
 * a different amount (at most the claimed amount) needs a reason and the rest is rejected. The backend checks the same rules.
 */
export function ApproveAmountModal({ title, description, claimed, current, confirmLabel, loading, onClose, onConfirm, children, blocked = false }: {
  title: string; description?: string; claimed: number; current: number; confirmLabel: string; loading?: boolean;
  /** Extra fields in `children` that are not valid yet (keeps Confirm disabled). */
  blocked?: boolean;
  onClose: () => void; onConfirm: (amount: number | undefined, reason: string | undefined) => void; children?: ReactNode;
}) {
  const [text, setText] = useState(current.toFixed(2));
  const [reason, setReason] = useState("");
  const value = Number(text);
  const valid = text.trim() !== "" && Number.isFinite(value) && value > 0 && /^\d+(\.\d{1,2})?$/.test(text.trim());
  const changed = valid && Math.round(value * 100) !== Math.round(current * 100);
  const tooMuch = valid && Math.round(value * 100) > Math.round(claimed * 100);
  const cut = valid && !tooMuch ? Math.max(0, Math.round((claimed - value) * 100) / 100) : 0;
  const reasonOk = !changed || reason.trim().length >= 5;
  const ok = valid && !tooMuch && reasonOk && !blocked;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && !loading && onClose()}
      title={title}
      description={description}
      className="max-w-md"
      persistent
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button className="bg-[#16A34A] text-white hover:bg-[#15803D]" loading={loading} disabled={!ok} onClick={() => onConfirm(changed ? value : undefined, changed ? reason.trim() : undefined)}>
            {confirmLabel}{valid && !tooMuch ? ` ${inr(value)}` : ""}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-xs text-[#6B7280]">Claimed</p><p className="font-bold tabular-nums text-navy">{inr(claimed)}</p></div>
          <div className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-xs text-[#6B7280]">Approved so far</p><p className="font-bold tabular-nums text-[#047857]">{inr(current)}</p></div>
        </div>
        <label className="block space-y-1 text-sm font-medium text-[#111827]">
          Amount to approve (₹) <span className="text-[#DC2626]">*</span>
          <Input inputMode="decimal" format="decimal" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!valid || tooMuch} />
        </label>
        {!valid && <p className="text-xs text-[#B42318]">Enter an amount above zero (at most 2 decimals).</p>}
        {tooMuch && <p className="text-xs text-[#B42318]">The amount cannot be more than the claimed {inr(claimed)}.</p>}
        {valid && !tooMuch && (
          cut > 0
            ? <p className="rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318]"><b>{inr(value)}</b> approved · <b>{inr(cut)}</b> will be rejected</p>
            : <p className="rounded-lg bg-[#ECFDF5] px-3 py-2 text-sm text-[#047857]">Full amount {inr(value)} approved</p>
        )}
        {changed && (
          <label className="block space-y-1 text-sm font-medium text-[#111827]">
            Reason for the change <span className="text-[#DC2626]">*</span>
            <Textarea value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} placeholder="Why this amount (shown to the person)" />
            {!reasonOk && <span className="block text-xs font-normal text-[#B42318]">At least 5 characters.</span>}
          </label>
        )}
      </div>
    </Modal>
  );
}
