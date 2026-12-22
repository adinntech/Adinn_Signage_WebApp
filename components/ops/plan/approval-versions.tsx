"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BedDouble, Building2, CalendarDays, Car, Check, GitCompare, History, Home, Info, LayoutGrid, Layers, List, MapPin, RefreshCw, Search, Send, Store, UserRound, Users, Utensils, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import type { PlanShop } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { CHANGE_LABEL, STATUS_LOOK, type ApprovalView, type PlanDecision, type PlanItem, type PlanVersionView, type StaffLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import { SectionHead } from "./section-head";

const who = (i: PlanItem) => (i.kind === "IN_HOUSE" ? i.employeeName ?? "In-house" : i.vendorName ?? "Vendor");
const head = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.stage === "HEAD");
const cmd = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.stage === "CMD");
const WORD: Record<PlanDecision["decision"], string> = { APPROVED: "Approved", REJECTED: "Rejected", VENDOR_CHANGED: "Vendor changed" };

function DecisionCell({ d, waiting, notNeeded }: { d?: PlanDecision; waiting: boolean; notNeeded?: boolean }) {
  if (d) return (
    <span className="flex flex-col">
      <Badge dot tone={d.decision === "REJECTED" ? "danger" : d.decision === "VENDOR_CHANGED" ? "info" : "success"} className="w-fit font-semibold">{WORD[d.decision]}</Badge>
      <span className="mt-1 text-[11px] text-muted-foreground">{d.byName ?? "-"} · {formatDateTime(d.at)}</span>
    </span>
  );
  if (notNeeded) return <span className="text-xs text-muted-foreground">Not needed</span>;
  return waiting ? <Badge dot tone="warning" className="font-semibold">Waiting</Badge> : <span className="text-xs text-muted-foreground">–</span>;
}

/** Decision history of one line: who, when, what, why. */
export function DecisionTimeline({ item }: { item: PlanItem }) {
  if (!item.decisions.length) return <p className="text-xs text-muted-foreground">No decision yet.</p>;
  return (
    <ol className="space-y-2 border-l-2 border-[#e5e7eb] pl-3">
      {item.decisions.map((d, i) => (
        <li key={i} className="relative">
          <span className={cn("absolute -left-[19px] top-1 size-2.5 rounded-full", d.decision === "REJECTED" ? "bg-loss" : "bg-finance")} aria-hidden />
          <p className="text-xs font-semibold text-navy">{d.stage === "HEAD" ? "Operation Head" : "CMD"}: {WORD[d.decision]}{d.decision === "VENDOR_CHANGED" ? ` (${d.fromVendorName ?? "-"} → ${d.toVendorName ?? "-"})` : ""}</p>
          <p className="text-[11px] text-muted-foreground">{d.byName ?? "-"} · {formatDateTime(d.at)}</p>
          {d.comment && <p className="text-xs text-foreground/80">“{d.comment}”</p>}
          {d.suggestedVendorName && <p className="text-xs text-royal">Suggested vendor: <strong>{d.suggestedVendorName}</strong></p>}
        </li>
      ))}
    </ol>
  );
}

const tripDates = (i: PlanItem) => (i.tripStart ? `${formatDateTime(i.tripStart)}${i.tripEnd ? ` – ${formatDateTime(i.tripEnd)}` : ""}` : "-");

/** One line's card. In-house: shops, dates, days / nights, km, the cost split and work in hand. Vendor: shops and amount. With status and decisions. */
export function ExpenseCard({ item, actions }: { item: PlanItem; actions?: ReactNode; staff?: StaffLoad[] | undefined }) {
  const vendor = item.kind === "VENDOR";
  const look = STATUS_LOOK[item.status];
  const rejected = item.status === "REJECTED";
  const rows: [string, number, typeof Car][] = [["Travel", item.travel, Car], ["Food", item.food, Utensils], ["Stay", item.stay, BedDouble], ["Local / other", item.local + item.other, LayoutGrid]];
  const initials = who(item).split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const label = "mb-1.5 text-[13px] font-bold text-navy";
  return (
    <article className={cn("flex flex-col gap-3 rounded-2xl border p-4 shadow-soft transition-shadow hover:shadow-card", rejected ? "border-[#f5c2c2] bg-[#fffafa]" : "border-border bg-surface")}>
      <header className="flex items-start gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-full text-sm font-bold", vendor ? "bg-[#f1e6ff] text-vendor" : "bg-[#eef4ff] text-royal")}>{vendor ? <Building2 className="size-5" aria-hidden /> : initials || <UserRound className="size-5" aria-hidden />}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-bold leading-tight text-navy">{who(item)}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{vendor ? "Vendor · " : ""}{item.legName ?? item.legKey} · {item.shops} shop{item.shops === 1 ? "" : "s"}</p>
        </div>
        <Badge dot tone={look.tone} className="font-semibold">{look.label}</Badge>
      </header>
      {!vendor && (
        <div className="space-y-2 text-[13px]">
          <p className="flex items-center gap-2 font-medium text-foreground/90"><CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-label="Dates" />{tripDates(item)}</p>
          <p className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#eef4ff] px-2.5 py-1 text-xs font-semibold text-royal"><BedDouble className="size-3.5" aria-hidden />{item.days} day{item.days === 1 ? "" : "s"} / {item.nights} night{item.nights === 1 ? "" : "s"}</span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4F7FC] px-2.5 py-1 text-xs font-semibold text-navy" title="Round trip: start point → every shop → back to the start point"><MapPin className="size-3.5 text-muted-foreground" aria-hidden />{item.routeKm} km · Round trip</span>
          </p>
        </div>
      )}
      {/* 2026-12-16: "Work in Hand" removed from the person card (Operations, Operation Head, CMD). */}
      <div className="grid gap-4 border-t border-border pt-3">
        <div>
          <p className={label}>Cost Breakdown</p>
          <dl className="space-y-1 text-[13px]">
            {!vendor && rows.map(([k, v, Icon]) => <div key={k} className="flex items-center justify-between gap-2"><dt className="inline-flex items-center gap-2 text-muted-foreground"><Icon className="size-3.5" aria-hidden />{k}</dt><dd className="tabular-nums text-foreground">{inr(v)}</dd></div>)}
            <div className="mt-1.5 flex justify-between rounded-lg bg-[#F4F7FC] px-3 py-2 text-sm font-bold text-navy"><dt>Total</dt><dd className="tabular-nums">{inr(item.amount)}</dd></div>
          </dl>
        </div>
      </div>
      <div className="border-t border-border pt-3">
        <p className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[13px] font-bold text-navy">Decisions &amp; Status</span><span className={cn("text-[11px] font-semibold", item.needsCmd ? "text-approval" : "text-finance")}>{item.needsCmd ? "CMD approves after the Operation Head" : "Operation Head only"}</span></p>
        <DecisionTimeline item={item} />
      </div>
      {actions}
    </article>
  );
}

/**
 * Every "Send for Approval" as a version (V1, V2…): who does which area, the amount, the Head / CMD decision, what reached the
 * phone and what changed from the version before. `actions` adds the approver buttons (Operation Head / CMD screens).
 */
/** Tick boxes for bulk approval (Head screen): only on the latest open version, only lines that `can` be ticked. */
export interface LineSelect { can: (i: PlanItem) => boolean; picked: Set<string>; toggle: (key: string) => void }

type KindF = "" | "IN_HOUSE" | "VENDOR";
type StatusF = "" | "WAITING" | "APPROVED" | "REJECTED";
const statusOk = (i: PlanItem, s: StatusF) => !s || (s === "WAITING" ? i.status === "PENDING_HEAD" || i.status === "PENDING_CMD" : i.status === s);

/** Summary tile of a version: optional icon, small label, value. */
function SumTile({ icon: Icon, label, children }: { icon?: typeof Layers; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-[#F4F7FC] px-3 py-2">
      {Icon && <Icon className="size-[18px] shrink-0 text-navy" aria-hidden />}
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p>{children}</div>
    </div>
  );
}

export function ApprovalVersions({ view, actions, title = "Approval & versions", staff, select, shops, part, version, onVersion, toolbar, chipsOnly }: { /** Operations tab: only the version chips, no title row. */ chipsOnly?: boolean; /** Head / CMD: the version chips sit next to the title and pick the version outside. */ onVersion?: (n: number) => void; /** Shown between the filters and the table (bulk approve bar). */ toolbar?: ReactNode; view: ApprovalView; actions?: (item: PlanItem, v: PlanVersionView) => ReactNode; title?: string; staff?: StaffLoad[] | undefined; select?: LineSelect | undefined; shops?: Map<string, PlanShop> | undefined; /** Show only the table or only the in-house people cards (Operations tabs). Both by default. */ part?: "table" | "people"; /** Version picked outside (Head / CMD sticky bar): the version chips here are hidden. */ version?: number | null | undefined }) {
  const [own, setSel] = useState<number | null>(null);
  const sel = version !== undefined ? version : own;
  const [onlyChanges, setOnlyChanges] = useState(false);
  // Filters (2026-12-10): in-house / vendor, status. A name opens that line's shops.
  const [kind, setKind] = useState<KindF>("");
  const [st, setSt] = useState<StatusF>("");
  const [open, setOpen] = useState<PlanItem | null>(null);
  // In-house people tab (2026-12-11): search, status, area, sort and a grid / list view.
  const [pq, setPq] = useState("");
  const [pSt, setPSt] = useState<StatusF>("");
  const [pArea, setPArea] = useState("");
  const [pSort, setPSort] = useState<"amount-desc" | "amount-asc" | "name" | "shops">("amount-desc");
  const [pView, setPView] = useState<"grid" | "list">("grid");
  const [card, setCard] = useState<PlanItem | null>(null);
  // Approval table (2026-12-11): one toolbar: search, type, status, area.
  const [tq, setTq] = useState("");
  const [tArea, setTArea] = useState("");
  // People: 10 per page by default; back to page 1 when a filter changes.
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  useEffect(() => setPage(1), [pq, pSt, pArea, pSort, sel, size]);
  // 2026-12-22: approval table: 10 per page by default; back to page 1 when a filter, the version or the page size changes.
  const [tPage, setTPage] = useState(1);
  const [tSize, setTSize] = useState(10);
  useEffect(() => setTPage(1), [tq, tArea, kind, st, onlyChanges, sel, tSize]);
  if (!view.versions.length) return null;
  const v = view.versions.find((x) => x.versionNo === sel) ?? view.versions[0]!;
  const latest = v === view.versions[0];
  // 2026-12-16: who assigned a line and when: the Operations send of the version where it first appeared unchanged
  // (older versions with the same line), or the Operation Head when the Head gave the shops.
  const assignedBy = (i: PlanItem): { by: string | null; at: string; head: boolean } => {
    if (!i.addOnTo && i.addOnFromName && i.decisions[0]) return { by: i.decisions[0].byName ?? null, at: i.decisions[0].at, head: true };
    const idx = view.versions.indexOf(v);
    let from = v;
    for (let k = idx + 1; k < view.versions.length; k++) {
      const old = view.versions[k]!.items.find((x) => x.key === i.key);
      if (!old || old.fingerprint !== i.fingerprint) break;
      from = view.versions[k]!;
    }
    return { by: from.submittedBy, at: from.submittedAt, head: false };
  };
  const tNeedle = tq.trim().toLowerCase();
  const tHit = (i: PlanItem) => !tNeedle || [i.legName ?? i.legKey, who(i), String(i.amount), inr(i.amount), STATUS_LOOK[i.status]?.label ?? i.status, String(i.shops)].join(" ").toLowerCase().includes(tNeedle);
  const items = (onlyChanges ? v.items.filter((i) => i.change !== "SAME") : v.items).filter((i) => (!kind || i.kind === kind) && statusOk(i, st) && (!tArea || i.legKey === tArea) && tHit(i));
  // 2026-12-22: the rows the table shows (after search / filters / version), paged.
  const tRows = items.filter((i) => !(i.status === "REJECTED" && v.items.some((x) => !x.addOnTo && x.addOnFrom === i.key)));
  const tPages = Math.max(1, Math.ceil(tRows.length / tSize));
  const tPg = Math.min(tPage, tPages);
  const allAreas = [...new Map(v.items.map((i) => [i.legKey, i.legName ?? i.legKey])).entries()];
  const people = part === "people";
  const areas = [...new Map(v.items.filter((i) => i.kind === "IN_HOUSE").map((i) => [i.legKey, i.legName ?? i.legKey])).entries()];
  const needle = pq.trim().toLowerCase();
  const hit = (i: PlanItem) => !needle || [who(i), i.legName ?? i.legKey, ...i.siteIds.map((id) => shops?.get(id)?.name ?? "")].join(" ").toLowerCase().includes(needle);
  const inhouse = kind === "VENDOR" ? [] : v.items
    .filter((i) => i.kind === "IN_HOUSE" && statusOk(i, people ? pSt : st) && (!people || ((!pArea || i.legKey === pArea) && hit(i))))
    .sort((a, b) => !people ? 0 : pSort === "amount-asc" ? a.amount - b.amount : pSort === "name" ? who(a).localeCompare(who(b)) : pSort === "shops" ? b.shops - a.shops : b.amount - a.amount);
  const pages = Math.max(1, Math.ceil(inhouse.length / size));
  const pg = Math.min(page, pages);
  const shownPeople = people ? inhouse.slice((pg - 1) * size, pg * size) : inhouse;
  const pFiltered = !!(pq || pSt || pArea || pSort !== "amount-desc");
  const tActive = [kind, st, onlyChanges, tq.trim(), tArea].filter(Boolean).length;
  const ticks = !!select && latest && v.status === "OPEN";

  const chips = (
    <div role="tablist" aria-label="Versions" className="flex flex-wrap gap-1.5">
      {view.versions.map((x) => {
        const on = x === v;
        const dot = x.totals.pending ? "bg-approval" : x.totals.rejected ? "bg-loss" : "bg-finance";
        return (
          <button key={x.versionNo} type="button" role="tab" aria-selected={on} onClick={() => (onVersion ? onVersion(x.versionNo) : setSel(x.versionNo))} className={cn("inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[13px] font-bold shadow-soft transition-colors", on ? "border-royal bg-royal text-white" : "border-border bg-white text-navy hover:bg-[#F4F7FC]")}>
            {on ? <Check className="size-3.5" aria-hidden /> : <span className={cn("size-2 rounded-full", dot)} aria-hidden />}
            V{x.versionNo}{x.status === "OPEN" ? " (current)" : ""}
          </button>
        );
      })}
    </div>
  );

  return (
    <section className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        {(onVersion && !people) || chipsOnly ? <div className="border-b border-border px-4 py-3">{chips}</div> : (
        <SectionHead icon={part === "people" ? Home : History} tone={part === "people" ? "finance" : "royal"} title={part === "people" ? `In-house people · V${v.versionNo}` : title} sub={part === "people" ? "Each person's trip, cost, work in hand and decisions" : view.policy.mode === "HEAD_CMD" ? "Every line: Operation Head, then CMD" : "Operation Head approves every line"} className="border-b border-border"
          right={version !== undefined ? undefined : chips}
        />
        )}
        {people && (
          <div className="flex flex-wrap items-center gap-2.5 px-4 py-3">
            <div className="relative min-w-[220px] flex-[2]">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label="Search people" className="rounded-xl pl-9" placeholder="Search by name, district or shop…" value={pq} onChange={(e) => setPq(e.target.value)} />
            </div>
            <div className="min-w-[150px] flex-1"><Select aria-label="Status" value={pSt} onChange={(e) => setPSt(e.target.value as StatusF)} className="rounded-xl">
              <option value="">Status: All</option><option value="WAITING">Status: Waiting</option><option value="APPROVED">Status: Approved</option><option value="REJECTED">Status: Rejected</option>
            </Select></div>
            <div className="min-w-[150px] flex-1"><Select aria-label="Area" value={pArea} onChange={(e) => setPArea(e.target.value)} className="rounded-xl">
              <option value="">Area: All</option>{areas.map(([k, n]) => <option key={k} value={k}>Area: {n}</option>)}
            </Select></div>
            <div className="min-w-[210px] flex-1"><Select aria-label="Sort" value={pSort} onChange={(e) => setPSort(e.target.value as typeof pSort)} className="rounded-xl">
              <option value="amount-desc">Sort: Total amount (High–Low)</option><option value="amount-asc">Sort: Total amount (Low–High)</option><option value="name">Sort: Name (A–Z)</option><option value="shops">Sort: Shops (most first)</option>
            </Select></div>
            <div role="group" aria-label="View" className="flex rounded-xl border border-border p-0.5">
              {([["grid", LayoutGrid, "Cards"], ["list", List, "List"]] as const).map(([k, Icon, name]) => (
                <button key={k} type="button" aria-pressed={pView === k} aria-label={name} onClick={() => setPView(k)} className={cn("grid size-9 place-items-center rounded-lg transition-colors", pView === k ? "bg-royal text-white" : "text-navy hover:bg-[#F4F7FC]")}><Icon className="size-4" aria-hidden /></button>
              ))}
            </div>
            <button type="button" disabled={!pFiltered} onClick={() => { setPq(""); setPSt(""); setPArea(""); setPSort("amount-desc"); }} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-[13px] font-semibold text-navy hover:bg-[#F4F7FC] disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-surface">
              <RefreshCw className="size-3.5" aria-hidden />Reset filters
            </button>
          </div>
        )}
        {!people && <>

        <div className="grid gap-2.5 px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-[1fr_1.3fr_0.7fr_1.5fr_1.5fr]">
          <SumTile icon={Layers} label="Total cost"><p className="text-lg font-bold leading-tight tabular-nums text-navy">{inr(v.totals.amount)}</p></SumTile>
          <SumTile icon={Users} label="In-house / vendor"><p className="text-[15px] font-bold leading-tight tabular-nums text-navy">{inr(v.totals.inHouse)} / {inr(v.totals.vendor)}</p></SumTile>
          <SumTile icon={Store} label="Shops"><p className="text-lg font-bold leading-tight tabular-nums text-navy">{v.totals.shops}</p></SumTile>
          <SumTile label="Status"><div className="mt-0.5 flex flex-wrap gap-1"><Badge dot tone="success" className="font-semibold">{v.totals.approved} Approved</Badge>{v.totals.pending > 0 && <Badge dot tone="warning" className="font-semibold">{v.totals.pending} Waiting</Badge>}{v.totals.rejected > 0 && <Badge dot tone="danger" className="font-semibold">{v.totals.rejected} Rejected</Badge>}</div></SumTile>
          <SumTile icon={Send} label="Submitted"><p className="truncate text-[13px] font-semibold text-navy" title={v.submittedBy ?? undefined}>{v.submittedBy ?? "-"}</p><p className="text-[11px] text-muted-foreground">{formatDateTime(v.submittedAt)}{v.reason ? ` · ${v.reason}` : ""}</p></SumTile>
        </div>
        {v.justification && <p className="mx-4 mb-3 flex items-center gap-2 rounded-xl border border-[#cfe0ff] bg-[#f3f7ff] px-3 py-2 text-[13px] text-navy"><Info className="size-4 shrink-0 text-royal" aria-hidden />Note from Operations: {v.justification}</p>}

        {/* 2026-12-16: not on the Operation Head / CMD screens (they pass `actions`). */}
        {v.versionNo > 1 && !actions && !chipsOnly && (
          <div className="flex flex-wrap items-center gap-2 border-y border-border px-4 py-2.5 text-[13px]">
            <GitCompare className="size-4 text-royal" aria-hidden />
            <span className="font-semibold text-navy">Compared with V{v.versionNo - 1}:</span>
            <span>{v.items.filter((i) => i.change === "SAME").length} same · {v.items.filter((i) => i.change === "CHANGED").length} changed · {v.items.filter((i) => i.change === "NEW").length} new · {v.removed.length} removed</span>
            <label className="ml-auto inline-flex items-center gap-1.5 font-medium"><input type="checkbox" className="size-4 accent-[#2563EB]" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} /> Show changes only</label>
          </div>
        )}

        <div className={cn("flex flex-wrap items-center gap-2 px-4 py-3", v.versionNo <= 1 && "border-t border-border")}>
          <div className="relative min-w-[220px] flex-[2]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search allocations" className="pl-9" placeholder="Search area, person / vendor, amount, status, shops…" value={tq} onChange={(e) => setTq(e.target.value)} />
          </div>
          <div className="min-w-[150px] flex-1"><Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as KindF)}><option value="">Type: All</option><option value="IN_HOUSE">Type: In-house</option><option value="VENDOR">Type: Vendor</option></Select></div>
          <div className="min-w-[150px] flex-1"><Select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value as StatusF)}><option value="">Status: All</option><option value="WAITING">Status: Waiting</option><option value="APPROVED">Status: Approved</option><option value="REJECTED">Status: Rejected</option></Select></div>
          <div className="min-w-[150px] flex-1"><Select aria-label="Area" value={tArea} onChange={(e) => setTArea(e.target.value)}><option value="">Area: All</option>{allAreas.map(([k, n]) => <option key={k} value={k}>Area: {n}</option>)}</Select></div>
          <button type="button" disabled={!tActive} onClick={() => { setKind(""); setSt(""); setOnlyChanges(false); setTq(""); setTArea(""); }} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-semibold text-navy hover:bg-[#F4F7FC] disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-surface">
            <RefreshCw className="size-3.5" aria-hidden />Reset filters{tActive ? ` (${tActive})` : ""}
          </button>
          {shops && <p className="w-full text-xs text-muted-foreground">Click a name to see its shops</p>}
        </div>
        {ticks && toolbar && <div className="px-4 pb-3">{toolbar}</div>}

        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full min-w-[960px] overflow-hidden rounded-xl text-[13px]">
            <thead className="bg-[#eef3fb] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
              <tr>{ticks && <th className="w-10 px-3 py-2.5"><span className="sr-only">Select</span></th>}<th className="w-14 px-4 py-2.5">S.No</th><th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5">Done by</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Operation Head</th><th className="px-4 py-2.5">CMD</th><th className="px-4 py-2.5">Change</th>{actions && <th className="px-4 py-2.5">Action</th>}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {tRows.slice((tPg - 1) * tSize, tPg * tSize).map((i, n) => {
                const h = head(i);
                // Head gave this whole line to a new person: show the old name struck through, no separate rejected row.
                const was = !i.addOnTo && i.addOnFromName ? i.addOnFromName : null;
                const rejected = i.decisions.filter((d) => d.decision === "REJECTED").at(-1);
                return (
                  <tr key={i.key} className={cn("align-top transition-colors hover:bg-[#F8FAFC]", i.status === "REJECTED" && "bg-[#fdf0f0]", ticks && select!.picked.has(i.key) && "bg-[#eef4ff]")}>
                    {ticks && <td className="px-3 py-2.5">{select!.can(i) && <input type="checkbox" className="size-4 accent-[#2563EB]" aria-label={`Select ${i.legName ?? i.legKey}: ${who(i)}`} checked={select!.picked.has(i.key)} onChange={() => select!.toggle(i.key)} />}</td>}
                    <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{(tPg - 1) * tSize + n + 1}</td>
                    <td className="px-4 py-2.5 font-semibold text-navy">{i.legName ?? i.legKey}</td>
                    <td className="min-w-[280px] px-4 py-2.5">
                      {shops ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">{was && <><span className="font-medium text-loss line-through">{was}</span><span className="text-muted-foreground" aria-label="changed to">→</span></>}<button type="button" onClick={() => setOpen(i)} className="inline-flex items-center gap-1.5 font-medium text-royal hover:underline">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</button></span>
                      ) : <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">{was && <><span className="text-loss line-through">{was}</span><span className="text-muted-foreground" aria-label="changed to">→</span></>}{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</span>}
                      {(() => { const a = assignedBy(i); return <p className="mt-0.5 text-[11px] text-muted-foreground">Assigned by <span className="font-medium text-navy">{a.by ?? "-"}</span>{a.head ? " (Operation Head)" : " (Operations)"} · {formatDateTime(a.at)}</p>; })()}
                      {i.parts?.some((p) => p.kind === "EXTRA") && (
                        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge tone="info" className="font-semibold">+{i.parts.filter((p) => p.kind === "EXTRA").reduce((a, p) => a + p.shops, 0)} shops extra added</Badge>
                          <span className="text-muted-foreground">{i.parts.map((p) => `${p.kind === "EXTRA" ? `added ${p.shops}${p.fromName ? ` (of ${p.fromName})` : ""}` : `own ${p.shops}`} · ${inr(p.amount)}`).join(" + ")}</span>
                        </p>
                      )}
                      {!i.addOnTo && i.addOnFromName && <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs"><Badge tone="info" className="font-semibold">Changed by Operation Head</Badge><span className="text-muted-foreground">{i.addOnFromName}'s {i.shops} shop{i.shops === 1 ? "" : "s"} given to {who(i)}</span></p>}
                      {i.addOnTo && <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs"><Badge tone="warning" className="font-semibold">Add-on</Badge><span className="text-muted-foreground">{i.shops} shops{i.addOnFromName ? ` of ${i.addOnFromName}` : ""} added after this person's approval</span></p>}
                      {i.givenToName && <p className="mt-1.5 text-xs font-medium text-royal">Shops given to {i.givenToName} by the Operation Head</p>}
                      {rejected && (
                        <p className="mt-1.5 flex w-fit max-w-[360px] items-start gap-1.5 rounded-lg border border-[#f5c2c2] bg-[#fdecec] px-2.5 py-1 text-xs leading-snug text-loss"><XCircle className="mt-0.5 size-3 shrink-0" aria-hidden />{rejected.comment}{rejected.suggestedVendorName ? ` · Suggested vendor: ${rejected.suggestedVendorName}` : ""}</p>
                      )}
                      {h?.decision === "VENDOR_CHANGED" && <p className="mt-1 max-w-[360px] text-xs text-muted-foreground">Head changed vendor: <span className="font-medium text-royal">{h.fromVendorName}</span> → <span className="font-medium text-royal">{h.toVendorName}</span></p>}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{i.shops}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{inr(i.amount)}{i.releaseAmount != null && i.releaseAmount < i.amount && <span className="block text-[11px] font-medium text-approval">1st release {inr(i.releaseAmount)}<span className="block text-muted-foreground">balance {inr(Math.round((i.amount - i.releaseAmount) * 100) / 100)} after bills</span></span>}</td>
                    <td className="px-4 py-2.5"><DecisionCell d={h} waiting={i.status === "PENDING_HEAD"} /></td>
                    <td className="px-4 py-2.5"><DecisionCell d={cmd(i)} waiting={i.status === "PENDING_CMD"} notNeeded={!i.needsCmd} /></td>
                    
                    <td className="px-4 py-2.5">{i.change === "SAME" ? <Badge dot tone="neutral">Same{i.carriedFrom ? ` (V${i.carriedFrom})` : ""}</Badge> : <Badge dot tone={i.change === "NEW" ? "info" : "warning"}>{CHANGE_LABEL[i.change]}</Badge>}</td>
                    {actions && <td className="px-4 py-2.5">{latest && v.status === "OPEN" ? actions(i, v) : null}</td>}
                  </tr>
                );
              })}
              {!tRows.length && <tr><td colSpan={(actions ? 9 : 8) + (ticks ? 1 : 0)} className="px-4 py-6 text-center text-sm text-muted-foreground">No allocation matches these filters.</td></tr>}
              {v.removed.length > 0 && !onlyChanges && !kind && !st && !tArea && !tNeedle && v.removed.map((r) => (
                <tr key={`rm-${r.key}`} className="bg-[#F8FAFC] text-muted-foreground"><td className="px-4 py-2.5 line-through" colSpan={(actions ? 8 : 7) + (ticks ? 1 : 0)}>{r.label}</td><td className="px-4 py-2.5"><Badge tone="neutral" className="font-semibold">Removed</Badge></td></tr>
              ))}
            </tbody>
          </table>
          {tRows.length > 0 && <div className="mt-2 overflow-hidden rounded-xl border border-border"><Pagination meta={{ page: tPg, limit: tSize, total: tRows.length, totalPages: tPages }} onPage={setTPage} onLimit={setTSize} sizes={[10, 25, 100]} numbers noun="records" /></div>}
        </div>
        </>}
      </div>

      {part !== "table" && (inhouse.length > 0 ? (
        <div>
          {!people && <h4 className="mb-3 flex items-center gap-2 text-[17px] font-bold text-navy"><span className="grid size-8 place-items-center rounded-lg bg-[#e7f9ef] text-finance"><Home className="size-4" aria-hidden /></span>In-house people · V{v.versionNo}</h4>}
          {people && pView === "list" ? (
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-soft">
              <table className="w-full min-w-[900px] text-[13px]">
                <thead className="bg-[#eef3fb] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
                  <tr><th className="w-14 px-4 py-2.5">S.No</th><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5">Dates</th><th className="px-4 py-2.5">Days / nights</th><th className="px-4 py-2.5 text-right">Km</th><th className="px-4 py-2.5 text-right">Total</th><th className="px-4 py-2.5">Head</th><th className="px-4 py-2.5">CMD</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shownPeople.map((i, n) => (
                    <tr key={i.key} onClick={() => setCard(i)} className={cn("cursor-pointer align-top transition-colors hover:bg-[#F8FAFC]", i.status === "REJECTED" && "bg-[#fdf0f0]")}>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">{(pg - 1) * size + n + 1}</td>
                      <td className="px-4 py-3"><button type="button" onClick={(e) => { e.stopPropagation(); setCard(i); }} className="font-semibold text-royal hover:underline">{who(i)}</button></td>
                      <td className="px-4 py-3 text-navy">{i.legName ?? i.legKey}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{i.shops}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{tripDates(i)}</td>
                      <td className="px-4 py-3">{i.days} / {i.nights}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{i.routeKm}</td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-navy">{inr(i.amount)}</td>
                      <td className="px-4 py-3"><DecisionCell d={head(i)} waiting={i.status === "PENDING_HEAD"} /></td>
                      <td className="px-4 py-3"><DecisionCell d={cmd(i)} waiting={i.status === "PENDING_CMD"} notNeeded={!i.needsCmd} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination meta={{ page: pg, limit: size, total: inhouse.length, totalPages: pages }} onPage={setPage} onLimit={setSize} sizes={[10, 25, 50]} />
            </div>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                {shownPeople.map((i) => <ExpenseCard key={i.key} item={i} staff={staff} />)}
              </div>
              {people && inhouse.length > 10 && <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-surface"><Pagination meta={{ page: pg, limit: size, total: inhouse.length, totalPages: pages }} onPage={setPage} onLimit={setSize} sizes={[10, 25, 50]} /></div>}
            </>
          )}
        </div>
      ) : people ? <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted-foreground">{v.items.some((i) => i.kind === "IN_HOUSE") ? "No person matches these filters." : `No in-house person in V${v.versionNo}.`}</p> : null)}

      {card && (
        <Modal open onOpenChange={(o) => !o && setCard(null)} title={`${who(card)} · ${card.legName ?? card.legKey}`} description={`In-house · ${card.shops} shop${card.shops === 1 ? "" : "s"} · V${v.versionNo}`} className="max-w-2xl">
          <ExpenseCard item={card} staff={staff} />
        </Modal>
      )}

      {open && (
        <Modal open onOpenChange={(o) => !o && setOpen(null)} title={`${who(open)} · ${open.legName ?? open.legKey}`} description={`${open.kind === "IN_HOUSE" ? "In-house" : "Vendor"} · ${open.shops} shop${open.shops === 1 ? "" : "s"} · ${inr(open.amount)} · V${v.versionNo}`} className="max-w-2xl">
          {!shops?.size ? <p className="py-4 text-sm text-muted-foreground">Loading shops…</p> : (
            <div className="max-h-[60dvh] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[480px] text-[13px]">
                <thead className="sticky top-0 bg-[#eef4ff] text-left text-xs text-navy"><tr><th className="px-4 py-2.5">#</th><th className="px-4 py-2.5">Shop</th><th className="px-4 py-2.5">Location</th><th className="px-4 py-2.5">District</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {open.siteIds.map((id, n) => {
                    const s = shops.get(id);
                    return <tr key={id}><td className="px-3 py-1.5 text-muted-foreground tabular-nums">{n + 1}</td><td className="px-3 py-1.5 font-medium">{s?.name ?? "Shop removed"}</td><td className="px-3 py-1.5 text-muted-foreground">{s?.address || s?.location || "-"}</td><td className="px-3 py-1.5">{s?.district || "-"}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}
