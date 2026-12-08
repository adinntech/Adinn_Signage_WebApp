"use client";

import { useEffect, useMemo, useState } from "react";
import { Box, CalendarClock, CalendarDays, ChevronRight, CircleCheck, CircleX, Clock, Copy, Expand, ExternalLink, History, Image as ImageIcon, Info, Layers, ListChecks, MapPin, MessageSquareText, Mic, RotateCcw, Send, Store, UserRound } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/modal";
import { markName } from "@/components/recce-review/board-review";
import { BoardUnits, RenderTile } from "./board-units";
import { RecceReports, SalesManagerCard } from "./shop-extras";
import { allUnits, catLabel, fmtIst, personName } from "@/components/unit-review/unit-shared";
import { useApprovalWorkspace } from "@/lib/api/projectApproval";
import type { TrackShop } from "@/lib/api/projectTracking";
import { boardLabel, useStartReview, useTimeline, type TimelineEvent, type Workspace, type WsBoard, type WsPhoto, type WsRework } from "@/lib/api/recceReview";
import { cn } from "@/lib/utils";
import { fmtAt, RED, StatusBadge } from "./ui";

type Tab = "info" | "units" | "activity";

/** The phone's generated pictures of a board (2D drawing, 3D preview): shown with the board, never as site photos. */
const RENDERS = ["DRAWING_2D", "VIEW_3D"];
const isRender = (category: string) => RENDERS.includes(category);
const human = (s: string) => s.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const answerText = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : Array.isArray(v) ? v.join(", ") : String(v));
const boardOf = (w: Workspace, mediaKey: string | null | undefined) => { const b = w.mediaItems.find((m) => m.key === mediaKey); return b ? boardLabel(b) : ""; };

/**
 * Selected shop: Shop Information (with every board, its details and its 2D / 3D pictures), the shop review (the same board review and
 * decision panel as Recce Review: mark photos / board details / checklist items, Approve, send back, change decision) and the activity.
 */
export function ShopPanel({ shop }: { shop: TrackShop }) {
  const ws = useApprovalWorkspace(shop.version > 0 ? shop.submissionId : null);
  if (shop.version === 0) {
    return (
      <div className="space-y-4 pb-4">
        <Facts shop={shop} />
        <EmptyState icon={Store} title={shop.status === "IN_PROGRESS" ? "Recce in progress" : "Recce not started yet"} description="Boards, photos, measurements and answers appear here once the shop is submitted." />
      </div>
    );
  }
  if (ws.isPending) return <div className="space-y-3 pb-4"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>;
  if (ws.isError) return <ErrorState error={ws.error} onRetry={() => ws.refetch()} title="Could not load this shop" />;
  // Same endpoint and data as the Recce Review workspace.
  return <Loaded w={ws.data as unknown as Workspace} shop={shop} />;
}

function Facts({ shop, w }: { shop: TrackShop; w?: Workspace }) {
  const toast = useToast();
  const photos = (w?.photos ?? []).filter((p) => !isRender(p.category));
  const front: WsPhoto | undefined = photos.find((p) => p.category === "SHOP_FRONT" && p.state === "SUBMITTED") ?? photos.find((p) => p.category === "SHOP_FRONT");
  const gps = photos.find((p) => p.lat != null && p.lng != null);
  const lat = gps?.lat ?? shop.lat;
  const lng = gps?.lng ?? shop.lng;
  const copy = () => {
    if (lat == null || lng == null) return;
    void navigator.clipboard?.writeText(`${lat}, ${lng}`).then(() => toast("GPS copied"), () => toast("Could not copy", "error"));
  };
  return (
    <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
      {front?.url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage link
        <img src={front.editedUrl ?? front.url} alt={`${shop.shopName ?? "Shop"} front view`} className="h-36 w-full rounded-2xl border-4 border-white object-cover shadow-md ring-1 ring-[#EEF0F3] sm:h-40" />
      ) : (
        <div className="grid h-36 place-items-center rounded-2xl bg-[#F3F4F6] text-[#9CA3AF] shadow-inner sm:h-40"><Store className="size-8" aria-hidden /></div>
      )}
      <dl className="grid gap-x-8 gap-y-4 text-sm lg:grid-cols-2">
        <div className="space-y-4 lg:border-r lg:border-[#EEF0F3] lg:pr-6">
          <Fact icon={Store} label="Shop" value={shop.shopName ?? "-"} sub={`Shop ID ${shop.siteCode}${w?.project.client ? ` · ${w.project.client}` : ""}`} />
          <Fact icon={UserRound} label="Assigned to" value={shop.team ?? "-"} sub={shop.channel === "VENDOR" ? `Vendor · allocated ${fmtAt(shop.allocatedAt)}` : shop.channel === "IN_HOUSE" ? `In-house · allocated ${fmtAt(shop.allocatedAt)}` : "Not allocated"} />
          <div className="flex gap-3">
            <CalendarClock className="mt-0.5 size-5 shrink-0" style={{ color: RED }} aria-hidden />
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={shop.status} />
              {shop.submittedAt && <span className="text-xs text-[#6B7280]">Last submitted {fmtAt(shop.submittedAt)}</span>}
            </div>
          </div>
        </div>
        <div className="space-y-4">
          <Fact icon={MapPin} label="Location" value={w?.shop.address || shop.address || shop.location || "-"} sub={shop.district ?? undefined} />
          <div className="flex min-w-0 gap-3">
            <MapPin className="mt-0.5 size-5 shrink-0" style={{ color: RED }} aria-hidden />
            <div className="min-w-0">
              <dt className="text-xs text-[#6B7280]">GPS {gps ? "(from photos)" : "(shop location)"}</dt>
              {lat != null && lng != null ? (
                <dd className="flex flex-wrap items-center gap-2 font-medium text-[#111827]">
                  <span className="text-base font-semibold tabular-nums">{lat.toFixed(6)}, {lng.toFixed(6)}</span>
                  <button type="button" onClick={copy} className="rounded p-0.5 text-[#6B7280] hover:bg-[#F3F4F6]" aria-label="Copy GPS coordinates"><Copy className="size-3.5" /></button>
                  <a href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-[#2563EB] hover:underline">Maps<ExternalLink className="size-3.5" aria-hidden /></a>
                </dd>
              ) : <dd className="text-[#6B7280]">Not available</dd>}
              {gps && <dd className="text-xs text-[#6B7280]">Captured {fmtAt(gps.capturedAt)}{gps.gpsAccuracy != null ? ` · ±${Math.round(gps.gpsAccuracy)} m` : ""}</dd>}
            </div>
          </div>
        </div>
      </dl>
    </div>
  );
}

function Fact({ icon: Icon, label, value, sub }: { icon: typeof MapPin; label: string; value: string; sub?: string }) {
  return (
    <div className="flex min-w-0 gap-3">
      <Icon className="mt-0.5 size-5 shrink-0" style={{ color: RED }} aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-[#6B7280]">{label}</dt>
        <dd className="break-words text-base font-semibold text-[#111827]">{value}</dd>
        {sub && <dd className="text-xs text-[#6B7280]">{sub}</dd>}
      </div>
    </div>
  );
}

function Loaded({ w, shop }: { w: Workspace; shop: TrackShop }) {
  const [tab, setTab] = useState<Tab>("units");
  const [zoom, setZoom] = useState<WsPhoto | null>(null);
  const start = useStartReview(w.id);
  // Opening a submission that waits for my stage marks the review as started (same rule as Recce Review).
  useEffect(() => {
    if (w.me.canDecide && w.status === "SUBMITTED") start.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id, w.status, w.me.canDecide]);
  const version = w.versions.find((v) => v.version === w.currentVersion);
  const boards = w.boards ?? [];
  const tabs: { key: Tab; label: string; icon: typeof Info }[] = [
    { key: "info", label: "Shop Information", icon: Info },
    { key: "units", label: `Units & Photos (${allUnits(w).length || (version?.mediaItems.length ?? boards.length)})`, icon: Layers },
    { key: "activity", label: "Activity", icon: History },
  ];
  return (
    <div className="pb-4">
      <div role="tablist" aria-label="Shop sections" className="flex gap-2 overflow-x-auto border-b border-[#EEF0F3]">
        {tabs.map((t) => {
          const on = tab === t.key;
          return (
            <button key={t.key} id={`pt-shop-tab-${t.key}`} type="button" role="tab" aria-selected={on} aria-controls="pt-shop-panel" onClick={() => setTab(t.key)} className={cn("relative flex h-11 shrink-0 items-center gap-2 px-4 text-[15px] font-semibold transition-colors", on ? "" : "text-[#4B5563] hover:text-[#111827]")} style={on ? { color: RED } : undefined}>
              <t.icon className="size-5" aria-hidden />{t.label}
              {on && <span className="absolute inset-x-1 -bottom-px h-[3px] rounded-full" style={{ background: RED }} aria-hidden />}
            </button>
          );
        })}
      </div>
      <div id="pt-shop-panel" role="tabpanel" aria-labelledby={`pt-shop-tab-${tab}`} className="pt-5">
        {tab === "info" && (
          <div className="space-y-4">
            <Facts shop={shop} w={w} />
            <div className="grid gap-4 lg:grid-cols-2">
              <SalesManagerCard w={w} />
              <RecceReports id={w.id} />
            </div>
            <BoardCards boards={boards} onOpen={setZoom} />
          </div>
        )}
        {tab === "units" && (version
          ? <BoardUnits w={w} version={version} onZoom={setZoom} />
          : <EmptyState title="This version was not found" />)}
        {tab === "activity" && <Timeline w={w} onZoom={setZoom} />}
      </div>
      {zoom && <PhotoModal w={w} p={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

/* ------------------------------------------------ boards: details and 2D / 3D pictures ------------------------------------------------ */

/** Every board as the phone sent it: number, media type, size, quantity, side, installation, site answers and its 2D / 3D pictures. */
function BoardCards({ boards, onOpen }: { boards: WsBoard[]; onOpen: (p: WsPhoto) => void }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#EEF0F3]">
      <h3 className="flex items-center gap-2.5 bg-gradient-to-r from-[#FEF2F2] via-[#FFF7F7] to-white px-4 py-2.5 text-sm font-bold text-[#111827]"><Layers className="size-4" style={{ color: RED }} aria-hidden />Boards ({boards.length})</h3>
      {!boards.length ? <p className="px-4 py-3 text-xs text-[#6B7280]">No boards recorded yet.</p> : (
        <div className="@container p-3">
          <div className="grid gap-3 @min-[640px]:grid-cols-2">
            {boards.map((b) => {
              const answers = Object.entries(b.answers ?? {}).filter(([, v]) => v !== null && v !== "");
              const chips = [
                b.width && b.height ? `${b.width} × ${b.height} ${b.unit ?? "FT"}` : "Size not measured",
                `Qty ${b.quantity ?? 1}`,
                b.sided ? (b.sided === "DOUBLE" ? "Double side" : "Single side") : null,
                b.installationType ? human(b.installationType) : null,
              ].filter(Boolean) as string[];
              return (
                <article key={b.key} className="rounded-xl border border-[#EEF0F3] bg-white p-3 shadow-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-bold text-[#111827]">{b.label ?? boardLabel(b)}</p>
                    <p className="text-xs text-[#6B7280]">{b.name}{b.mediaCode ? ` · ${b.mediaCode}` : ""} · {b.photoCount} photo{b.photoCount === 1 ? "" : "s"}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">{chips.map((c) => <span key={c} className="rounded-md bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#374151]">{c}</span>)}</div>
                  {answers.length > 0 && (
                    <dl className="mt-2 grid gap-x-3 gap-y-1 text-xs @min-[640px]:grid-cols-1">
                      {answers.map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-[#6B7280]">{human(k)}:</dt><dd className="font-medium text-[#111827]">{answerText(v)}</dd></div>)}
                    </dl>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <RenderTile label="2D Drawing" p={b.drawing2d} onOpen={onOpen} />
                    <RenderTile label="3D Preview" p={b.view3d} onOpen={onOpen} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function PhotoModal({ w, p, onClose }: { w: Workspace; p: WsPhoto; onClose: () => void }) {
  const board = boardOf(w, p.mediaKey);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} className="max-w-4xl" title={`${catLabel(w, p.category)}${board ? ` · ${board}` : ""}`} description={p.capturedAt ? `Captured ${fmtIst(p.capturedAt)}` : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
      {p.url ? <img src={p.editedUrl ?? p.url} alt={catLabel(w, p.category)} className="max-h-[70vh] w-full rounded-lg bg-[#111827] object-contain" /> : <p className="text-sm text-[#6B7280]">No preview</p>}
    </Modal>
  );
}

/* ------------------------------------------------ activity ------------------------------------------------ */

/** Icon, colour and decision chip per activity type (display only). */
const EVENT_LOOK = (type: string): { Icon: typeof Info; color: string; bg: string; chip?: string } => {
  if (/REVERT|CHANGED/.test(type)) return { Icon: RotateCcw, color: "#C2410C", bg: "#FFF7ED", chip: "Changed" };
  if (/REJECT|REWORK_REQUESTED|ADDITIONAL/.test(type)) return { Icon: CircleX, color: "#DC2626", bg: "#FEF2F2", chip: "Sent back" };
  if (/APPROV/.test(type)) return { Icon: CircleCheck, color: "#16A34A", bg: "#F0FDF4", chip: "Approved" };
  if (/MARK/.test(type)) return { Icon: ListChecks, color: "#B45309", bg: "#FFFBEB", chip: "Marked" };
  if (/VOICE/.test(type)) return { Icon: Mic, color: "#9333EA", bg: "#FAF5FF" };
  if (/PHOTO|RENDER/.test(type)) return { Icon: ImageIcon, color: "#2563EB", bg: "#EFF6FF" };
  if (/VISIT|ASSIGN/.test(type)) return { Icon: MapPin, color: "#2563EB", bg: "#EFF6FF" };
  if (/SUBMI/.test(type)) return { Icon: Send, color: "#2563EB", bg: "#EFF6FF" };
  if (/COMMENT/.test(type)) return { Icon: MessageSquareText, color: "#0D9488", bg: "#F0FDFA" };
  return { Icon: History, color: "#64748B", bg: "#F1F5F9" };
};
const subOf = (e: TimelineEvent) => [e.mediaKey, e.version ? `Version V${e.version}` : null].filter(Boolean).join(" · ") || e.actor;
/** A rework item without a photo, in words: "GSB-01 · Quantity", or the checklist item's label. */
const ITEM_WORD: Record<string, string> = { FIX_MEASUREMENT: "Size", FIX_QUANTITY: "Quantity", FIX_MEDIA_TYPE: "Media type", ADDITIONAL_PHOTO: "More photos", OTHER: "Other" };
const itemName = (w: Workspace, i: WsRework["items"][number]) => {
  const what = i.label || (i.type === "ADDITIONAL_PHOTO" && i.categoryLabel ? `More photos: ${i.categoryLabel}` : ITEM_WORD[i.type] ?? human(i.type));
  const board = boardOf(w, i.mediaKey);
  return board && !i.label ? `${board} · ${what}` : what;
};

function Timeline({ w, onZoom }: { w: Workspace; onZoom: (p: WsPhoto) => void }) {
  const tl = useTimeline(w.id, {});
  const events = useMemo(() => [...(tl.data ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()), [tl.data]);
  const [sel, setSel] = useState<string | null>(null);
  if (tl.isPending) return <RowsSkeleton rows={4} />;
  if (tl.isError) return <ErrorState error={tl.error} onRetry={() => tl.refetch()} />;
  if (!events.length) return <EmptyState icon={History} title="No activity yet" />;
  const cur = events.find((e) => e.id === sel) ?? events[0]!;
  return (
    <div className="@container">
      <div className="grid gap-4 @min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ol className="relative space-y-2 pl-5 @min-[760px]:max-h-[65vh] @min-[760px]:overflow-y-auto @min-[760px]:pr-1">
          <span className="absolute bottom-3 left-[7px] top-3 w-px bg-[#E5E7EB]" aria-hidden />
          {events.map((e) => {
            const look = EVENT_LOOK(e.type);
            const on = e.id === cur.id;
            return (
              <li key={e.id} className="relative">
                <span className="absolute -left-[17px] top-1/2 size-2.5 -translate-y-1/2 rounded-full ring-2 ring-white" style={{ background: look.color }} aria-hidden />
                <button type="button" onClick={() => setSel(e.id)} aria-current={on} className={cn("flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left shadow-sm transition-colors", on ? "" : "border-[#EEF0F3] bg-white hover:bg-[#F9FAFB]")} style={on ? { borderColor: `${RED}80`, background: "#FFF5F5" } : undefined}>
                  <span className="grid size-9 shrink-0 place-items-center rounded-full" style={{ background: look.bg }}><look.Icon className="size-[18px]" style={{ color: look.color }} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[#111827]">{e.label}</span>
                    <span className="block truncate text-xs text-[#6B7280]">{subOf(e)}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[#4B5563]">{fmtIst(e.at)}</span>
                  <ChevronRight className="size-4 shrink-0" style={{ color: on ? RED : "#6B7280" }} aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
        <EventDetail key={cur.id} w={w} e={cur} onZoom={onZoom} />
      </div>
    </div>
  );
}

/**
 * One event in detail. For a send-back / decision change / marking: what was sent back, from the rework request of that version closest
 * in time (each photo with its reason, each board detail or checklist item with its remark), or the version's Rejected / Rework marks.
 */
function EventDetail({ w, e, onZoom }: { w: Workspace; e: TimelineEvent; onZoom: (p: WsPhoto) => void }) {
  const look = EVENT_LOOK(e.type);
  const v = e.version ? w.versions.find((x) => x.version === e.version) : undefined;
  const vn = v?.version ?? 0;
  const isBack = !!v && /REJECT|REWORK|ADDITIONAL|MARK|CHANGED/.test(e.type);
  const rw = isBack ? w.reworks.filter((r) => r.versionNo === vn).sort((a, b) => Math.abs(+new Date(a.requestedAt) - +new Date(e.at)) - Math.abs(+new Date(b.requestedAt) - +new Date(e.at)))[0] : undefined;
  const marks = isBack && !rw ? w.marks.filter((m) => m.versionNo === vn && (m.decision === "REJECTED" || m.decision === "REWORK")) : [];
  const rejected = new Map<string, string>();
  for (const i of rw?.items ?? []) if (i.photo) rejected.set(i.photo, i.note);
  for (const m of marks) if (m.kind === "PHOTO" && m.photo) rejected.set(m.photo, m.reason);
  const details = rw ? rw.items.filter((i) => !i.photo).map((i) => ({ key: i.id, text: itemName(w, i), reason: i.note, section: i.section ?? null }))
    : marks.filter((m) => m.kind !== "PHOTO").map((m) => ({ key: m.id, text: markName(w, m), reason: m.reason, section: null as string | null }));
  const site = (p: WsPhoto | undefined): p is WsPhoto => !!p && !isRender(p.category);
  const media: WsPhoto[] = e.photo
    ? w.photos.filter((p) => p.id === e.photo)
    : v ? v.photoIds.map((id) => w.photos.find((p) => p.id === id)).filter(site).sort((a, b) => Number(rejected.has(b.id)) - Number(rejected.has(a.id))).slice(0, isBack ? 30 : 6) : [];
  const at = e.at ? new Date(e.at) : null;
  return (
    <section className="h-fit min-w-0 rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm" aria-label={e.label}>
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full" style={{ background: look.bg }}><look.Icon className="size-5" style={{ color: look.color }} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-[#111827]">{e.label}</h3>
          <p className="text-sm text-[#6B7280]">{subOf(e)}</p>
        </div>
        {look.chip && <span className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold" style={{ color: look.color, background: look.bg }}><look.Icon className="size-3.5" aria-hidden />{look.chip}</span>}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#374151]">
        <span className="inline-flex items-center gap-2"><UserRound className="size-4 text-[#6B7280]" aria-hidden />{personName(e.actor) ?? "-"}{e.role ? <span className="text-xs text-[#9CA3AF]">({e.role})</span> : null}</span>
        {at && <span className="inline-flex items-center gap-2"><CalendarDays className="size-4 text-[#6B7280]" aria-hidden />{at.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })}</span>}
        {at && <span className="inline-flex items-center gap-2"><Clock className="size-4 text-[#6B7280]" aria-hidden />{at.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase()}</span>}
      </div>
      {isBack && (rejected.size > 0 || details.length > 0) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {rejected.size > 0 && <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-2.5 py-1 text-xs font-bold text-white"><ImageIcon className="size-3.5" aria-hidden />{rejected.size} photo{rejected.size === 1 ? "" : "s"} sent back</span>}
          {details.length > 0 && <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-2.5 py-1 text-xs font-bold text-white"><Box className="size-3.5" aria-hidden />{details.length} board / checklist item{details.length === 1 ? "" : "s"}</span>}
          <span className="inline-flex items-center rounded-lg bg-[#F3F4F6] px-2.5 py-1 text-xs font-semibold text-[#374151]">Version V{vn}</span>
          {rw && <span className="inline-flex items-center rounded-lg bg-[#F3F4F6] px-2.5 py-1 text-xs font-semibold text-[#374151]">{rw.stageLabel} · {rw.status === "OPEN" ? "Waiting for the recce person" : "Resubmitted"}</span>}
        </div>
      )}
      <div className="mt-4 rounded-xl bg-[#F7F8FA] px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-[#111827]"><MessageSquareText className="size-4 text-[#6B7280]" aria-hidden />Remarks</p>
        <p className={cn("mt-1 whitespace-pre-line text-sm", isBack ? "text-[#B91C1C]" : "text-[#374151]")}>{rw?.instructions || e.reason || "-"}</p>
        {e.changes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-xs text-[#4B5563]">{e.changes.map((c, i) => <li key={i}><span className="font-medium">{c.field}:</span> {String(c.oldValue ?? "-")} → {String(c.newValue ?? "-")}</li>)}</ul>
        )}
      </div>
      {details.length > 0 && (
        <div className="mt-4 rounded-xl border border-[#FECACA] bg-[#FFF5F5] px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#991B1B]"><Box className="size-4" aria-hidden />Board details and checklist sent back</p>
          <ul className="mt-2 space-y-1.5 text-xs">
            {details.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#DC2626] px-2 py-0.5 font-bold text-white">{d.text}</span>
                {d.section && <span className="rounded-md border border-[#FECACA] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#991B1B]">{human(d.section)}</span>}
                <span className="text-[#B91C1C]"><span className="font-medium text-[#374151]">Reason:</span> {d.reason || "-"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {media.length > 0 && (
        <div className="mt-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#111827]"><ImageIcon className="size-4 text-[#6B7280]" aria-hidden />{isBack ? `Photos of V${vn} (${media.length})` : `Related Media (${media.length})`}</p>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {media.map((p) => {
              const why = rejected.get(p.id);
              const bad = why !== undefined;
              const board = boardOf(w, p.mediaKey);
              return (
                <figure key={p.id} className={cn("overflow-hidden rounded-xl border bg-white", bad ? "border-[#DC2626] ring-2 ring-[#FCA5A5]" : "border-[#EEF0F3]", isBack && rejected.size > 0 && !bad && "opacity-70")}>
                  <button type="button" onClick={() => onZoom(p)} className="relative block w-full" aria-label={`Open ${catLabel(w, p.category)}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                    {p.url ? <img src={p.editedUrl ?? p.url} alt={catLabel(w, p.category)} loading="lazy" className="aspect-[4/3] w-full object-cover" /> : <span className="grid aspect-[4/3] place-items-center bg-[#F3F4F6] text-xs text-[#9CA3AF]">No preview</span>}
                    <span className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-4" /></span>
                    {bad && <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-bold text-white"><CircleX className="size-3" aria-hidden />SENT BACK</span>}
                    <span className="absolute bottom-1.5 left-1.5 max-w-[90%] truncate rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">{catLabel(w, p.category)}{board ? ` · ${board}` : ""}</span>
                  </button>
                  {bad && <figcaption className="bg-[#FEF2F2] px-2 py-1.5 text-[11px] text-[#B91C1C]"><span className="font-semibold">Reason:</span> {why || "-"}</figcaption>}
                </figure>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
