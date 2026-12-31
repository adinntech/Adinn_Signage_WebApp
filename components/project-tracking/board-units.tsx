"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Camera, ChevronDown, CircleCheck, Expand, Hash, History, Image as ImageIcon, MapPin, Mic, RotateCcw, Ruler, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { flaggedIn, markName, myProblems, stageAnswer } from "@/components/recce-review/board-review";
import { UnitReview } from "@/components/unit-review/unit-review";
import { allUnits, catLabel, personName, UnitBadge } from "@/components/unit-review/unit-shared";
import { errorMessage } from "@/lib/api";
import { boardLabel, useSendBack, type BoardField, type BoardItem, type MarkDecision, type MarkTarget, type ReviewStage, type UnitStatus, type Workspace, type WsBoard, type WsMark, type WsPhoto, type WsVersion } from "@/lib/api/recceReview";
import { sqft } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ShopApproveModal, ShopRejectModal } from "./shop-modals";
import { fmtAt, RED } from "./ui";

/**
 * Units & Photos of Recce Tracking: the older unit screen (list of boards on the left, the selected board with Photos / Measurement & Q&A /
 * Versions on the right) on top of the Recce Review flow. Photos and board details are marked Approved / Rejected / Rework (each with its own
 * remark), and the header buttons decide the whole shop: Approve (one stage is enough), Send back (the marked items) or Rework.
 */

const LOOSE = "__other__";
const FIELD_LABEL: Record<BoardField, string> = { MEDIA_TYPE: "Media type", QUANTITY: "Quantity", SIZE: "Size" };
const WORD: Record<MarkDecision, string> = { APPROVED: "Approved", REJECTED: "Rejected", REWORK: "Rework" };
const TONE: Record<MarkDecision, string> = { APPROVED: "bg-[#ECFDF5] text-[#047857]", REJECTED: "bg-[#FEF2F2] text-[#B91C1C]", REWORK: "bg-[#FFFBEB] text-[#B45309]" };
const RENDERS = ["DRAWING_2D", "VIEW_3D"];
const human = (s: string) => s.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const answerText = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : Array.isArray(v) ? v.join(", ") : String(v));
const sizeText = (b: BoardItem | undefined) => (b?.width && b?.height ? `${b.width} × ${b.height} ${b.unit ?? "FT"}` : "Not measured");

interface Unit { key: string; board: BoardItem | null; label: string; photos: WsPhoto[] }

/** The boards of one version (plus "Other photos" for photos tied to no board), each with its site photos of that version. */
function unitsOf(w: Workspace, v: WsVersion): Unit[] {
  const ids = new Set(v.photoIds);
  const photos = w.photos.filter((p) => ids.has(p.id) && !RENDERS.includes(p.category));
  const boards = v.mediaItems ?? [];
  const known = new Set(boards.map((b) => b.key));
  const loose = photos.filter((p) => !known.has(p.mediaKey) && !isShopOverview(p)); // the shop overview has its own card
  return [
    ...boards.map((b) => ({ key: b.key, board: b, label: boardLabel(b), photos: photos.filter((p) => p.mediaKey === b.key) })),
    ...(loose.length ? [{ key: LOOSE, board: null, label: "Other photos", photos: loose }] : []),
  ];
}

/** A mark that is about this board in this version (one of its photos, or one of its details). */
const onUnit = (m: WsMark, u: Unit, ids: Set<string>) => (m.kind === "PHOTO" ? !!m.photo && ids.has(m.photo) : m.kind === "BOARD" && !!u.board && m.mediaKey === u.board.key);

const BOARD_FIELDS = ["MEDIA_TYPE", "QUANTITY", "SIZE"] as const;
/** Everything of one board that is approved one by one: its live photos and (a real board) its media type, quantity and size. */
const targetsOfUnit = (u: Unit): MarkTarget[] => [
  ...u.photos.filter((p) => p.state === "SUBMITTED").map((p): MarkTarget => ({ kind: "PHOTO", photo: p.id })),
  ...(u.board ? BOARD_FIELDS.map((field): MarkTarget => ({ kind: "BOARD", mediaKey: u.board!.key, field })) : []),
];
/** A board is approved when a stage approved every photo and detail of it (Approved marks, or the stage approved the whole shop) and nothing on it is sent back. */
function boardApproved(w: Workspace, v: WsVersion, u: Unit): boolean {
  const ts = targetsOfUnit(u);
  if (!ts.length || flaggedIn(w, v, u.board, u.photos.filter((p) => p.state === "SUBMITTED")) > 0) return false;
  return ts.every((t) => v.stages.some((s) => stageAnswer(w, v, s, t).decision === "APPROVED"));
}

/** One status per board, from the shop review and the marks on this board. Boards are approved one by one; the shop is approved with the last one. */
function statusOf(w: Workspace, v: WsVersion, u: Unit, anyFlagged: boolean): UnitStatus {
  if (w.status === "APPROVED") return "APPROVED";
  if (w.status === "REJECTED") return "REJECTED";
  const flagged = flaggedIn(w, v, u.board, u.photos.filter((p) => p.state === "SUBMITTED")) > 0;
  if (flagged) return "REWORK";
  if (boardApproved(w, v, u)) return "APPROVED";
  if (w.status === "REWORK_REQUIRED") return anyFlagged ? "UNDER_REVIEW" : "REWORK";
  if (w.status === "UNDER_REVIEW") return "UNDER_REVIEW";
  if (w.status === "SUBMITTED") return "SUBMITTED";
  return "DRAFT";
}

interface Said { stage: ReviewStage; decision: MarkDecision; who: string | null; at: string | null }
/** What each stage said about this board in this version: its Rejected / Rework marks on it, else its decision on the whole shop. */
function saidOf(w: Workspace, v: WsVersion, u: Unit): Said[] {
  const ids = new Set(u.photos.map((p) => p.id));
  const out: Said[] = [];
  for (const r of v.reviews) {
    const bad = w.marks.filter((m) => m.versionNo === v.version && m.stage === r.stage && m.decision !== "APPROVED" && onUnit(m, u, ids));
    if (bad.length) { out.push({ stage: r.stage, decision: bad.some((m) => m.decision === "REJECTED") ? "REJECTED" : "REWORK", who: bad[0]!.reviewer, at: bad[0]!.at }); continue; }
    // This stage approved the board itself (an Approved mark on every photo and detail).
    const ts = targetsOfUnit(u);
    const ok = w.marks.filter((m) => m.versionNo === v.version && m.stage === r.stage && m.decision === "APPROVED" && onUnit(m, u, ids));
    if (r.decision !== "APPROVED" && ts.length > 0 && ts.every((t) => stageAnswer(w, v, r.stage, t).decision === "APPROVED") && ok.length) {
      const lastOk = [...ok].sort((a, b) => new Date(b.at ?? 0).getTime() - new Date(a.at ?? 0).getTime())[0]!;
      out.push({ stage: r.stage, decision: "APPROVED", who: lastOk.reviewer, at: lastOk.at });
    } else if (r.decision === "APPROVED" || r.decision === "REJECTED") out.push({ stage: r.stage, decision: r.decision, who: r.reviewer, at: r.decidedAt });
  }
  return out;
}

function SaidChip({ s }: { s: Said }) {
  return <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-bold", TONE[s.decision])}>{s.stage} {WORD[s.decision]}</span>;
}

export function RenderTile({ label, p, onOpen }: { label: string; p: WsPhoto | null | undefined; onOpen: (p: WsPhoto) => void }) {
  if (!p?.url) return <div className="grid aspect-[4/3] place-items-center rounded-xl border border-dashed border-[#E5E7EB] bg-[#F9FAFB] px-2 text-center text-[11px] text-[#9CA3AF]">{label}<br />not drawn</div>;
  return (
    <button type="button" onClick={() => onOpen(p)} className="group relative block overflow-hidden rounded-xl border border-[#EEF0F3] bg-white" aria-label={`Open ${label}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
      <img src={p.editedUrl ?? p.url} alt={label} loading="lazy" className="aspect-[4/3] w-full bg-[#F8FAFC] object-contain" />
      <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-3.5" /></span>
      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">{label}</span>
    </button>
  );
}

/** Shops with a unit record (quantity 2 = two units): each unit is its own card with its own photos, measurement, Q&A, versions and Approve / Rework. */
export function BoardUnits({ w, version, onZoom }: { w: Workspace; version: WsVersion; onZoom: (p: WsPhoto) => void }) {
  return (
    <>
      <ShopOverview w={w} onZoom={onZoom} />
      {allUnits(w).length ? <UnitReview w={w} oneByOne rejectLabel="Rework" /> : <OlderBoardUnits w={w} version={version} onZoom={onZoom} />}
    </>
  );
}

/** The shop-level overview photo (one per shop, shared by every media type): no board key. */
const isShopOverview = (p: WsPhoto) => p.category === "SHOP_OVERVIEW" && !p.mediaKey;

/** Shown once per shop above the boards (never repeated per media type). Data comes from the same authorised workspace read. */
function ShopOverview({ w, onZoom }: { w: Workspace; onZoom: (p: WsPhoto) => void }) {
  const photo = w.photos.find((p) => isShopOverview(p) && p.state !== "REMOVED" && p.state !== "SUPERSEDED");
  const [broken, setBroken] = useState(false);
  return (
    <section className="mb-3 flex items-center gap-3 rounded-xl border border-[#EEF0F3] bg-white p-3" aria-label="Shop overview">
      {photo?.url && !broken ? (
        <button type="button" onClick={() => onZoom(photo)} className="shrink-0 overflow-hidden rounded-lg border border-[#EEF0F3]" aria-label="Open shop overview">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
          <img src={photo.editedUrl ?? photo.url} alt="Shop overview" loading="lazy" onError={() => setBroken(true)} className="h-20 w-28 bg-[#F8FAFC] object-cover" />
        </button>
      ) : (
        <div className="grid h-20 w-28 shrink-0 place-items-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F9FAFB] text-[#9CA3AF]"><ImageIcon className="size-5" /></div>
      )}
      <div className="min-w-0">
        <p className="text-sm font-bold text-[#102449]">Shop Overview Photo</p>
        <p className="text-xs text-[#6B7280]">
          {!photo ? "No shop overview photo uploaded" : broken || !photo.url ? "Could not load the shop overview photo" : "Shop level · shared by every media type of this shop"}
        </p>
        {photo && (
          // Evidence as the server stored it: device capture time, the photo's own GPS fix, server receipt time and who uploaded it.
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs text-[#374151]">
            <dt className="text-[#6B7280]">Captured</dt><dd>{fmtAt(photo.capturedAt)}</dd>
            <dt className="text-[#6B7280]">GPS</dt>
            <dd>{photo.lat != null && photo.lng != null ? `${photo.lat.toFixed(5)}, ${photo.lng.toFixed(5)}` : "Not available"}</dd>
            <dt className="text-[#6B7280]">Accuracy</dt><dd>{photo.gpsAccuracy != null ? `${Math.round(photo.gpsAccuracy)} m` : "Not available"}</dd>
            <dt className="text-[#6B7280]">Captured by</dt><dd>{personName(photo.uploadedBy) ?? "-"}</dd>
            <dt className="text-[#6B7280]">Uploaded</dt><dd>{fmtAt(photo.uploadedAt)}</dd>
            <dt className="text-[#6B7280]">Status</dt><dd>{photo.state === "SUBMITTED" ? "Submitted" : "Uploaded (draft)"}</dd>
          </dl>
        )}
      </div>
    </section>
  );
}

/** Older shops with no unit record: one card per board, decided with the shop-level marks. */
function OlderBoardUnits({ w, version, onZoom }: { w: Workspace; version: WsVersion; onZoom: (p: WsPhoto) => void }) {
  const units = useMemo(() => unitsOf(w, version), [w, version]);
  const [sel, setSel] = useState<string | null>(null);
  if (!units.length) return <EmptyState icon={ImageIcon} title="No boards or photos in this version" />;
  const anyFlagged = units.some((u) => flaggedIn(w, version, u.board, u.photos.filter((p) => p.state === "SUBMITTED")) > 0);
  const mine = myProblems(w, version.version);
  const current = units.find((u) => u.key === sel) ?? units.find((u) => mine.some((m) => m.mediaKey === u.key)) ?? units[0]!;

  return (
    // Sized by its own width (drawer or full page), not the window.
    <div className="@container">
      <div className="grid gap-3 @min-[760px]:grid-cols-[300px_minmax(0,1fr)] @min-[760px]:gap-4">
        <div className="min-w-0 rounded-2xl bg-[#F7F8FA] p-2 @min-[760px]:p-2.5">
          <h3 className="px-1.5 pb-2 pt-1 text-base font-bold text-[#111827]">Units ({units.length})</h3>
          <ul className="-mx-1 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-2 pt-1 @min-[760px]:mx-0 @min-[760px]:max-h-[65vh] @min-[760px]:flex-col @min-[760px]:overflow-y-auto @min-[760px]:overflow-x-visible @min-[760px]:p-0.5" aria-label="Units">
            {units.map((u) => {
              const active = u.key === current.key;
              const said = saidOf(w, version, u);
              const last = said.at(-1);
              return (
                <li key={u.key} className="w-[232px] shrink-0 snap-start @min-[760px]:w-auto">
                  <button
                    type="button"
                    onClick={() => setSel(u.key)}
                    aria-current={active}
                    className={cn("flex h-full min-h-[72px] w-full flex-col gap-1.5 rounded-xl border-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2", active ? "" : "border-[#E5E7EB] bg-white hover:border-[#D1D5DB]")}
                    style={active ? { borderColor: `${RED}AA`, background: "#FFF5F5" } : undefined}
                  >
                    <span className="flex w-full items-start justify-between gap-2">
                      <span className="min-w-0 text-base font-bold leading-6 text-[#111827]">{u.label}</span>
                      <UnitBadge status={statusOf(w, version, u, anyFlagged)} />
                    </span>
                    <span className="line-clamp-2 break-words text-sm leading-5 text-[#4B5563]">
                      {u.board ? `${u.board.name}${u.board.sided ? ` · ${u.board.sided === "DOUBLE" ? "Double side" : "Single side"}` : ""}` : "Not linked to a board"}
                    </span>
                    <span className="mt-auto flex flex-wrap items-center gap-1">
                      <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-bold text-[#374151]">V{version.version}</span>
                      {said.map((s) => <SaidChip key={s.stage} s={s} />)}
                      {last && <span className="basis-full text-xs text-[#6B7280]">{personName(last.who) ?? "-"} · {fmtAt(last.at)}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <UnitDetail key={current.key} w={w} version={version} unit={current} units={units} status={statusOf(w, version, current, anyFlagged)} onZoom={onZoom} />
      </div>
    </div>
  );
}

type Tab = "photos" | "measure" | "versions";

function UnitDetail({ w, version, unit, units, status, onZoom }: { w: Workspace; version: WsVersion; unit: Unit; units: Unit[]; status: UnitStatus; onZoom: (p: WsPhoto) => void }) {
  const [tab, setTab] = useState<Tab>("photos");
  const said = saidOf(w, version, unit);
  const versions = w.versions.filter((v) => (v.mediaItems ?? []).some((b) => b.key === unit.key) || v.photoIds.some((id) => w.photos.find((p) => p.id === id)?.mediaKey === unit.key) || (unit.key === LOOSE && v.version === version.version));
  const tabs: { key: Tab; label: string; icon: typeof ImageIcon }[] = [
    { key: "photos", label: `Photos (${unit.photos.length})`, icon: ImageIcon },
    ...(unit.board ? [{ key: "measure" as const, label: "Measurement & Q&A", icon: Ruler }] : []),
    { key: "versions", label: `Versions (${versions.length})`, icon: History },
  ];
  const title = unit.board ? `${unit.board.name} · ${unit.label}` : unit.label;

  return (
    <section className="min-w-0 rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm sm:p-4" aria-label={title}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 border-l-4 pl-3" style={{ borderColor: RED }}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-bold text-[#111827]">{title}</h3>
            <UnitBadge status={status} />
            <span className="rounded-md bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-bold">V{version.version}</span>
          </div>
          {said.map((s) => (
            <p key={s.stage} className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#4B5563]">
              <SaidChip s={s} />
              <span><span className="font-semibold text-[#111827]">{WORD[s.decision]} by:</span> {personName(s.who) ?? "-"}</span>
              <span><span className="font-semibold text-[#111827]">{WORD[s.decision]} on:</span> {fmtAt(s.at)}</span>
            </p>
          ))}
        </div>
        <ShopActions w={w} version={version} unit={unit} units={units} title={title} />
      </div>

      <div role="tablist" className="mt-4 flex gap-2 overflow-x-auto border-b border-[#EEF0F3]">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={cn("relative flex h-11 shrink-0 items-center gap-2 px-4 text-[15px] font-semibold", tab === t.key ? "" : "text-[#4B5563] hover:text-[#111827]")} style={tab === t.key ? { color: RED } : undefined}>
            <t.icon className="size-5" aria-hidden />{t.label}
            {tab === t.key && <span className="absolute inset-x-1 -bottom-px h-[3px] rounded-full" style={{ background: RED }} />}
          </button>
        ))}
      </div>

      <div className="space-y-4 pt-4">
        {tab === "photos" && <Photos w={w} version={version} unit={unit} onZoom={onZoom} />}
        {tab === "measure" && unit.board && <Measure w={w} version={version} board={unit.board} onZoom={onZoom} />}
        {tab === "versions" && <Versions w={w} unit={unit} versions={versions} onZoom={onZoom} />}
      </div>
    </section>
  );
}

/** The stage answers on one photo / board detail in this version, and every Rejected / Rework remark it got in any version. */
function Answers({ w, version, t, history }: { w: Workspace; version: WsVersion; t: MarkTarget; history: WsMark[] }) {
  const now = version.stages.map((s) => [s, stageAnswer(w, version, s, t)] as const).filter(([, a]) => a.decision !== "PENDING");
  return (
    <>
      {now.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {now.map(([s, a]) => <span key={s} className={cn("rounded px-1.5 py-0.5 text-[11px] font-bold", TONE[a.decision as MarkDecision])}>{s} {WORD[a.decision as MarkDecision]}{a.sent === false && a.decision !== "APPROVED" ? " · not sent" : ""}</span>)}
        </div>
      )}
      {history.map((m) => <p key={m.id} className="rounded-md bg-[#FEF2F2] px-2 py-1 text-[11px] text-[#B91C1C]">V{m.versionNo} {m.stage}: {m.reason || WORD[m.decision]}</p>)}
    </>
  );
}

function Photos({ w, version, unit, onZoom }: { w: Workspace; version: WsVersion; unit: Unit; onZoom: (p: WsPhoto) => void }) {
  if (!unit.photos.length) return <EmptyState icon={ImageIcon} title="No photos in this version" />;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
      {unit.photos.map((p) => {
        const label = catLabel(w, p.category);
        const t: MarkTarget = { kind: "PHOTO", photo: p.id };
        const live = p.state === "SUBMITTED";
        const bad = w.marks.filter((m) => m.photo === p.id && m.decision !== "APPROVED");
        const isNew = version.version > 1 && version.addedIds.includes(p.id);
        return (
          <figure key={p.id} className={cn("overflow-hidden rounded-xl border bg-white p-1.5 shadow-sm", p.url && p.editedUrl && "col-span-2", bad.some((m) => m.versionNo === version.version) ? "border-[#FCA5A5]" : "border-[#EEF0F3]", !live && "opacity-70")}>
            <div className="relative">
              {p.url && p.editedUrl ? (
                // A marked photo has two images: the Original Photo (no drawings) and the Drawing Photo (all markings). Both are shown.
                <div className="relative grid grid-cols-2 gap-1.5">
                  {([["Original", { ...p, editedUrl: null }], ["Drawing", p]] as const).map(([kind, view]) => (
                    <button key={kind} type="button" onClick={() => onZoom(view)} className="relative block w-full" aria-label={`Open ${label} ${kind} photo`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                      <img src={kind === "Original" ? p.url! : p.editedUrl!} alt={`${label} ${kind}`} loading="lazy" className="aspect-[4/3] w-full rounded-lg object-cover" />
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-2 py-0.5 text-xs font-semibold text-white">{kind === "Original" ? "Original Photo" : "Drawing Photo"}</span>
                      <span className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-4" /></span>
                    </button>
                  ))}
                  {isNew && <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#16A34A] px-1.5 text-[10px] font-bold text-white">NEW V{version.version}</span>}
                </div>
              ) : (
              <button type="button" onClick={() => onZoom(p)} className="block w-full" aria-label={`Open ${label}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                {p.url ? <img src={p.url} alt={label} loading="lazy" className="aspect-[4/3] w-full rounded-lg object-cover" /> : <span className="grid aspect-[4/3] place-items-center rounded-lg bg-[#F3F4F6] text-xs text-[#9CA3AF]">No preview</span>}
                <span className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-4" /></span>
                {isNew && <span className="absolute bottom-1.5 left-1.5 rounded bg-[#16A34A] px-1.5 text-[10px] font-bold text-white">NEW V{version.version}</span>}
              </button>
              )}
            </div>
            <figcaption className="space-y-1 px-1 pb-1 pt-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[#111827]"><Camera className="size-4 shrink-0" style={{ color: RED }} aria-hidden /><span className="truncate">{label}</span></p>
              <p className="flex items-center gap-1.5 text-xs text-[#4B5563]"><CalendarDays className="size-3.5 shrink-0" aria-hidden />{fmtAt(p.capturedAt)}{p.version ? ` · V${p.version}` : ""}</p>
              <p className="flex items-center gap-1.5 truncate text-xs text-[#4B5563]"><MapPin className="size-3.5 shrink-0" aria-hidden />{p.lat != null && p.lng != null ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}${p.gpsAccuracy != null ? ` ±${Math.round(p.gpsAccuracy)}m` : ""}` : "No GPS"}</p>
              {!live && <p className="text-[11px] font-semibold text-[#6B7280]">{p.state === "REMOVED" ? "Removed" : "Replaced"}</p>}
              <Answers w={w} version={version} t={t} history={bad} />
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function Measure({ w, version, board, onZoom }: { w: Workspace; version: WsVersion; board: BoardItem; onZoom: (p: WsPhoto) => void }) {
  const prev = w.versions.filter((v) => v.version < version.version).at(-1)?.mediaItems?.find((b) => b.key === board.key);
  const area = sqft(board.width, board.height, board.unit)?.toFixed(2) ?? null;
  const fields: { field: BoardField; icon: typeof Hash; value: string; old: string | null }[] = [
    { field: "MEDIA_TYPE", icon: Hash, value: `${board.name}${board.mediaCode ? ` · ${board.mediaCode}` : ""}`, old: prev && prev.name !== board.name ? prev.name : null },
    { field: "QUANTITY", icon: Hash, value: `${board.quantity ?? 1}`, old: prev && (prev.quantity ?? 1) !== (board.quantity ?? 1) ? `${prev.quantity ?? 1}` : null },
    { field: "SIZE", icon: Ruler, value: `${sizeText(board)}${area ? ` (${area} sq ft)` : ""}`, old: prev && sizeText(prev) !== sizeText(board) ? sizeText(prev) : null },
  ];
  const facts = [
    ["Side", board.sided ? (board.sided === "DOUBLE" ? "Double side" : "Single side") : null],
    ["Condition", board.condition ? human(board.condition) : null],
    ["Position", board.position ? human(board.position) : null],
    ["Installation", board.installationType ? human(board.installationType) : null],
    ["Installation notes", board.installationNotes || null],
    ["Notes", board.notes || null],
  ].filter(([, v]) => v) as [string, string][];
  const answers = Object.entries(board.answers ?? {}).filter(([, v]) => v !== null && v !== "");
  const ws: WsBoard | undefined = (w.boards ?? []).find((b) => b.key === board.key);

  return (
    <div className="space-y-4">
      <ul className="grid gap-3 sm:grid-cols-3">
        {fields.map(({ field, icon: Icon, value, old }) => {
          const t: MarkTarget = { kind: "BOARD", mediaKey: board.key, field };
          const bad = w.marks.filter((m) => m.kind === "BOARD" && m.mediaKey === board.key && m.field === field && m.decision !== "APPROVED");
          return (
            <li key={field} className={cn("space-y-1.5 rounded-lg border p-3", old ? "border-[#BBF7D0] bg-[#F0FDF4]" : "border-[#EEF0F3] bg-[#F9FAFB]")}>
              <div className="flex items-start gap-2">
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-xs text-[#6B7280]"><Icon className="size-3.5" aria-hidden />{FIELD_LABEL[field]}</span>
                  <span className="block text-base font-semibold text-[#111827]">{value}</span>
                  {old && <span className="block text-xs text-[#9CA3AF] line-through">{old}</span>}
                </span>
              </div>
              <Answers w={w} version={version} t={t} history={bad} />
            </li>
          );
        })}
      </ul>
      {facts.length > 0 && (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {facts.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#F9FAFB] px-3 py-2"><dt className="text-[#6B7280]">{k}</dt><dd className="font-medium text-[#111827]">{v}</dd></div>)}
        </dl>
      )}
      <div>
        <h4 className="mb-1.5 text-sm font-semibold text-[#111827]">Questions &amp; Answers</h4>
        {answers.length ? (
          <ul className="divide-y divide-[#F3F4F6] rounded-lg border border-[#F3F4F6]">
            {answers.map(([k, v]) => <li key={k} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm"><span className="text-[#6B7280]">{human(k)}</span><span className="font-medium text-[#111827]">{answerText(v)}</span></li>)}
          </ul>
        ) : <p className="text-xs text-[#9CA3AF]">No answers recorded for this board.</p>}
      </div>
      <div>
        <h4 className="mb-1.5 text-sm font-semibold text-[#111827]">2D Drawing &amp; 3D Preview</h4>
        <div className="grid max-w-md grid-cols-2 gap-3">
          <RenderTile label="2D Drawing" p={ws?.drawing2d} onOpen={onZoom} />
          <RenderTile label="3D Preview" p={ws?.view3d} onOpen={onZoom} />
        </div>
      </div>
    </div>
  );
}

/** Board-wise history: every version of this board with its details, its photos, what each stage marked on it and each stage's decision. */
function Versions({ w, unit, versions, onZoom }: { w: Workspace; unit: Unit; versions: WsVersion[]; onZoom: (p: WsPhoto) => void }) {
  // Accordion: the latest version starts open, older ones closed; each header opens / closes its version.
  const latest = versions.at(-1)?.version;
  const [open, setOpen] = useState<Set<number>>(() => new Set(latest != null ? [latest] : []));
  const toggle = (n: number) => setOpen((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  if (!versions.length) return <EmptyState icon={History} title="No versions yet" />;
  return (
    <ol className="space-y-3">
      {[...versions].reverse().map((v) => {
        const b = v.mediaItems?.find((x) => x.key === unit.key);
        const photos = v.photoIds.map((id) => w.photos.find((p) => p.id === id)).filter((p): p is WsPhoto => !!p && !RENDERS.includes(p.category) && (unit.key === LOOSE ? !(v.mediaItems ?? []).some((x) => x.key === p.mediaKey) : p.mediaKey === unit.key));
        const ids = new Set(photos.map((p) => p.id));
        const vu: Unit = { ...unit, board: b ?? unit.board, photos };
        const marks = w.marks.filter((m) => m.versionNo === v.version && onUnit(m, vu, ids));
        const flagged = new Set(marks.filter((m) => m.decision !== "APPROVED" && m.photo).map((m) => m.photo as string));
        const isOpen = open.has(v.version);
        return (
          <li key={v.version} className="rounded-xl border border-[#EEF0F3]">
            <button type="button" onClick={() => toggle(v.version)} aria-expanded={isOpen} aria-controls={`ver-${unit.key}-${v.version}`} className="flex w-full flex-wrap items-center gap-2 rounded-xl p-3 text-left hover:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-ring">
              <span className="rounded-md bg-[#111827] px-2 py-0.5 text-xs font-bold text-white">V{v.version}</span>
              <span className="text-sm text-[#4B5563]">Submitted {fmtAt(v.submittedAt)}{v.submittedBy ? ` by ${personName(v.submittedBy)}` : ""}</span>
              {v.version === w.currentVersion && <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[11px] font-bold text-[#1D4ED8]">Current</span>}
              {!isOpen && photos.length > 0 && <span className="text-xs text-[#9CA3AF]">{photos.length} photo{photos.length === 1 ? "" : "s"}</span>}
              <ChevronDown className={cn("ml-auto size-4 text-[#6B7280] transition-transform", isOpen && "rotate-180")} aria-hidden />
            </button>
            {isOpen && (
            <div id={`ver-${unit.key}-${v.version}`} className="px-3 pb-3">
            {b && <p className="mt-2 text-sm text-[#374151]"><span className="font-semibold">{b.name}</span> · Qty {b.quantity ?? 1} · {sizeText(b)}</p>}
            <ul className="mt-2 flex flex-wrap gap-2 text-xs">
              {v.reviews.map((r) => (
                <li key={r.stage} className="rounded-lg bg-[#F9FAFB] px-2 py-1">
                  <span className="font-semibold">{r.stageLabel}:</span> {r.decision === "VOID" ? "Not needed" : human(r.decision)}{r.reviewer ? ` · ${personName(r.reviewer)}` : ""}{r.decidedAt ? ` · ${fmtAt(r.decidedAt)}` : ""}
                  {r.rejectMode && r.decision !== "APPROVED" && <span className="block text-[#B45309]">Rework on: {r.rejectMode === "BOTH" ? "Photo & measurement" : human(r.rejectMode)}</span>}
                  {r.comment && <span className="block text-[#6B7280]">{r.comment}</span>}
                  {r.voiceNoteUrl && <span className="mt-1 flex items-center gap-1.5"><Mic className="size-3.5 text-[#9333EA]" aria-hidden /><audio controls preload="none" src={r.voiceNoteUrl} className="h-8 max-w-full" /></span>}
                </li>
              ))}
            </ul>
            {marks.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs">
                {marks.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("rounded px-1.5 py-0.5 font-bold", TONE[m.decision])}>{m.stage} {WORD[m.decision]}</span>
                    <span className="font-medium text-[#111827]">{markName(w, m)}</span>
                    {m.reason && <span className="text-[#B91C1C]">{m.reason}</span>}
                    <span className="text-[#9CA3AF]">{personName(m.reviewer) ?? "-"} · {fmtAt(m.at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {photos.length > 0 ? (
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">
                {photos.map((p) => (
                  <button key={p.id} type="button" onClick={() => onZoom(p)} className={cn("relative overflow-hidden rounded-lg border", flagged.has(p.id) ? "border-[#DC2626] ring-2 ring-[#FCA5A5]" : "border-[#EEF0F3]")} aria-label={`Open ${catLabel(w, p.category)} of V${v.version}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                    {p.url ? <img src={p.editedUrl ?? p.url} alt={catLabel(w, p.category)} loading="lazy" className="aspect-[4/3] w-full object-cover" /> : <span className="grid aspect-[4/3] place-items-center bg-[#F3F4F6] text-[10px] text-[#9CA3AF]">No preview</span>}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 py-0.5 text-[10px] text-white">{catLabel(w, p.category)}</span>
                  </button>
                ))}
              </div>
            ) : <p className="mt-2 text-xs text-[#9CA3AF]">No photos of this board in V{v.version}.</p>}
            </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * My stage's actions on one board, in the older unit modals. Rework: this board's photos / measurement go back for correction.
 * Approve: this board only (Approved marks on its photos and details); approving the LAST board that is not approved yet also approves
 * the shop (checklist, one stage is enough).
 */
function ShopActions({ w, version, unit, units, title }: { w: Workspace; version: WsVersion; unit: Unit; units: Unit[]; title: string }) {
  const sendBack = useSendBack(w.id);
  const toast = useToast();
  const [open, setOpen] = useState<null | "approve" | "reject">(null);
  const stage = w.me.stage;
  const can = w.me.canDecide && !!stage;
  const canChange = w.me.canChange && !!stage && !can;
  if (!stage || (!can && !canChange)) return null;
  // Marks saved earlier (for example on the Recce Review screen) and not sent yet: send them, or the shop cannot be approved.
  const problems = myProblems(w, w.currentVersion);
  const approved = boardApproved(w, version, unit);
  const remaining = units.filter((x) => x.key !== unit.key && !boardApproved(w, version, x)).map((x) => x.label);
  const back = () => {
    const comment = problems.map((m) => `${markName(w, m)}${m.reason ? `: ${m.reason}` : ""}`).join("; ").slice(0, 2000);
    sendBack.mutate({ marks: null, decision: { stage, decision: "REWORK", versionNo: w.currentVersion, comment, checklist: [], items: [] }, change: canChange }, { onSuccess: () => toast("Sent back to the recce person"), onError: (e) => toast(errorMessage(e), "error") });
  };

  return (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      {problems.length > 0 && (
        <Button size="sm" variant="outline" className="border-[#FDE68A] text-[#B45309] hover:bg-[#FFFBEB]" loading={sendBack.isPending} onClick={back} title="Items already marked and not sent yet"><Send className="size-3.5" aria-hidden /> Send back ({problems.length})</Button>
      )}
      <Button size="sm" variant="outline" className="border-[#FDE68A] text-[#B45309] hover:bg-[#FFFBEB]" onClick={() => setOpen("reject")}><RotateCcw className="size-3.5" aria-hidden /> Rework</Button>
      {can && !approved && (
        <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={problems.length > 0} onClick={() => setOpen("approve")} title={problems.length ? "Send back the marked items first" : remaining.length ? "Approve this board" : "Last board: approves the shop"}>
          <CircleCheck className="size-3.5" aria-hidden /> Approve
        </Button>
      )}
      {open === "approve" && <ShopApproveModal w={w} title={title} targets={targetsOfUnit(unit)} remaining={remaining} onClose={() => setOpen(null)} />}
      {open === "reject" && <ShopRejectModal w={w} board={unit.board} title={title} photos={unit.photos} change={canChange} onClose={() => setOpen(null)} />}
    </div>
  );
}
