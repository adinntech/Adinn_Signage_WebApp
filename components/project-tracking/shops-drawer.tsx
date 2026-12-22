"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, CircleX, Clock, Layers, RotateCcw, Search, Store } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useApprovalView } from "./approval-view";
import { useClientBoards, useTrackingShops, type TrackMember, type TrackShop, type TrackShopFilters } from "@/lib/api/projectTracking";
import { cn } from "@/lib/utils";
import { ShopPanel } from "./shop-panel";
import { RED, STATUS } from "./ui";

const STATS = [
  { label: "Assigned", key: "assigned", Icon: Layers, color: "#2563EB", bg: "#EFF6FF", ring: "#DBEAFE" },
  { label: "Completed", key: "completed", Icon: CircleCheck, color: "#16A34A", bg: "#F0FDF4", ring: "#DCFCE7" },
  { label: "Pending", key: "pending", Icon: Clock, color: "#D97706", bg: "#FFFBEB", ring: "#FEF3C7" },
  { label: "Rework", key: "rejected", Icon: CircleX, color: "#DC2626", bg: "#FEF2F2", ring: "#FEE2E2" },
] as const;

// 2026-12-22: member drawer filter. All boards: shop status + client decision; Client approved: as-is / resized; Operations approved: search only.
type ClientTally = { approved: number; rejected: number; resized: number };
const ALL_OPTS = [
  ["", "All shops"], ["completed", "Completed"], ["pending", "Pending – all (review + not started)"], ["review", "Submitted – yet to review"], ["notstarted", "Recce not done yet"],
  ["rework", "Rework / rejected"], ["c_approved", "Client approved"], ["c_rejected", "Client rejected"], ["c_resized", "Client size changed"],
] as const;
const CLIENT_OPTS = [["", "All client approved"], ["c_asis", "Approved as-is"], ["c_resized", "Size changed"]] as const;
const KPI_FILTER: Record<string, string> = { assigned: "", completed: "completed", pending: "pending", rejected: "rework" };
// Board-level (same rule as the backend shopBuckets): a shop with one board in rework and one waiting is both pending and rework.
function matchStatus(s: TrackShop, st: string, c: ClientTally | undefined) {
  const b = s.boards;
  const shopRework = s.status === "REWORK" || s.status === "REJECTED";
  const notDone = s.status === "NOT_STARTED" || s.status === "IN_PROGRESS" || s.status === "NOT_ALLOCATED";
  const has = !!b?.total;
  const rework = has ? (b!.rework ?? 0) > 0 : shopRework;
  const review = has ? (b!.review ?? 0) > 0 : s.status === "SUBMITTED";
  const completed = has ? b!.team === b!.total : s.status === "COMPLETED";
  const pending = has ? b!.total - b!.team - (b!.rework ?? 0) > 0 : !completed && !shopRework;
  switch (st) {
    case "completed": return completed;
    case "pending": return pending;
    case "review": return review;
    case "notstarted": return notDone || (has && b!.total - b!.team - (b!.rework ?? 0) - (b!.review ?? 0) > 0);
    case "rework": return rework;
    case "c_approved": return !!c?.approved;
    case "c_rejected": return !!c?.rejected;
    case "c_resized": return !!c?.resized;
    case "c_asis": return !!c && c.approved > c.resized;
    default: return true;
  }
}

export type DrawerTarget = { kind: "member"; member: TrackMember } | { kind: "shop"; siteId: string; siteCode: string | null };

/**
 * Second reference design: a vendor's / staff member's shops as tabs (or one shop), Previous / Next, and the selected shop's
 * information, photos, measurements, history and the CS decision.
 */
export function ShopsDrawer({ projectId, target, onClose }: { projectId: string; target: DrawerTarget; onClose: () => void }) {
  const member = target.kind === "member" ? target.member : null;
  // 2026-12-22: Approval view: a member's shops with a team / client approved board only.
  const view = useApprovalView();
  const filter: TrackShopFilters = member
    ? { ...(member.channel === "VENDOR" ? { vendor: member.id } : { staff: member.id }), ...(view && view !== "all" ? { view } : {}), page: 1, limit: 100 }
    : { q: target.kind === "shop" ? (target.siteCode ?? undefined) : undefined, page: 1, limit: 20 };
  const q = useTrackingShops(projectId, filter);
  const all = (q.data?.items ?? []).filter((s) => member || target.kind !== "shop" || s.siteId === target.siteId);
  // Client decisions per shop (approved / rejected / resized boards), for the member filter and the tab marks.
  const cq = useClientBoards(member ? projectId : null);
  const tally = new Map<string, ClientTally>((cq.data?.shops ?? []).map((s) => [s.siteId, { approved: s.units.filter((u) => u.status === "APPROVED").length, rejected: s.units.filter((u) => u.status === "REJECTED").length, resized: s.units.filter((u) => u.resized).length }]));
  const v = view ?? "all";
  const [flt, setFlt] = useState({ view: v, q: "", st: "" });
  const f = flt.view === v ? flt : { view: v, q: "", st: "" }; // a new Approval view starts clean
  const setF = (p: Partial<{ q: string; st: string }>) => setFlt({ ...f, ...p });
  const reset = () => setFlt({ view: v, q: "", st: "" });
  const term = f.q.trim().toLowerCase();
  const list = member ? all.filter((s) => (!term || [s.shopName, s.dealerName, s.siteCode].some((x) => x?.toLowerCase().includes(term))) && matchStatus(s, v === "team" ? "" : f.st, tally.get(s.siteId))) : all;
  const filtered = !!term || (v !== "team" && !!f.st);
  const opts = v === "client" ? CLIENT_OPTS : ALL_OPTS;
  const ct = v === "client" ? all.reduce((a, s) => { const c = tally.get(s.siteId); if (c) { a.approved += c.approved; a.rejected += c.rejected; a.resized += c.resized; } return a; }, { approved: 0, rejected: 0, resized: 0 }) : null;
  const [picked, setPicked] = useState<string | null>(target.kind === "shop" ? target.siteId : null);
  const idx = Math.max(0, list.findIndex((s) => s.siteId === picked));
  const shop = list[idx];
  const tabs = useRef<HTMLDivElement>(null);
  const go = (d: number) => {
    const next = list[idx + d];
    if (!next) return;
    setPicked(next.siteId);
    tabs.current?.querySelector<HTMLElement>(`[data-site="${next.siteId}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  };

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      variant="drawer"
      className="max-w-6xl"
      title={member ? member.name : shop ? `Shop #${shop.siteCode}` : "Shop Details"}
      titleClassName="text-xl font-bold text-[#111827]"
      icon={<span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#FEF2F2] shadow-sm ring-1 ring-[#FEE2E2]"><Store className="size-6" style={{ color: RED }} aria-hidden /></span>}
      description={member ? `${member.channel === "VENDOR" ? "Vendor" : "In-house staff"} · ${member.assigned} shops allocated` : (shop?.shopName ?? undefined)}
    >
      {member && (
        <div className="mb-4 rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {STATS.map(({ label, key, Icon, color: c, bg, ring }) => (
              <button
                key={label}
                type="button"
                onClick={() => setF({ st: v === "all" ? KPI_FILTER[key] : "" })}
                title={v === "all" ? `Show ${label.toLowerCase()} shops` : undefined}
                className={cn("flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-shadow hover:shadow-md", v === "all" && key !== "assigned" && f.st === KPI_FILTER[key] && "ring-2")}
                style={{ background: bg, ["--tw-ring-color" as string]: c }}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-full" style={{ background: ring }}><Icon className="size-5" style={{ color: c }} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block text-2xl font-bold leading-7 tabular-nums" style={{ color: key === "assigned" ? "#111827" : c }}>{member[key]}</span>
                  <span className="block text-sm text-[#6B7280]">{label}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9CA3AF]" aria-hidden />
              <Input aria-label="Search shops" value={f.q} onChange={(e) => setF({ q: e.target.value })} placeholder="Search shop name or code…" className="pl-9" />
            </div>
            {v !== "team" && (
              <div className="sm:w-64">
                <Select aria-label="Shop status" value={f.st} onChange={(e) => setF({ st: e.target.value })}>
                  {opts.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
                </Select>
              </div>
            )}
            <button type="button" onClick={reset} disabled={!filtered} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#374151] hover:bg-[#F9FAFB] disabled:opacity-40"><RotateCcw className="size-4" aria-hidden />Reset</button>
            <span className="shrink-0 text-sm tabular-nums text-[#6B7280]">{list.length} of {all.length} shops</span>
          </div>
          {ct && <p className="mt-2 text-xs text-[#4B5563]">Client: <b className="text-[#047857]">{ct.approved} approved</b> · <b className="text-[#C2410C]">{ct.resized} resized</b> · <b className="text-[#B91C1C]">{ct.rejected} rejected</b> boards</p>}
        </div>
      )}

      {q.isPending ? <RowsSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the shops" /> : all.length === 0 ? <EmptyState icon={Store} title="No shops found" /> : list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-sm font-medium text-[#374151]">No shops match this filter</p>
          <button type="button" onClick={reset} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#374151] hover:bg-[#F9FAFB]"><RotateCcw className="size-4" aria-hidden />Reset</button>
        </div>
      ) : (
        <>
          {/* 2026-12-22: a vendor / staff member with one shop also gets its shop tab (the shop name). */}
          {(list.length > 1 || !!member) && (
            <div className="mb-4 flex items-center gap-2">
              <button type="button" onClick={() => go(-1)} disabled={idx === 0} className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#E5E7EB] bg-white text-[#374151] shadow-sm hover:bg-[#F9FAFB] disabled:opacity-40" aria-label="Previous shop"><ChevronLeft className="size-4" /></button>
              <div ref={tabs} role="tablist" aria-label="Shops" className="flex min-w-0 flex-1 gap-2 overflow-x-auto p-1">
                {list.map((s) => {
                  const active = s.siteId === shop?.siteId;
                  return (
                    <button
                      key={s.siteId}
                      data-site={s.siteId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPicked(s.siteId)}
                      className={cn("flex h-9 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-left text-sm transition-colors", active ? "border-transparent text-white shadow-md" : "border-[#E5E7EB] bg-white text-[#111827] shadow-sm hover:bg-[#F9FAFB]")}
                      style={active ? { background: RED } : undefined}
                      title={`${s.dealerName || s.shopName || s.siteCode} · #${s.siteCode} · ${STATUS[s.status].label}`}
                    >
                      <span className="size-2 rounded-full" style={{ background: active ? "#fff" : STATUS[s.status].color }} aria-hidden />
                      <span className="max-w-44 truncate font-medium">{s.dealerName || s.shopName || s.siteCode}</span>
                      {s.boards?.total ? <span className={cn("text-xs tabular-nums", active ? "text-white/80" : "text-[#6B7280]")} title="Approved boards / total boards">{v === "client" ? s.boards.client : s.boards.team}/{s.boards.total}</span> : null}
                      {s.boards?.rework ? <span className={cn("rounded-full px-1.5 text-[10px] font-bold", active ? "bg-white/20 text-white" : "bg-[#FEF2F2] text-[#B91C1C]")}>{s.boards.rework} rework</span> : null}
                      {!!tally.get(s.siteId)?.resized && <span className={cn("rounded-full px-1.5 text-[10px] font-bold", active ? "bg-white/20 text-white" : "bg-[#FFF7ED] text-[#C2410C]")}>Resized</span>}
                    </button>
                  );
                })}
              </div>
              <button type="button" onClick={() => go(1)} disabled={idx >= list.length - 1} className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#E5E7EB] bg-white text-[#374151] shadow-sm hover:bg-[#F9FAFB] disabled:opacity-40" aria-label="Next shop"><ChevronRight className="size-4" /></button>
            </div>
          )}
          {shop && (
            <div className="rounded-2xl border border-[#EEF0F3] bg-white px-4 pt-4 shadow-sm sm:px-5">
              <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <Store className="size-6" style={{ color: RED }} aria-hidden />
                <h3 className="text-lg font-bold text-[#111827]">Shop #{shop.siteCode}</h3>
                <span className="text-base text-[#6B7280]">{shop.shopName}</span>
                {list.length > 1 && (
                  <span className="ml-auto inline-flex items-center overflow-hidden rounded-lg border border-[#E5E7EB] text-sm text-[#374151]">
                    <button type="button" onClick={() => go(-1)} disabled={idx === 0} className="grid size-8 place-items-center hover:bg-[#F9FAFB] disabled:opacity-40" aria-label="Previous shop"><ChevronLeft className="size-4" /></button>
                    <span className="border-x border-[#E5E7EB] px-3 leading-8 tabular-nums">{idx + 1} of {list.length}</span>
                    <button type="button" onClick={() => go(1)} disabled={idx >= list.length - 1} className="grid size-8 place-items-center hover:bg-[#F9FAFB] disabled:opacity-40" aria-label="Next shop"><ChevronRight className="size-4" /></button>
                  </span>
                )}
              </div>
              <ShopPanel key={shop.siteId} shop={shop} />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
