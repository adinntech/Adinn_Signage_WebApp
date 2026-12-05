"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Image as ImageIcon, Ruler } from "lucide-react";
import { MEASUREMENT_REASONS, PHOTO_REASONS } from "@/components/project-approval/review-parts";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { VoiceNote } from "@/components/unit-review/unit-modals";
import { catLabel } from "@/components/unit-review/unit-shared";
import { errorMessage } from "@/lib/api";
import { useAddReviewVoiceNote, useDecide, useMarks, useSendBack, type BoardItem, type MarkTarget, type Workspace, type WsPhoto } from "@/lib/api/recceReview";
import { cn } from "@/lib/utils";
import { fmtAt } from "./ui";

/**
 * The older unit Approve / Rework (old Reject) modals (same look, checklist, reasons and voice note), saved through the Recce Review shop flow:
 * Approve = my stage approves the shop (one approval is enough); Rework = the chosen photos / measurement are marked Rework with their
 * reasons and sent back to the recce person (Rework), with the rework type (rejectMode), comment and optional voice note on my stage's review.
 */

const STAGE = { CS: "Client Servicing", OPS: "Operations" } as const;

/**
 * Approve one board: every photo and detail of it is marked Approved for my stage. When it is the last board not approved yet
 * (`remaining` empty), the checklist is filled and my stage approves the shop too (one approval is enough).
 */
export function ShopApproveModal({ w, title, targets, remaining, onClose }: { w: Workspace; title: string; targets: MarkTarget[]; remaining: string[]; onClose: () => void }) {
  const toast = useToast();
  const decide = useDecide(w.id);
  const mark = useMarks(w.id);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [comment, setComment] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = remaining.length === 0;
  const required = last ? w.checklist.filter((c) => (c as { required?: boolean }).required !== false) : [];
  const missing = required.filter((c) => !checks[c.key]);

  const submit = async () => {
    const stage = w.me.stage;
    if (busy || !stage) return;
    setTouched(true);
    if (missing.length) return;
    setBusy(true);
    try {
      if (targets.length) await mark.mutateAsync({ stage, versionNo: w.currentVersion, decision: "APPROVED", reason: comment.trim().slice(0, 500), targets });
      if (last) {
        await decide.mutateAsync({ stage, decision: "APPROVE", versionNo: w.currentVersion, comment: comment.trim(), checklist: w.checklist.map((c) => ({ key: c.key, passed: !!checks[c.key] })), items: [] });
        toast("Last board approved. Shop approved");
      } else toast(`${title} approved`);
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      persistent
      onOpenChange={(o) => !o && !busy && onClose()}
      className="max-w-2xl"
      title={`Approve ${title}`}
      description={`${w.me.stage ? STAGE[w.me.stage] : ""} approval · Version ${w.currentVersion}. ${last ? "This is the last board: approving it approves the shop (one approval, Client Servicing or Operations, is enough)." : "Only this board is approved. The shop is approved with its last board."}`}
      footer={<><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button className="bg-[#16A34A] text-white hover:bg-[#15803D]" loading={busy} disabled={missing.length > 0} onClick={() => void submit()}>{last ? "Approve board & shop" : "Approve board"}</Button></>}
    >
      <p className="mb-3 rounded-lg bg-[#F0FDF4] px-3 py-2 text-sm text-[#166534]">
        All {targets.length} photo{targets.length === 1 ? "" : "s"} and detail{targets.length === 1 ? "" : "s"} of this board will be approved.
        {!last && <span className="block text-xs text-[#4B5563]">Still to approve: {remaining.join(", ")}</span>}
      </p>
      {last && (
        <fieldset disabled={busy}>
          <legend className="mb-2 flex w-full items-center justify-between text-sm font-medium">
            <span>Checklist <span className="text-danger">*</span></span>
            <span className="text-xs font-normal text-[#6B7280]">{required.length - missing.length} of {required.length} done</span>
          </legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {w.checklist.map((c) => (
              <label key={c.key} className="flex items-center gap-2 rounded-md border border-[#EEF2F7] px-2.5 py-2 text-sm">
                <input type="checkbox" className="size-4 accent-[#16A34A]" checked={!!checks[c.key]} onChange={(e) => setChecks((s) => ({ ...s, [c.key]: e.target.checked }))} />
                {c.label}{(c as { required?: boolean }).required === false && <span className="text-xs text-muted-foreground">(optional)</span>}
              </label>
            ))}
          </div>
          <button type="button" className="mt-2 text-xs font-semibold text-[#2563EB] hover:underline" onClick={() => setChecks(Object.fromEntries(w.checklist.map((c) => [c.key, true])))}>Select all</button>
          {touched && missing.length > 0 && <p className="mt-1 text-xs font-medium text-danger" role="alert">Tick: {missing.map((x) => x.label).join(", ")}</p>}
        </fieldset>
      )}
      <label className="mt-4 block text-sm font-medium">Remarks (optional)<Textarea rows={2} value={comment} disabled={busy} onChange={(e) => setComment(e.target.value)} maxLength={500} className="mt-1.5" /></label>
    </Modal>
  );
}

type Mode = "PHOTO" | "MEASUREMENT" | "BOTH";
type Choice = { reason: string; other: string };
const text = (c: Choice) => (c.reason === "Other" ? c.other.trim() : c.other.trim() ? `${c.reason}: ${c.other.trim()}` : c.reason);
const FIELD_WORD = { width: "Width", height: "Height", both: "Width & height" } as const;

/** Rework one board: photos, measurement or both, a reason for each, an optional comment and voice note. Sent back as my stage's Rework. */
export function ShopRejectModal({ w, board, title, photos, change, onClose }: { w: Workspace; board: BoardItem | null; title: string; photos: WsPhoto[]; change: boolean; onClose: () => void }) {
  const toast = useToast();
  const sendBack = useSendBack(w.id);
  const voice = useAddReviewVoiceNote(w.id);
  const live = photos.filter((p) => p.state === "SUBMITTED");
  const [mode, setMode] = useState<Mode>("PHOTO");
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const [field, setField] = useState<"width" | "height" | "both">("both");
  const [measure, setMeasure] = useState<Choice>({ reason: "", other: "" });
  const [comment, setComment] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<WsPhoto | null>(null);
  const togglePhoto = (id: string, on: boolean) => setPicked((s) => { const n = { ...s }; if (on) n[id] = s[id] ?? { reason: "", other: "" }; else delete n[id]; return n; });

  const usePhotos = mode !== "MEASUREMENT";
  const useMeasure = mode !== "PHOTO";
  const chosen = usePhotos ? Object.entries(picked) : [];
  const badPhoto = chosen.some(([, c]) => !c.reason || text(c).length < 3);
  const badMeasure = useMeasure && (!measure.reason || text(measure).length < 3);
  const error =
    usePhotos && chosen.length === 0 ? "Choose at least one photo" : badPhoto ? "Give a reason for every chosen photo" : badMeasure ? "Give the measurement reason" : "";

  const submit = async () => {
    const stage = w.me.stage;
    setTouched(true);
    if (error || !stage || busy) return;
    setBusy(true);
    try {
      const targets: MarkTarget[] = [
        ...chosen.map(([photo, c]): MarkTarget => ({ kind: "PHOTO", photo, reason: text(c).slice(0, 500) })),
        ...(useMeasure && board ? [{ kind: "BOARD", mediaKey: board.key, field: "SIZE", reason: `${FIELD_WORD[field]}: ${text(measure)}`.slice(0, 500) } as MarkTarget] : []),
      ];
      const summary = comment.trim() || targets.map((t) => (t.kind === "PHOTO" ? `${catLabel(w, photos.find((p) => p.id === t.photo)?.category ?? "")}: ${t.reason}` : t.reason)).join("; ");
      await sendBack.mutateAsync({
        marks: { stage, versionNo: w.currentVersion, decision: "REWORK", reason: "", targets },
        decision: { stage, decision: "REWORK", versionNo: w.currentVersion, comment: summary.slice(0, 2000), checklist: [], items: [], rejectMode: mode },
        change,
      });
      if (blob) await voice.mutateAsync({ versionNo: w.currentVersion, blob }).catch((e) => toast(`Sent for rework, but the voice note was not saved: ${errorMessage(e)}`, "error"));
      toast(`${title} sent for rework`);
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const reasonInputs = (c: Choice, set: (c: Choice) => void, reasons: string[], label: string) => (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <select aria-label={`Reason for ${label}`} value={c.reason} onChange={(e) => set({ ...c, reason: e.target.value })} className={cn("h-9 rounded-md border bg-white px-2 text-sm", touched && !c.reason ? "border-danger" : "border-[#E5E7EB]")}>
        <option value="">Choose reason…</option>
        {[...reasons, "Other"].map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <input aria-label={`Details for ${label}`} value={c.other} onChange={(e) => set({ ...c, other: e.target.value })} maxLength={300} placeholder={c.reason === "Other" ? "Type the reason *" : "Details (optional)"} className={cn("h-9 rounded-md border bg-white px-2 text-sm", touched && c.reason === "Other" && c.other.trim().length < 3 ? "border-danger" : "border-[#E5E7EB]")} />
    </div>
  );

  return (
    <Modal
      open
      persistent
      onOpenChange={(o) => !o && !busy && onClose()}
      className="max-w-2xl"
      title={`Rework ${title}`}
      description={`${w.me.stage ? STAGE[w.me.stage] : ""} · Version ${w.currentVersion}. The chosen items go back to the recce person for correction.`}
      footer={<><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button className="bg-[#D97706] text-white hover:bg-[#B45309]" loading={busy} disabled={!!error} onClick={() => void submit()}>Send for rework</Button></>}
    >
      <fieldset className="grid grid-cols-3 gap-2">
        <legend className="mb-2 text-sm font-medium">Rework based on <span className="text-danger">*</span></legend>
        {([["PHOTO", "Photos", ImageIcon], ["MEASUREMENT", "Measurement", Ruler], ["BOTH", "Both", null]] as const).map(([k, l, Icon]) => (
          <button key={k} type="button" aria-pressed={mode === k} disabled={k !== "PHOTO" && !board} onClick={() => setMode(k)} className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold disabled:opacity-50", mode === k ? "border-[#D97706] bg-[#FFFBEB] text-[#B45309]" : "border-[#E5E7EB] text-[#374151] hover:bg-[#F9FAFB]")}>
            {Icon && <Icon className="size-4" aria-hidden />}{l}
          </button>
        ))}
      </fieldset>

      {usePhotos && (
        <section className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Photos of V{w.currentVersion}</h3>
            <button type="button" className="text-xs font-semibold text-[#2563EB] hover:underline" onClick={() => setPicked((s) => (live.every((p) => s[p.id]) ? {} : Object.fromEntries(live.map((p) => [p.id, s[p.id] ?? { reason: "", other: "" }]))))}>Select / clear all</button>
          </div>
          {!live.length && <p className="text-xs text-[#9CA3AF]">No photos in this version.</p>}
          <ul className="space-y-1.5">
            {live.map((p) => {
              const c = picked[p.id];
              return (
                <li key={p.id} className={cn("rounded-lg border px-3 py-2", c ? "border-[#FDE68A] bg-[#FFFBEB]" : "border-[#EEF0F3]")}>
                  <div className="flex items-center gap-3 text-sm">
                    <input type="checkbox" className="size-4 accent-[#D97706]" checked={!!c} onChange={(e) => togglePhoto(p.id, e.target.checked)} aria-label={`Select ${catLabel(w, p.category)}`} />
                    <button type="button" onClick={() => setView(p)} className="group relative shrink-0 overflow-hidden rounded-md border border-[#E5E7EB]" aria-label={`View ${catLabel(w, p.category)}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                      {p.url ? <img src={p.editedUrl ?? p.url} alt="" className="h-14 w-20 object-cover" /> : <span className="block h-14 w-20 bg-[#F3F4F6]" />}
                      <span className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100"><Eye className="size-4" aria-hidden /></span>
                    </button>
                    <label className="flex-1 cursor-pointer">
                      <input type="checkbox" className="sr-only" checked={!!c} onChange={(e) => togglePhoto(p.id, e.target.checked)} tabIndex={-1} />
                      <span className="block font-medium text-[#111827]">{catLabel(w, p.category)}</span>
                      <span className="block text-xs text-[#6B7280]">{fmtAt(p.capturedAt)}{p.lat != null && p.lng != null ? ` · ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : ""}</span>
                    </label>
                    <Button type="button" size="sm" variant="outline" onClick={() => setView(p)}><Eye className="size-3.5" aria-hidden /> View</Button>
                  </div>
                  {c && reasonInputs(c, (n) => setPicked((s) => ({ ...s, [p.id]: n })), PHOTO_REASONS, catLabel(w, p.category))}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {useMeasure && board && (
        <section className="mt-4 rounded-lg border border-[#FECACA] bg-[#FFF7F7] px-3 py-2">
          <h3 className="text-sm font-semibold">Measurement · {board.width ?? "-"} × {board.height ?? "-"} {board.unit ?? "FT"}</h3>
          <div className="mt-2 flex gap-2" role="radiogroup" aria-label="Which measurement">
            {(["width", "height", "both"] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={field === f} onClick={() => setField(f)} className={cn("h-8 rounded-md border px-3 text-xs font-semibold capitalize", field === f ? "border-[#DC2626] bg-white text-[#B91C1C]" : "border-[#E5E7EB] bg-white text-[#374151]")}>{f === "both" ? "Width & height" : f}</button>
            ))}
          </div>
          {reasonInputs(measure, setMeasure, MEASUREMENT_REASONS, "measurement")}
        </section>
      )}
      {touched && error && <p className="mt-2 text-xs font-medium text-danger" role="alert">{error}</p>}

      <label className="mt-4 block text-sm font-medium">Comment (optional)<Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1200} className="mt-1.5" placeholder="Anything else the vendor / staff should know" /></label>
      <VoiceNote blob={blob} onChange={setBlob} />
      {view && (() => {
        const i = live.findIndex((p) => p.id === view.id);
        const on = !!picked[view.id];
        const go = (d: number) => setView(live[(i + d + live.length) % live.length] ?? null);
        return (
          <Modal open onOpenChange={(o) => !o && setView(null)} className="max-w-4xl" title={`${catLabel(w, view.category)} · ${title}`} description={`Captured ${fmtAt(view.capturedAt)}${view.lat != null && view.lng != null ? ` · ${view.lat.toFixed(5)}, ${view.lng.toFixed(5)}${view.gpsAccuracy != null ? ` ±${Math.round(view.gpsAccuracy)}m` : ""}` : ""}`}
            footer={<>
              {live.length > 1 && <Button variant="outline" onClick={() => go(-1)}><ChevronLeft className="size-4" aria-hidden /> Previous</Button>}
              {live.length > 1 && <Button variant="outline" onClick={() => go(1)}>Next <ChevronRight className="size-4" aria-hidden /></Button>}
              <Button variant="outline" className={on ? undefined : "border-[#D97706] text-[#B45309] hover:bg-[#FFFBEB]"} onClick={() => togglePhoto(view.id, !on)}>{on ? "Remove from rework" : "Select for rework"}</Button>
            </>}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
            {view.url ? <img src={view.editedUrl ?? view.url} alt={catLabel(w, view.category)} className="max-h-[65vh] w-full rounded-lg bg-[#111827] object-contain" /> : <p className="text-sm text-[#6B7280]">No preview</p>}
            {live.length > 1 && <p className="mt-2 text-center text-xs text-[#6B7280]">{i + 1} of {live.length}{on ? " · selected for rework" : ""}</p>}
          </Modal>
        );
      })()}
    </Modal>
  );
}
