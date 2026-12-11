"use client";

import { useState, type ReactNode } from "react";
import { BedDouble, Building2, CalendarDays, Car, Check, GitCompare, History, Home, Info, LayoutGrid, Layers, List, MapPin, Phone, RefreshCw, Search, Send, Store, UserRound, Users, Utensils, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import type { PlanShop } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { CHANGE_LABEL, STATUS_LOOK, type ApprovalView, type PlanDecision, type PlanItem, type PlanVersionView, type StaffLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import { SectionHead } from "./section-head";
import { StaffStats } from "./staff-workload";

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
export function ExpenseCard({ item, actions, staff }: { item: PlanItem; actions?: ReactNode; staff?: StaffLoad[] | undefined }) {
  const vendor = item.kind === "VENDOR";
  const load = !vendor && item.employee ? staff?.find((s) => s.id === item.employee) : undefined;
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
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4F7FC] px-2.5 py-1 text-xs font-semibold text-navy"><MapPin className="size-3.5 text-muted-foreground" aria-hidden />{item.routeKm} km</span>
          </p>
        </div>
      )}
      <div className={cn("grid gap-4 border-t border-border pt-3", load && "sm:grid-cols-2")}>
        <div>
          <p className={label}>Cost Breakdown</p>
          <dl className="space-y-1 text-[13px]">
            {!vendor && rows.map(([k, v, Icon]) => <div key={k} className="flex items-center justify-between gap-2"><dt className="inline-flex items-center gap-2 text-muted-foreground"><Icon className="size-3.5" aria-hidden />{k}</dt><dd className="tabular-nums text-foreground">{inr(v)}</dd></div>)}
            <div className="mt-1.5 flex justify-between rounded-lg bg-[#F4F7FC] px-3 py-2 text-sm font-bold text-navy"><dt>Total</dt><dd className="tabular-nums">{inr(item.amount)}</dd></div>
          </dl>
        </div>
        {load && (
          <div>
            <p className={label}>Work in Hand</p>
            <StaffStats s={load} className="flex-col items-start gap-1.5 text-[13px]" />
          </div>
        )}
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
    <div className="flex items-start gap-3 rounded-xl bg-[#F4F7FC] px-3.5 py-3">
      {Icon && <Icon className="mt-0.5 size-5 shrink-0 text-navy" aria-hidden />}
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p>{children}</div>
    </div>
  );
}

function Chips<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string, number][] }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[13px] font-medium text-muted-foreground">{label}</span>
      {options.map(([k, text, n]) => (
        <button key={k || "all"} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={cn("rounded-full border px-3 py-1 text-xs font-semibold transition-colors", value === k ? "border-royal bg-royal text-white" : "border-border bg-surface text-navy hover:bg-[#F4F7FC]")}>
          {text} <span className="tabular-nums opacity-80">{n}</span>
        </button>
      ))}
    </div>
  );
}

export function ApprovalVersions({ view, actions, title = "Approval & versions", staff, select, shops, part }: { view: ApprovalView; actions?: (item: PlanItem, v: PlanVersionView) => ReactNode; title?: string; staff?: StaffLoad[] | undefined; select?: LineSelect | undefined; shops?: Map<string, PlanShop> | undefined; /** Show only the table or only the in-house people cards (Operations tabs). Both by default. */ part?: "table" | "people" }) {
  const [sel, setSel] = useState<number | null>(null);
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
  if (!view.versions.length) return null;
  const v = view.versions.find((x) => x.versionNo === sel) ?? view.versions[0]!;
  const latest = v === view.versions[0];
  const items = (onlyChanges ? v.items.filter((i) => i.change !== "SAME") : v.items).filter((i) => (!kind || i.kind === kind) && statusOk(i, st));
  const people = part === "people";
  const areas = [...new Map(v.items.filter((i) => i.kind === "IN_HOUSE").map((i) => [i.legKey, i.legName ?? i.legKey])).entries()];
  const needle = pq.trim().toLowerCase();
  const hit = (i: PlanItem) => !needle || [who(i), i.legName ?? i.legKey, ...i.siteIds.map((id) => shops?.get(id)?.name ?? "")].join(" ").toLowerCase().includes(needle);
  const inhouse = kind === "VENDOR" ? [] : v.items
    .filter((i) => i.kind === "IN_HOUSE" && statusOk(i, people ? pSt : st) && (!people || ((!pArea || i.legKey === pArea) && hit(i))))
    .sort((a, b) => !people ? 0 : pSort === "amount-asc" ? a.amount - b.amount : pSort === "name" ? who(a).localeCompare(who(b)) : pSort === "shops" ? b.shops - a.shops : b.amount - a.amount);
  const count = (f: (i: PlanItem) => boolean) => v.items.filter(f).length;
  const ticks = !!select && latest && v.status === "OPEN";

  return (
    <section className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        <SectionHead icon={part === "people" ? Home : History} tone={part === "people" ? "finance" : "royal"} title={part === "people" ? `In-house people · V${v.versionNo}` : title} sub={part === "people" ? "Each person's trip, cost, work in hand and decisions" : view.policy.mode === "HEAD_CMD" ? "Every line: Operation Head, then CMD" : "Operation Head approves every line"} className="border-b border-border"
          right={
            <div role="tablist" aria-label="Versions" className="flex flex-wrap gap-1.5">
              {view.versions.map((x) => {
                const on = x === v;
                const dot = x.totals.pending ? "bg-approval" : x.totals.rejected ? "bg-loss" : "bg-finance";
                return (
                  <button key={x.versionNo} role="tab" aria-selected={on} onClick={() => setSel(x.versionNo)} className={cn("inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[13px] font-bold shadow-soft transition-colors", on ? "border-royal bg-royal text-white" : "border-border bg-white text-navy hover:bg-[#F4F7FC]")}>
                    {on ? <Check className="size-3.5" aria-hidden /> : <span className={cn("size-2 rounded-full", dot)} aria-hidden />}
                    V{x.versionNo}{x.status === "OPEN" ? " (current)" : ""}
                  </button>
                );
              })}
            </div>
          }
        />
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
          </div>
        )}
        {!people && <>

        <div className="grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <SumTile icon={Layers} label="Total"><p className="text-2xl font-bold tabular-nums text-navy">{inr(v.totals.amount)}</p></SumTile>
          <SumTile icon={Users} label="In-house / vendor"><p className="text-base font-bold tabular-nums text-navy">{inr(v.totals.inHouse)} / {inr(v.totals.vendor)}</p></SumTile>
          <SumTile icon={Store} label="Shops"><p className="text-xl font-bold tabular-nums text-navy">{v.totals.shops}</p></SumTile>
          <SumTile label="Status"><div className="mt-0.5 flex flex-col items-start gap-1"><Badge dot tone="success" className="font-semibold">{v.totals.approved} Approved</Badge>{v.totals.pending > 0 && <Badge dot tone="warning" className="font-semibold">{v.totals.pending} Waiting</Badge>}{v.totals.rejected > 0 && <Badge dot tone="danger" className="font-semibold">{v.totals.rejected} Rejected</Badge>}</div></SumTile>
          <SumTile icon={Send} label="Sent"><p className="text-[13px] font-semibold text-navy">{v.submittedBy ?? "-"} · {formatDateTime(v.submittedAt)}</p><p className="text-[11px] text-muted-foreground">{v.reason}</p></SumTile>
        </div>
        {v.justification && <p className="mx-4 mb-3 flex items-center gap-2 rounded-xl border border-[#cfe0ff] bg-[#f3f7ff] px-3 py-2 text-[13px] text-navy"><Info className="size-4 shrink-0 text-royal" aria-hidden />Note from Operations: {v.justification}</p>}

        {v.versionNo > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-y border-border px-4 py-2.5 text-[13px]">
            <GitCompare className="size-4 text-royal" aria-hidden />
            <span className="font-semibold text-navy">Compared with V{v.versionNo - 1}:</span>
            <span>{v.items.filter((i) => i.change === "SAME").length} same · {v.items.filter((i) => i.change === "CHANGED").length} changed · {v.items.filter((i) => i.change === "NEW").length} new · {v.removed.length} removed</span>
            <label className="ml-auto inline-flex items-center gap-1.5 font-medium"><input type="checkbox" className="size-4 accent-[#2563EB]" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} /> Show changes only</label>
          </div>
        )}

        <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", v.versionNo <= 1 && "border-t border-border")}>
          <Chips label="Type" value={kind} onChange={setKind} options={[["", "All", v.items.length], ["IN_HOUSE", "In-house", count((i) => i.kind === "IN_HOUSE")], ["VENDOR", "Vendor", count((i) => i.kind === "VENDOR")]]} />
          <span className="hidden h-6 border-l border-border sm:block" aria-hidden />
          <Chips label="Status" value={st} onChange={setSt} options={[["", "All", v.items.length], ["WAITING", "Waiting", count((i) => statusOk(i, "WAITING"))], ["APPROVED", "Approved", count((i) => i.status === "APPROVED")], ["REJECTED", "Rejected", count((i) => i.status === "REJECTED")]]} />
          {shops && <span className="text-xs text-muted-foreground">Click a name to see its shops</span>}
          <button type="button" disabled={!kind && !st && !onlyChanges} onClick={() => { setKind(""); setSt(""); setOnlyChanges(false); }} className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-navy shadow-soft hover:bg-[#F4F7FC] disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-surface">
            <RefreshCw className="size-3.5" aria-hidden />Reset filters{[kind, st, onlyChanges].filter(Boolean).length ? ` (${[kind, st, onlyChanges].filter(Boolean).length})` : ""}
          </button>
        </div>

        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full min-w-[960px] overflow-hidden rounded-xl text-[13px]">
            <thead className="bg-[#eef3fb] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
              <tr>{ticks && <th className="w-10 px-3 py-2.5"><span className="sr-only">Select</span></th>}<th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5">Done by</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Operation Head</th><th className="px-4 py-2.5">CMD</th><th className="px-4 py-2.5">Phone</th><th className="px-4 py-2.5">Change</th>{actions && <th className="px-4 py-2.5">Action</th>}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((i) => {
                const h = head(i);
                const rejected = i.decisions.filter((d) => d.decision === "REJECTED").at(-1);
                return (
                  <tr key={i.key} className={cn("align-top transition-colors hover:bg-[#F8FAFC]", i.status === "REJECTED" && "bg-[#fdf0f0]", ticks && select!.picked.has(i.key) && "bg-[#eef4ff]")}>
                    {ticks && <td className="px-3 py-2.5">{select!.can(i) && <input type="checkbox" className="size-4 accent-[#2563EB]" aria-label={`Select ${i.legName ?? i.legKey}: ${who(i)}`} checked={select!.picked.has(i.key)} onChange={() => select!.toggle(i.key)} />}</td>}
                    <td className="px-4 py-2.5 font-semibold text-navy">{i.legName ?? i.legKey}</td>
                    <td className="px-4 py-2.5">
                      {shops ? (
                        <button type="button" onClick={() => setOpen(i)} className="inline-flex items-center gap-1.5 font-medium text-royal hover:underline">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</button>
                      ) : <span className="inline-flex items-center gap-1.5 font-medium">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</span>}
                      {rejected && (
                        <p className="mt-1.5 inline-flex max-w-xs items-start gap-1 rounded-full border border-[#f5c2c2] bg-[#fdecec] px-2.5 py-0.5 text-xs text-loss"><XCircle className="mt-0.5 size-3 shrink-0" aria-hidden />{rejected.comment}{rejected.suggestedVendorName ? ` · Suggested vendor: ${rejected.suggestedVendorName}` : ""}</p>
                      )}
                      {h?.decision === "VENDOR_CHANGED" && <p className="mt-1 max-w-[200px] text-xs text-muted-foreground">Head changed vendor: <span className="font-medium text-royal">{h.fromVendorName}</span> → <span className="font-medium text-royal">{h.toVendorName}</span></p>}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{i.shops}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{inr(i.amount)}</td>
                    <td className="px-4 py-2.5"><DecisionCell d={h} waiting={i.status === "PENDING_HEAD"} /></td>
                    <td className="px-4 py-2.5"><DecisionCell d={cmd(i)} waiting={i.status === "PENDING_CMD"} notNeeded={!i.needsCmd} /></td>
                    <td className="px-4 py-2.5">{latest && i.onPhone ? <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f9ef] px-2.5 py-0.5 text-xs font-semibold text-finance"><Phone className="size-3" aria-hidden />{i.onPhone} / {i.shops}</span> : i.status === "APPROVED" && latest ? <span className="text-xs text-muted-foreground">Not yet</span> : <span className="text-xs text-muted-foreground">–</span>}</td>
                    <td className="px-4 py-2.5">{i.change === "SAME" ? <Badge dot tone="neutral">Same{i.carriedFrom ? ` (V${i.carriedFrom})` : ""}</Badge> : <Badge dot tone={i.change === "NEW" ? "info" : "warning"}>{CHANGE_LABEL[i.change]}</Badge>}</td>
                    {actions && <td className="px-4 py-2.5">{latest && v.status === "OPEN" ? actions(i, v) : null}</td>}
                  </tr>
                );
              })}
              {!items.length && <tr><td colSpan={(actions ? 9 : 8) + (ticks ? 1 : 0)} className="px-4 py-6 text-center text-sm text-muted-foreground">No allocation matches these filters.</td></tr>}
              {v.removed.length > 0 && !onlyChanges && !kind && !st && v.removed.map((r) => (
                <tr key={`rm-${r.key}`} className="bg-[#F8FAFC] text-muted-foreground"><td className="px-4 py-2.5 line-through" colSpan={(actions ? 8 : 7) + (ticks ? 1 : 0)}>{r.label}</td><td className="px-4 py-2.5"><Badge tone="neutral" className="font-semibold">Removed</Badge></td></tr>
              ))}
            </tbody>
          </table>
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
                  <tr><th className="px-4 py-2.5">Person</th><th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5">Dates</th><th className="px-4 py-2.5">Days / nights</th><th className="px-4 py-2.5 text-right">Km</th><th className="px-4 py-2.5 text-right">Total</th><th className="px-4 py-2.5">Head</th><th className="px-4 py-2.5">CMD</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {inhouse.map((i) => (
                    <tr key={i.key} onClick={() => setCard(i)} className={cn("cursor-pointer align-top transition-colors hover:bg-[#F8FAFC]", i.status === "REJECTED" && "bg-[#fdf0f0]")}>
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
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {inhouse.map((i) => <ExpenseCard key={i.key} item={i} staff={staff} />)}
            </div>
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
