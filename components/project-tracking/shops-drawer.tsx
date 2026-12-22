"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, CircleX, Clock, Layers, Store } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useApprovalView } from "./approval-view";
import { useTrackingShops, type TrackMember, type TrackShopFilters } from "@/lib/api/projectTracking";
import { cn } from "@/lib/utils";
import { ShopPanel } from "./shop-panel";
import { RED, STATUS } from "./ui";

const STATS = [
  { label: "Assigned", key: "assigned", Icon: Layers, color: "#2563EB", bg: "#EFF6FF", ring: "#DBEAFE" },
  { label: "Completed", key: "completed", Icon: CircleCheck, color: "#16A34A", bg: "#F0FDF4", ring: "#DCFCE7" },
  { label: "Pending", key: "pending", Icon: Clock, color: "#D97706", bg: "#FFFBEB", ring: "#FEF3C7" },
  { label: "Rejected", key: "rejected", Icon: CircleX, color: "#DC2626", bg: "#FEF2F2", ring: "#FEE2E2" },
] as const;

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
  const list = (q.data?.items ?? []).filter((s) => member || target.kind !== "shop" || s.siteId === target.siteId);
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
              <div key={label} className="flex items-center gap-3 rounded-xl px-4 py-3" style={{ background: bg }}>
                <span className="grid size-11 shrink-0 place-items-center rounded-full" style={{ background: ring }}><Icon className="size-5" style={{ color: c }} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block text-2xl font-bold leading-7 tabular-nums" style={{ color: key === "assigned" ? "#111827" : c }}>{member[key]}</span>
                  <span className="block text-sm text-[#6B7280]">{label}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {q.isPending ? <RowsSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the shops" /> : list.length === 0 ? <EmptyState icon={Store} title="No shops found" /> : (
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
