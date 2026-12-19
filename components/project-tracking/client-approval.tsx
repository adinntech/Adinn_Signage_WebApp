"use client";

import { useState } from "react";
import { CheckCircle2, Ruler, Undo2, XCircle } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useClientBoards, useClientDecide, useClientRevert, type BoardSize, type ClientEntry, type ClientStatus, type ClientUnit } from "@/lib/api/projectTracking";
import { sqft } from "@/lib/format";
import { cn } from "@/lib/utils";
import { fmtAt } from "./ui";

const n2 = (v: number) => String(+v.toFixed(2));
const sizeText = (m?: BoardSize | null) => (m ? `${n2(m.width)} × ${n2(m.height)} ${m.unit}` : "-");
const sqftText = (v?: number | null) => (v != null ? `${v.toFixed(2)} sq ft` : "-");
export const CLIENT_LOOK: Record<ClientStatus, { label: string; tone: Tone }> = { PENDING: { label: "Client pending", tone: "warning" }, APPROVED: { label: "Client approved", tone: "success" }, REJECTED: { label: "Client rejected", tone: "danger" } };
const ACTION: Record<ClientEntry["action"], string> = { APPROVED: "Approved", REJECTED: "Rejected", RESIZED: "Size changed", REVERTED: "Reverted" };
const hasLive = (u: ClientUnit) => u.history.some((h) => h.action !== "REVERTED" && !h.reverted);
/** Same key the backend uses: "boardKey|unitKey" (media key | the phone's unit key). */
export const clientUnitKey = (boardKey: string, fieldKey?: string | null) => `${boardKey}|${fieldKey ?? ""}`;

/** The client's answer on one board, from the project's client list (cached per project). */
export function useClientUnit(projectId: string, siteId: string, key: string, enabled = true) {
  const q = useClientBoards(enabled ? projectId : null);
  const unit = q.data?.shops.find((s) => s.siteId === siteId)?.units.find((u) => u.key === key) ?? null;
  return { q, unit };
}

/** Client status chip for a board header (nothing until the client list is loaded). */
export function ClientChip({ projectId, siteId, unitKey }: { projectId: string; siteId: string; unitKey: string }) {
  const { unit } = useClientUnit(projectId, siteId, unitKey);
  if (!unit) return null;
  const look = CLIENT_LOOK[unit.status];
  return <Badge dot tone={look.tone}>{look.label}{unit.resized ? " · size changed" : ""}</Badge>;
}

type Dialog = "reject" | "resize" | "revert" | null;

/**
 * Client approval of ONE board, inside the unit drawer (OPS or CS approved it): approve, reject (final drop, no rework) or a new size
 * (width / height, or square feet keeping the ratio). Every change is a Client version; the latest can be reverted.
 */
export function ClientBoardPanel({ projectId, siteId, unitKey, title, canDecide }: { projectId: string; siteId: string; unitKey: string; title: string; canDecide: boolean }) {
  const toast = useToast();
  const { q, unit: u } = useClientUnit(projectId, siteId, unitKey);
  const decide = useClientDecide(projectId);
  const [dialog, setDialog] = useState<Dialog>(null);

  if (q.isPending) return <div className="space-y-2">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!u) return <p className="rounded-lg bg-[#F9FAFB] p-4 text-sm text-[#6B7280]">Client approval opens once Operations or Client Servicing approve this board.</p>;

  const look = CLIENT_LOOK[u.status];
  const approve = () => decide.mutate({ items: [{ siteId, key: u.key }], action: "APPROVE" }, { onSuccess: () => toast("Client approved"), onError: (e) => toast(errorMessage(e), "error") });
  const tile = "rounded-lg bg-[#F9FAFB] p-3";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge dot tone={look.tone}>{look.label}</Badge>
        {u.resized && <Badge tone="info">Size changed</Badge>}
        {u.history.length > 0 && <span className="rounded-md bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-bold">Client V{u.history.length}</span>}
        {canDecide && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            {u.status !== "APPROVED" && <Button size="sm" variant="outline" loading={decide.isPending} onClick={approve}><CheckCircle2 className="size-4 text-[#059669]" aria-hidden />Client approved</Button>}
            {u.status !== "REJECTED" && <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => setDialog("reject")}><XCircle className="size-4 text-[#DC2626]" aria-hidden />Client rejected</Button>}
            <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => setDialog("resize")}><Ruler className="size-4 text-[#2563EB]" aria-hidden />Change size</Button>
            {hasLive(u) && <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => setDialog("revert")}><Undo2 className="size-4 text-[#F97316]" aria-hidden />Revert</Button>}
          </div>
        )}
      </div>

      <dl className="grid gap-3 sm:grid-cols-2">
        <div className={tile}><dt className="text-xs text-[#6B7280]">Team approved size</dt><dd className="text-lg font-semibold tabular-nums text-[#111827]">{sizeText(u.team)}</dd><dd className="text-sm text-[#4B5563]">{sqftText(u.teamSqft)}</dd></div>
        <div className={cn(tile, u.resized && "bg-[#EEF4FF]")}>
          <dt className="text-xs text-[#6B7280]">Client size</dt>
          {u.status === "REJECTED" ? <dd className="text-lg font-semibold text-[#DC2626]">Dropped</dd> : (
            <><dd className={cn("text-lg font-semibold tabular-nums", u.resized ? "text-[#2563EB]" : "text-[#111827]")}>{sizeText(u.measurement)}</dd><dd className="text-sm text-[#4B5563]">{sqftText(u.sqft)}</dd></>
          )}
        </div>
      </dl>

      <div>
        <p className="mb-1.5 text-sm font-semibold text-[#111827]">Client versions</p>
        {!u.history.length ? <p className="text-sm text-[#6B7280]">No client decision yet.</p> : (
          <ol className="divide-y divide-[#F1F5F9] rounded-lg border border-[#EEF0F3]">
            {[...u.history].reverse().map((h) => (
              <li key={h.no} className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm", h.reverted && "text-[#9CA3AF] line-through")}>
                <span className="font-semibold text-[#111827]">Client V{h.no}</span>
                <span className="font-medium">{ACTION[h.action]}</span>
                {h.action === "RESIZED" && <span>{sizeText(h.teamMeasurement)} → <span className="font-semibold text-[#2563EB]">{sizeText(h.measurement)}</span> ({sqftText(h.sqft)})</span>}
                {h.action === "REVERTED" && <span>back to {CLIENT_LOOK[h.status].label.toLowerCase()}</span>}
                {h.reason && <span className="text-[#6B7280]">“{h.reason}”</span>}
                <span className="w-full text-xs text-[#6B7280]">{h.byName || "-"}{h.byRole ? ` (${h.byRole})` : ""} · {fmtAt(h.at)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {dialog === "reject" && <RejectDialog projectId={projectId} siteId={siteId} u={u} title={title} onClose={() => setDialog(null)} />}
      {dialog === "resize" && <ResizeDialog projectId={projectId} siteId={siteId} u={u} title={title} onClose={() => setDialog(null)} />}
      {dialog === "revert" && <RevertDialog projectId={projectId} siteId={siteId} u={u} title={title} onClose={() => setDialog(null)} />}
    </div>
  );
}

type DProps = { projectId: string; siteId: string; u: ClientUnit; title: string; onClose: () => void };

function RejectDialog({ projectId, siteId, u, title, onClose }: DProps) {
  const toast = useToast();
  const m = useClientDecide(projectId);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const save = () => {
    if (!reason.trim()) return setErr("Give the client's reason");
    m.mutate({ items: [{ siteId, key: u.key }], action: "REJECT", reason: reason.trim() }, { onSuccess: () => { toast("Client rejected: board dropped"); onClose(); }, onError: (e) => toast(errorMessage(e), "error") });
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Client rejected" description={title}
      footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button variant="destructive" loading={m.isPending} onClick={save}>Reject board</Button></>}>
      <p className="mb-3 rounded-lg bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">Final drop: this board leaves the client Excel / PPT. It does not go back to the recce team.</p>
      <Field label="Client's reason" htmlFor="cl-reason" required error={err}><Textarea id="cl-reason" rows={3} maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setErr(""); }} placeholder="e.g. Client does not want a board on this wall" /></Field>
    </Modal>
  );
}

function ResizeDialog({ projectId, siteId, u, title, onClose }: DProps) {
  const toast = useToast();
  const m = useClientDecide(projectId);
  const base = u.measurement ?? u.team;
  const [mode, setMode] = useState<"size" | "sqft">("size");
  const [w, setW] = useState(base ? n2(base.width) : "");
  const [h, setH] = useState(base ? n2(base.height) : "");
  const [unit, setUnit] = useState(base?.unit ?? "FT");
  const [area, setArea] = useState(u.sqft != null ? u.sqft.toFixed(2) : "");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const num = (s: string) => (s.trim() && Number(s) > 0 ? Number(s) : null);
  // Live preview: square feet from W x H, or W / H from square feet keeping the width:height ratio.
  const preview = (() => {
    if (mode === "size") { const a = sqft(num(w), num(h), unit); return a != null ? `${a.toFixed(2)} sq ft` : "-"; }
    const want = num(area); const old = sqft(base?.width, base?.height, base?.unit);
    if (!want || !base || !old) return "-";
    const f = Math.sqrt(want / old);
    return `${n2(base.width * f)} × ${n2(base.height * f)} ${base.unit}`;
  })();
  const save = () => {
    const W = num(w), H = num(h), A = num(area);
    if (mode === "size" && (!W || !H)) return setErr("Give the new width and height");
    if (mode === "sqft" && !A) return setErr("Give the new square feet");
    if (mode === "sqft" && !base) return setErr("This board has no width / height: use Width / Height");
    m.mutate({ items: [{ siteId, key: u.key }], action: "RESIZE", reason: reason.trim() || undefined, ...(mode === "size" ? { width: W!, height: H!, unit } : { sqft: A! }) }, { onSuccess: () => { toast("Client size saved"); onClose(); }, onError: (e) => toast(errorMessage(e), "error") });
  };
  const tab = (k: typeof mode, label: string) => <button type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setErr(""); }} className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-semibold", mode === k ? "bg-white text-[#2563EB] shadow-sm" : "text-[#6B7280]")}>{label}</button>;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Change size (client)" description={`${title} · now ${sizeText(base)} (${sqftText(sqft(base?.width, base?.height, base?.unit))})`}
      footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button loading={m.isPending} onClick={save}>Save client size</Button></>}>
      <div className="space-y-3">
        <div role="tablist" className="flex gap-1 rounded-lg bg-[#F1F5F9] p-1">{tab("size", "Width / Height")}{tab("sqft", "Square feet")}</div>
        {mode === "size" ? (
          <div className="grid grid-cols-3 gap-2">
            <Field label="Width" htmlFor="cl-w" required><Input id="cl-w" inputMode="decimal" value={w} onChange={(e) => { setW(e.target.value.replace(/[^\d.]/g, "")); setErr(""); }} /></Field>
            <Field label="Height" htmlFor="cl-h" required><Input id="cl-h" inputMode="decimal" value={h} onChange={(e) => { setH(e.target.value.replace(/[^\d.]/g, "")); setErr(""); }} /></Field>
            <Field label="Unit" htmlFor="cl-u"><Select id="cl-u" value={unit} onChange={(e) => setUnit(e.target.value)}><option value="FT">FT</option><option value="IN">IN</option></Select></Field>
          </div>
        ) : (
          <Field label="New square feet" htmlFor="cl-a" required hint="Width and height change in the same ratio"><Input id="cl-a" inputMode="decimal" value={area} onChange={(e) => { setArea(e.target.value.replace(/[^\d.]/g, "")); setErr(""); }} /></Field>
        )}
        <p className="rounded-lg bg-[#EEF4FF] px-3 py-2 text-sm text-[#102449]">{mode === "size" ? "Square feet" : "New width × height"}: <strong className="tabular-nums">{preview}</strong></p>
        {err && <p role="alert" className="text-xs font-medium text-[#DC2626]">{err}</p>}
        <Field label="Note (optional)" htmlFor="cl-note"><Textarea id="cl-note" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client wants a smaller board" /></Field>
      </div>
    </Modal>
  );
}

function RevertDialog({ projectId, siteId, u, title, onClose }: DProps) {
  const toast = useToast();
  const m = useClientRevert(projectId);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const last = [...u.history].reverse().find((x) => x.action !== "REVERTED" && !x.reverted);
  const save = () => {
    if (!reason.trim()) return setErr("Give a reason");
    m.mutate({ siteId, key: u.key, reason: reason.trim() }, { onSuccess: () => { toast("Client decision reverted"); onClose(); }, onError: (e) => toast(errorMessage(e), "error") });
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Revert client decision" description={title}
      footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button loading={m.isPending} onClick={save}>Revert</Button></>}>
      {last && <p className="mb-3 rounded-lg bg-[#FFF7ED] p-3 text-xs text-[#9A3412]">Undo Client V{last.no} ({ACTION[last.action]}{last.action === "RESIZED" ? `: ${sizeText(last.measurement)}` : ""}). The board goes back to the version before it.</p>}
      <Field label="Reason" htmlFor="cl-rv" required error={err}><Textarea id="cl-rv" rows={3} maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setErr(""); }} placeholder="e.g. Entered by mistake" /></Field>
    </Modal>
  );
}
