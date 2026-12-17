"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { allowanceNote, useCmdDecision, useHeadDecision, useInhouseWorkload, type AllowanceMail, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { inr } from "@/components/ops/plan/leg-card";
import { useLegOptions } from "@/lib/api/costing";
import { useApprovalPolicy } from "@/lib/api/inhouseApproval";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { VendorWorkloadButton } from "@/components/ops/plan/vendor-workload";
import { StaffWorkloadButton } from "@/components/ops/plan/staff-workload";

export type DecisionMode = "APPROVE" | "REJECT" | "ASSIGN";
const TITLE: Record<DecisionMode, string> = { APPROVE: "Approve", REJECT: "Reject", ASSIGN: "Assign" };
const STATUS_WORD: Record<string, string> = { PENDING_HEAD: "waiting Operation Head", PENDING_CMD: "waiting CMD", APPROVED: "approved" };

/**
 * One decision on one line. Sends the version and the line fingerprint the approver saw, so a plan changed meanwhile is refused
 * by the server ("refresh").
 * 2026-12-16, Operation Head: Approve; Reject (reason, may suggest a person / vendor, Operations assigns); Assign (the Head
 * gives the shops to another in-house person / vendor at once: merged, add-on or a new line, then CMD).
 */
export function DecisionModal({ projectId, stage, item, version, mode, onClose }: { projectId: string; stage: "HEAD" | "CMD"; item: PlanItem; version: PlanVersionView; mode: DecisionMode; onClose: () => void }) {
  const toast = useToast();
  const head = useHeadDecision(projectId);
  const cmd = useCmdDecision(projectId);
  const choosing = stage === "HEAD" && mode !== "APPROVE";
  const assign = stage === "HEAD" && mode === "ASSIGN";
  // In-house -> in-house, vendor -> vendor (2026-12-15).
  const vendorsNeeded = choosing && item.kind === "VENDOR";
  const peopleNeeded = choosing && item.kind === "IN_HOUSE";
  // The recce engine's vendors with cost for this area (nearest first), as Operations sees them.
  const engine = useLegOptions(projectId, vendorsNeeded ? item.legKey : null);
  const engineList = (engine.data?.vendors ?? []).filter((v) => v.vendorId !== item.vendor);
  const [comment, setComment] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const busy = head.isPending || cmd.isPending;
  const who = item.kind === "IN_HOUSE" ? item.employeeName ?? "In-house" : item.vendorName ?? "Vendor";
  const pickedVendor = engineList.find((v) => v.vendorId === vendorId);
  // People: working in this area (not rejected) first, then those who worked in this district before, then the rest.
  const areaLines = peopleNeeded ? version.items.filter((i) => i.kind === "IN_HOUSE" && i.legKey === item.legKey && i.key !== item.key && !i.addOnTo && i.employee && i.employee !== item.employee) : [];
  const inArea = areaLines.filter((i) => i.status === "PENDING_HEAD" || i.status === "PENDING_CMD" || i.status === "APPROVED");
  const staff = useInhouseWorkload(projectId, peopleNeeded);
  // Suspense money still in the person's hand (all projects), shown in the person dropdown.
  const hand = (id?: string | null) => { const u = staff.data?.find((x) => x.id === id); return u ? ` · ${inr(u.suspense.balance)} in hand` : ""; };
  const others = (staff.data ?? []).filter((u) => u.id !== item.employee && !areaLines.some((i) => i.employee === u.id));
  const before = others.filter((u) => u.workedHere.length > 0);
  const rest = others.filter((u) => !u.workedHere.length);
  const [personId, setPersonId] = useState("");
  const personLine = inArea.find((i) => i.employee === personId);
  const personOther = others.find((u) => u.id === personId);
  const personName = personLine?.employeeName ?? personOther?.name ?? "the person";
  // Admin gave the first release to the Head: typed here (mandatory, less than the amount).
  const policy = useApprovalPolicy();
  const headRelease = stage === "HEAD" && item.kind === "IN_HOUSE" && policy.data?.releaseBy === "HEAD";
  const [rel, setRel] = useState(item.releaseAmount != null ? String(item.releaseAmount) : "");
  const needRel = headRelease && (mode === "APPROVE" || (assign && !!personId && personLine?.status !== "PENDING_HEAD"));
  const relN = Math.round(Number(rel) * 100) / 100;

  function send() {
    const e: Record<string, string> = {};
    if (mode === "REJECT" && comment.trim().length < 3) e.comment = "Give the reason for rejecting";
    if (assign && item.kind === "VENDOR" && !vendorId) e.vendorId = "Choose the vendor";
    if (assign && item.kind === "IN_HOUSE" && !personId) e.personId = "Choose the in-house person";
    if (needRel && (!rel.trim() || !Number.isFinite(relN) || relN <= 0)) e.release = "Enter the first release amount";
    else if (needRel && relN >= item.amount) e.release = `Must be less than the total ${inr(item.amount)}`;
    setErr(e);
    const first = e.release ?? e.vendorId ?? e.personId;
    if (first) toast(first, "error");
    if (Object.keys(e).length) return;
    const note = comment.trim() || undefined;
    const base = { itemKey: item.key, versionNo: version.versionNo, fingerprint: item.fingerprint, comment: note };
    const fail = (x: unknown) => { const fe = fieldErrorsOf(x); if (Object.keys(fe).length) setErr(fe); else toast(errorMessage(x), "error"); };
    const ok = (text: string) => ({ onSuccess: (d?: { allowanceMail?: AllowanceMail | null }) => { toast(`${text}${allowanceNote(d?.allowanceMail)}`, d?.allowanceMail?.error ? "error" : undefined); onClose(); }, onError: fail });
    if (stage === "CMD") return cmd.mutate({ ...base, decision: mode === "REJECT" ? "REJECT" : "APPROVE" }, ok(`${who}: ${mode === "REJECT" ? "rejected" : "approved"}`));
    if (mode === "APPROVE") return head.mutate({ ...base, decision: "APPROVE", ...(needRel ? { release: relN } : {}) }, ok(`${who}: approved`));
    if (mode === "REJECT") return head.mutate({ ...base, decision: "REJECT", ...(vendorId ? { suggestedVendorId: vendorId } : {}), ...(personId ? { suggestedUserId: personId } : {}) }, ok(`${who}: rejected${personId || vendorId ? ` · suggested ${personId ? personName : pickedVendor?.name ?? "vendor"} to Operations` : ""}`));
    if (item.kind === "VENDOR") return head.mutate({ ...base, decision: "CHANGE_VENDOR", vendorId }, ok(`${item.shops} shops assigned to ${pickedVendor?.name ?? "the new vendor"}${item.needsCmd ? ", now with CMD" : ""}`));
    head.mutate({ ...base, comment: note ?? `Assigned to ${personName} by the Operation Head`, decision: "REJECT", giveToUserId: personId, ...(needRel ? { release: relN } : {}) },
      ok(`${item.shops} shops assigned to ${personName}${personLine?.status === "PENDING_HEAD" ? " (merged, waiting for your approval)" : item.needsCmd ? ", now with CMD" : ""}`));
  }

  const btn = mode === "REJECT" ? "bg-loss hover:bg-loss/90" : mode === "ASSIGN" ? "bg-royal hover:bg-royal/90" : "bg-finance hover:bg-finance/90";
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      persistent
      title={`${TITLE[mode]}: ${who}`}
      description={`${item.legName ?? item.legKey} · ${item.shops} shops · ${inr(item.amount)} · V${version.versionNo}`}
      className="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button className={btn} loading={busy} onClick={send}>{TITLE[mode]}</Button></>}
    >
      <div className="space-y-4">
        {stage === "HEAD" && mode === "APPROVE" && item.needsCmd && <p className="rounded-lg bg-[#fff7ed] p-3 text-sm text-approval">Operation Head + CMD: after your approval it goes to CMD.</p>}
        {mode === "APPROVE" && (stage === "CMD" || !item.needsCmd) && <p className="rounded-lg bg-[#e7f9ef] p-3 text-sm text-finance">This is the final approval: once every line of {item.legName ?? "this area"} is approved, its shops go to the recce mobile app automatically.</p>}
        {mode === "REJECT" && choosing && <p className="rounded-lg bg-[#fdecec] p-3 text-xs text-loss">{who} is rejected. Operations assigns these shops; your suggestion is shown to them first.</p>}
        {assign && <p className="rounded-lg bg-[#eef4ff] p-3 text-xs text-navy">{who} is taken off and these {item.shops} shops go to the {item.kind === "VENDOR" ? "vendor" : "person"} you pick, at once.</p>}
        {vendorsNeeded && (
          <div className="space-y-2">
            <Field label={assign ? "Assign to vendor (recce engine, nearest first)" : "Suggest a vendor (optional, recce engine, nearest first)"} htmlFor="dec-vendor" required={assign} error={err.vendorId}>
              <div id="dec-vendor" role="radiogroup" aria-label="Vendor" className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-border p-1.5">
                {!assign && (
                  <button type="button" role="radio" aria-checked={!vendorId} onClick={() => setVendorId("")}
                    className={cn("w-full rounded-md px-3 py-2 text-left text-sm", !vendorId ? "bg-[#eef4ff] font-semibold text-navy ring-1 ring-royal" : "hover:bg-surface")}>
                    No suggestion
                  </button>
                )}
                {engine.isPending ? <p className="px-3 py-2 text-sm text-muted-foreground">Loading vendors…</p>
                  : !engineList.length ? <p className="px-3 py-2 text-sm text-muted-foreground">The recce engine has no other vendor with a cost for this area.</p>
                  : engineList.map((v, n) => (
                    <button key={v.vendorId} type="button" role="radio" aria-checked={vendorId === v.vendorId} onClick={() => setVendorId(v.vendorId)}
                      className={cn("flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 text-left text-sm", vendorId === v.vendorId ? "bg-[#eef4ff] ring-1 ring-royal" : "hover:bg-surface")}>
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy text-xs font-bold text-white">{n + 1}</span>
                      <span className="min-w-0 flex-1 font-semibold text-navy">{v.name}</span>
                      <span className="tabular-nums text-xs text-muted-foreground">{inr(v.perShopRate)}/shop · <b className="text-navy">{inr(v.total)}</b>{v.place ? ` · ${v.place}` : ""}{v.nearKm != null ? ` · ${Math.round(v.nearKm)} km` : ""}</span>
                      {v.tags.length > 0 && <span className="flex w-full flex-wrap gap-1 pl-9">{v.tags.map((t) => <span key={t} className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted-foreground">{t}</span>)}</span>}
                    </button>
                  ))}
              </div>
            </Field>
            {assign && pickedVendor && <p className="rounded-lg bg-[#eef4ff] p-3 text-xs text-navy">These {item.shops} shops go to <strong>{pickedVendor.name}</strong> (amount from the vendor&apos;s rate){item.needsCmd ? "; then CMD approves" : ""}.</p>}
            <VendorWorkloadButton projectId={projectId} highlight={vendorId || null} label="See vendor workload" />
          </div>
        )}
        {peopleNeeded && (
          <div className="space-y-2">
            <Field label={assign ? "Assign these shops to" : "Suggest an in-house person (optional)"} htmlFor="dec-person" required={assign} error={err.personId}>
              <Select id="dec-person" value={personId} onChange={(e) => setPersonId(e.target.value)}>
                <option value="">{assign ? "Choose the in-house person" : "No suggestion"}</option>
                {inArea.length > 0 && (
                  <optgroup label="Nearest: working in this location">
                    {inArea.map((i) => <option key={i.key} value={i.employee!}>{i.employeeName ?? "Person"} · {i.shops} shops · {STATUS_WORD[i.status]}{hand(i.employee)}</option>)}
                  </optgroup>
                )}
                {before.length > 0 && (
                  <optgroup label="Worked in this district before">
                    {before.map((u) => <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` (${u.employeeId})` : ""} · {u.workedHere.join(", ")} · {u.openShops} open shops{hand(u.id)}</option>)}
                  </optgroup>
                )}
                <optgroup label={staff.isPending ? "Other in-house staff (loading…)" : "Other in-house staff"}>
                  {rest.map((u) => <option key={u.id} value={u.id}>{u.name}{u.employeeId ? ` (${u.employeeId})` : ""} · {u.activeProjects} active project{u.activeProjects === 1 ? "" : "s"} · {u.openShops} open shops{hand(u.id)}</option>)}
                </optgroup>
              </Select>
            </Field>
            <StaffWorkloadButton projectId={projectId} highlight={personId ? [personId] : undefined} label="See staff workload" />
            {assign && personLine && (
              <p className="rounded-lg bg-[#eef4ff] p-3 text-xs text-navy">
                {personLine.status === "APPROVED"
                  ? <>{personLine.employeeName} is already approved ({inr(personLine.amount)}, mailed). These {item.shops} shops ({inr(item.amount)}) become a separate add-on line{item.needsCmd ? " for CMD" : ""}; only the add-on is mailed after approval.</>
                  : <>{personLine.employeeName}&apos;s line becomes {personLine.shops + item.shops} shops: own {personLine.shops} ({inr(personLine.amount)}) + these {item.shops} ({inr(item.amount)}) = {inr(Math.round((personLine.amount + item.amount) * 100) / 100)}. {personLine.status === "PENDING_HEAD" ? "It stays with you: approve the merged line after this." : "It stays with CMD; one mail after CMD approves."}</>}
              </p>
            )}
            {assign && personOther && (
              <p className="rounded-lg bg-[#eef4ff] p-3 text-xs text-navy">
                {personOther.name} gets these {item.shops} shops with the same amount ({inr(item.amount)}) as a new line of this area{item.needsCmd ? ", sent to CMD" : ", approved"}.
              </p>
            )}
          </div>
        )}
        {needRel && (
          <Field label={`First release (₹, less than the total ${inr(item.amount)})`} htmlFor="dec-release" required error={err.release}>
            <Input id="dec-release" inputMode="decimal" value={rel} placeholder="e.g. 1000" onChange={(e) => setRel(e.target.value.replace(/[^\d.]/g, ""))} />
            {relN > 0 && relN < item.amount && <span className="mt-1 block text-xs text-approval">Balance {inr(Math.round((item.amount - relN) * 100) / 100)} after the bills of this release are approved</span>}
          </Field>
        )}
        <Field label={mode === "REJECT" ? "Reason" : mode === "ASSIGN" ? "Note (optional)" : "Comment (optional)"} htmlFor="dec-comment" required={mode === "REJECT"} error={err.comment}>
          <Textarea id="dec-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={mode === "REJECT" ? "e.g. Too costly for 2 shops; a vendor already works there" : ""} />
        </Field>
      </div>
    </Modal>
  );
}
