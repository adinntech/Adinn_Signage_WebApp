"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { allowanceNote, useCmdDecision, useHeadDecision, type AllowanceMail, useVendorWorkload, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { inr } from "@/components/ops/plan/leg-card";
import { VendorWorkloadButton } from "@/components/ops/plan/vendor-workload";

export type DecisionMode = "APPROVE" | "REJECT" | "CHANGE_VENDOR";
const TITLE: Record<DecisionMode, string> = { APPROVE: "Approve", REJECT: "Reject", CHANGE_VENDOR: "Change vendor" };

/**
 * One decision on one line. Sends the version and the line fingerprint the approver saw, so a plan changed meanwhile is refused
 * by the server ("refresh"). Reject needs a reason; the Head may suggest a vendor (Operations decides) or, for a vendor area,
 * pick another vendor directly.
 */
export function DecisionModal({ projectId, stage, item, version, mode, onClose }: { projectId: string; stage: "HEAD" | "CMD"; item: PlanItem; version: PlanVersionView; mode: DecisionMode; onClose: () => void }) {
  const toast = useToast();
  const head = useHeadDecision(projectId);
  const cmd = useCmdDecision(projectId);
  const vendorsNeeded = stage === "HEAD" && mode !== "APPROVE";
  const vendors = useVendorWorkload(projectId, vendorsNeeded);
  const [comment, setComment] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const busy = head.isPending || cmd.isPending;
  const who = item.kind === "IN_HOUSE" ? item.employeeName ?? "In-house" : item.vendorName ?? "Vendor";
  const options = (vendors.data ?? []).filter((v) => v.id !== item.vendor);
  const picked = options.find((v) => v.id === vendorId);

  function send() {
    const e: Record<string, string> = {};
    if (mode === "REJECT" && comment.trim().length < 3) e.comment = "Give the reason for rejecting";
    if (mode === "CHANGE_VENDOR" && !vendorId) e.vendorId = "Choose the vendor";
    setErr(e);
    if (Object.keys(e).length) return;
    const base = { itemKey: item.key, versionNo: version.versionNo, fingerprint: item.fingerprint, comment: comment.trim() || undefined };
    const done = { onSuccess: (d?: { allowanceMail?: AllowanceMail | null }) => { toast(`${who}: ${mode === "APPROVE" ? "approved" : mode === "REJECT" ? "rejected" : "vendor changed"}${allowanceNote(d?.allowanceMail)}`, d?.allowanceMail?.error ? "error" : undefined); onClose(); }, onError: (x: unknown) => { const fe = fieldErrorsOf(x); if (Object.keys(fe).length) setErr(fe); else toast(errorMessage(x), "error"); } };
    if (stage === "CMD") cmd.mutate({ ...base, decision: mode === "REJECT" ? "REJECT" : "APPROVE" }, done);
    else head.mutate({ ...base, decision: mode, ...(mode === "CHANGE_VENDOR" ? { vendorId } : {}), ...(mode === "REJECT" && vendorId ? { suggestedVendorId: vendorId } : {}) }, done);
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      persistent
      title={`${TITLE[mode]}: ${who}`}
      description={`${item.legName ?? item.legKey} · ${item.shops} shops · ${inr(item.amount)} · V${version.versionNo}`}
      className="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button className={mode === "REJECT" ? "bg-loss hover:bg-loss/90" : "bg-finance hover:bg-finance/90"} loading={busy} onClick={send}>{TITLE[mode]}</Button></>}
    >
      <div className="space-y-4">
        {stage === "HEAD" && mode !== "REJECT" && item.needsCmd && <p className="rounded-lg bg-[#fff7ed] p-3 text-sm text-approval">Operation Head + CMD: after your approval it goes to CMD.</p>}
        {mode !== "REJECT" && (stage === "CMD" || !item.needsCmd) && <p className="rounded-lg bg-[#e7f9ef] p-3 text-sm text-finance">This is the final approval: once every line of {item.legName ?? "this area"} is approved, its shops go to the recce mobile app automatically.</p>}
        {vendorsNeeded && (
          <div className="space-y-2">
            <Field label={mode === "CHANGE_VENDOR" ? "New vendor" : "Suggest a vendor (optional; Operations decides)"} htmlFor="dec-vendor" required={mode === "CHANGE_VENDOR"} error={err.vendorId}>
              <Select id="dec-vendor" value={vendorId} disabled={vendors.isPending} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">{vendors.isPending ? "Loading vendors…" : mode === "CHANGE_VENDOR" ? "Choose a vendor" : "No suggestion"}</option>
                {options.map((v) => <option key={v.id} value={v.id}>{v.name}{v.workingHere.length ? ` · working in ${v.workingHere.join(", ")}` : v.basedHere ? " · based here" : ""} · {v.activeProjects} active</option>)}
              </Select>
            </Field>
            {picked && <p className="text-xs text-muted-foreground">{picked.name}: {picked.activeProjects} active / {picked.projects} projects · {picked.approved} of {picked.shops} shops done{picked.ratePerShop ? ` · ${inr(picked.ratePerShop)} per shop` : ""}</p>}
            <VendorWorkloadButton projectId={projectId} highlight={vendorId || null} label="See vendor workload" />
          </div>
        )}
        <Field label={mode === "REJECT" ? "Reason" : "Comment (optional)"} htmlFor="dec-comment" required={mode === "REJECT"} error={err.comment}>
          <Textarea id="dec-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={mode === "REJECT" ? "e.g. Too costly for 2 shops; a vendor already works there" : ""} />
        </Field>
      </div>
    </Modal>
  );
}
