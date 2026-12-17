"use client";

import { useState } from "react";
import { CheckCircle2, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { allowanceNote, useBulkApprove, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { inr } from "@/components/ops/plan/leg-card";
import { Input } from "@/components/ui/input";
import { useApprovalPolicy } from "@/lib/api/inhouseApproval";

const who = (i: PlanItem) => (i.kind === "IN_HOUSE" ? i.employeeName ?? "In-house" : i.vendorName ?? "Vendor");

/**
 * Bulk approve bar (Operation Head / CMD): Select all, how many are ticked, Approve selected. Rejecting stays one by one
 * (each needs its own reason), so there is no bulk reject.
 */
export function BulkApproveBar({ projectId, stage, version, open, picked, setPicked }: {
  projectId: string;
  stage: "HEAD" | "CMD";
  version: PlanVersionView;
  /** Lines that can be ticked now (waiting for this approver). */
  open: PlanItem[];
  picked: Set<string>;
  setPicked: (s: Set<string>) => void;
}) {
  const toast = useToast();
  const bulk = useBulkApprove(projectId, stage === "HEAD" ? "head" : "cmd");
  const [confirm, setConfirm] = useState(false);
  const [comment, setComment] = useState("");
  // 2026-12-16: Admin gave the first release to the Head: each in-house line needs one (less than its amount).
  const policy = useApprovalPolicy();
  const headRelease = stage === "HEAD" && policy.data?.releaseBy === "HEAD";
  const [rel, setRel] = useState<Record<string, string>>({});
  if (!open.length) return null;
  const needs = (i: PlanItem) => headRelease && i.kind === "IN_HOUSE";
  const relOf = (i: PlanItem) => { const t = rel[i.key] ?? (i.releaseAmount != null ? String(i.releaseAmount) : ""); const n = Math.round(Number(t) * 100) / 100; return t.trim() && Number.isFinite(n) && n > 0 ? n : null; };
  const chosen = open.filter((i) => picked.has(i.key));
  const all = chosen.length === open.length;
  const total = chosen.reduce((a, i) => a + i.amount, 0);

  const send = () => {
    const missing = chosen.find((i) => needs(i) && relOf(i) == null);
    if (missing) return toast(`Enter the first release amount for ${who(missing)}`, "error");
    const over = chosen.find((i) => needs(i) && relOf(i)! >= i.amount);
    if (over) return toast(`First release for ${who(over)} must be less than the total ${inr(over.amount)}`, "error");
    bulk.mutate({ versionNo: version.versionNo, items: chosen.map((i) => ({ itemKey: i.key, fingerprint: i.fingerprint, ...(needs(i) ? { release: relOf(i)! } : {}) })), ...(comment.trim() ? { comment: comment.trim() } : {}) }, {
      onSuccess: (r) => {
        toast(`${r.approved} approved${r.skipped.length ? `; ${r.skipped.length} skipped (${r.skipped[0]!.reason})` : ""}${allowanceNote(r.allowanceMail)}`, r.skipped.length || r.allowanceMail?.error ? "error" : undefined);
        setPicked(new Set());
        setConfirm(false);
        setComment("");
        setRel({});
      },
      onError: (e) => toast(errorMessage(e), "error"),
    });
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-royal/30 bg-[#eef4ff] px-4 py-2.5 shadow-soft">
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-navy">
          <input type="checkbox" className="size-4 accent-[#2563EB]" checked={all} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && !all; }} onChange={() => setPicked(all ? new Set() : new Set(open.map((i) => i.key)))} />
          Select all ({open.length})
        </label>
        <span className="text-sm text-muted-foreground">{chosen.length ? `${chosen.length} selected · ${inr(total)}` : "Tick the allocations to approve together"}</span>
        <Button size="sm" className="ml-auto bg-finance hover:bg-finance/90" disabled={!chosen.length} onClick={() => setConfirm(true)}><ListChecks className="size-4" aria-hidden /> Approve selected ({chosen.length})</Button>
      </div>

      <Modal
        open={confirm}
        onOpenChange={(o) => !bulk.isPending && setConfirm(o)}
        title={`Approve ${chosen.length} allocation${chosen.length === 1 ? "" : "s"}`}
        description={`V${version.versionNo} · ${inr(total)}${stage === "HEAD" && chosen.some((i) => i.needsCmd) ? " · these then go to CMD" : " · final approval: fully approved areas go to the recce mobile app automatically"}`}
        className="max-w-lg"
        footer={<><Button variant="outline" disabled={bulk.isPending} onClick={() => setConfirm(false)}>Back</Button><Button className="bg-finance hover:bg-finance/90" loading={bulk.isPending} onClick={send}><CheckCircle2 className="size-4" aria-hidden /> Approve {chosen.length}</Button></>}
      >
        <div className="space-y-3">
          {chosen.some(needs) && <p className="rounded-lg bg-[#fff7ed] p-2.5 text-xs text-approval">Type the first release of each in-house person (less than the total). The balance is released after the bills are approved.</p>}
          <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {chosen.map((i) => (
              <li key={i.key} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span className="min-w-0 truncate"><strong className="text-navy">{i.legName ?? i.legKey}</strong> · {who(i)} · {i.shops} shops</span>
                <span className="shrink-0 tabular-nums">{inr(i.amount)}</span>
                {needs(i) && <Input aria-label={`First release for ${who(i)}`} inputMode="decimal" className="h-8 w-28 shrink-0" placeholder="1st release" value={rel[i.key] ?? (i.releaseAmount != null ? String(i.releaseAmount) : "")} onChange={(e) => setRel((x) => ({ ...x, [i.key]: e.target.value.replace(/[^\d.]/g, "") }))} />}
              </li>
            ))}
          </ul>
          <Field label="Comment (optional, same for all)" htmlFor="bulk-comment"><Textarea id="bulk-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        </div>
      </Modal>
    </>
  );
}
