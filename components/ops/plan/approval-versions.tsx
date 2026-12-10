"use client";

import { useState, type ReactNode } from "react";
import { Building2, CheckCircle2, Clock, GitCompare, History, Home, Smartphone, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import type { PlanShop } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { CHANGE_LABEL, STATUS_LOOK, type ApprovalView, type PlanDecision, type PlanItem, type PlanVersionView, type StaffLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import { StaffStats } from "./staff-workload";

const who = (i: PlanItem) => (i.kind === "IN_HOUSE" ? i.employeeName ?? "In-house" : i.vendorName ?? "Vendor");
const head = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.stage === "HEAD");
const cmd = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.stage === "CMD");
const WORD: Record<PlanDecision["decision"], string> = { APPROVED: "Approved", REJECTED: "Rejected", VENDOR_CHANGED: "Vendor changed" };

function DecisionCell({ d, waiting, notNeeded }: { d?: PlanDecision; waiting: boolean; notNeeded?: boolean }) {
  if (d) return (
    <span className="flex flex-col">
      <span className={cn("text-xs font-bold", d.decision === "REJECTED" ? "text-loss" : "text-finance")}>{WORD[d.decision]}</span>
      <span className="text-[11px] text-muted-foreground">{d.byName ?? "-"} · {formatDateTime(d.at)}</span>
    </span>
  );
  if (notNeeded) return <span className="text-xs text-muted-foreground">Not needed</span>;
  return waiting ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-approval"><Clock className="size-3.5" aria-hidden />Waiting</span> : <span className="text-xs text-muted-foreground">–</span>;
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

/** One line's card. In-house: shops, dates, days / nights, km and the expense split. Vendor: shops and amount. With status and decisions. */
export function ExpenseCard({ item, actions, staff }: { item: PlanItem; actions?: ReactNode; staff?: StaffLoad[] | undefined }) {
  const vendor = item.kind === "VENDOR";
  const load = !vendor && item.employee ? staff?.find((s) => s.id === item.employee) : undefined;
  const look = STATUS_LOOK[item.status];
  const rows: [string, number][] = [["Travel", item.travel], ["Food", item.food], ["Stay", item.stay], ["Local / other", item.local + item.other]];
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-soft">
      <header className="flex items-start gap-2">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", vendor ? "bg-[#f1e6ff] text-vendor" : "bg-[#e7f9ef] text-finance")}>{vendor ? <Building2 className="size-4" aria-hidden /> : <Home className="size-4" aria-hidden />}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy">{who(item)}</p>
          <p className="text-xs text-muted-foreground">{vendor ? "Vendor · " : ""}{item.legName ?? item.legKey} · {item.shops} shop{item.shops === 1 ? "" : "s"}</p>
        </div>
        <Badge tone={look.tone}>{look.label}</Badge>
      </header>
      {!vendor && <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-muted-foreground">Dates</dt><dd className="font-medium">{item.tripStart ? `${formatDateTime(item.tripStart)}${item.tripEnd ? ` → ${formatDateTime(item.tripEnd)}` : ""}` : "-"}</dd></div>
        <div><dt className="text-muted-foreground">Days / nights</dt><dd className="font-medium">{item.days} / {item.nights}</dd></div>
        <div><dt className="text-muted-foreground">Distance</dt><dd className="font-medium">{item.routeKm} km</dd></div>
      </dl>}
      <dl className="divide-y divide-border rounded-lg border border-border text-sm">
        {!vendor && rows.map(([k, v]) => <div key={k} className="flex justify-between px-3 py-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{inr(v)}</dd></div>)}
        <div className="flex justify-between bg-[#F8FAFC] px-3 py-2 font-bold text-navy"><dt>Total</dt><dd className="tabular-nums">{inr(item.amount)}</dd></div>
      </dl>
      {load && <div className="rounded-lg bg-[#F8FAFC] px-3 py-2"><p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Work in hand</p><StaffStats s={load} /></div>}
      <p className={cn("text-xs font-semibold", item.needsCmd ? "text-approval" : "text-finance")}>{item.needsCmd ? "CMD approves after the Operation Head" : "Operation Head only"}</p>
      <DecisionTimeline item={item} />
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

function Chips<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string, number][] }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-xs font-semibold text-muted-foreground">{label}</span>
      {options.map(([k, text, n]) => (
        <button key={k || "all"} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", value === k ? "border-royal bg-royal text-white" : "border-border text-muted-foreground hover:text-navy")}>
          {text} <span className="tabular-nums opacity-80">{n}</span>
        </button>
      ))}
    </div>
  );
}

export function ApprovalVersions({ view, actions, title = "Approval & versions", staff, select, shops }: { view: ApprovalView; actions?: (item: PlanItem, v: PlanVersionView) => ReactNode; title?: string; staff?: StaffLoad[] | undefined; select?: LineSelect | undefined; shops?: Map<string, PlanShop> | undefined }) {
  const [sel, setSel] = useState<number | null>(null);
  const [onlyChanges, setOnlyChanges] = useState(false);
  // Filters (2026-12-10): in-house / vendor, status. A name opens that line's shops.
  const [kind, setKind] = useState<KindF>("");
  const [st, setSt] = useState<StatusF>("");
  const [open, setOpen] = useState<PlanItem | null>(null);
  if (!view.versions.length) return null;
  const v = view.versions.find((x) => x.versionNo === sel) ?? view.versions[0]!;
  const latest = v === view.versions[0];
  const items = (onlyChanges ? v.items.filter((i) => i.change !== "SAME") : v.items).filter((i) => (!kind || i.kind === kind) && statusOk(i, st));
  const inhouse = kind === "VENDOR" ? [] : v.items.filter((i) => i.kind === "IN_HOUSE" && statusOk(i, st));
  const count = (f: (i: PlanItem) => boolean) => v.items.filter(f).length;
  const ticks = !!select && latest && v.status === "OPEN";

  return (
    <section className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-soft">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <History className="size-4 text-royal" aria-hidden />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-navy">{title}</h3>
            <p className="text-xs text-muted-foreground">{view.policy.mode === "HEAD_CMD" ? "Every line: Operation Head, then CMD" : "Operation Head approves every line"}</p>
          </div>
          <div role="tablist" aria-label="Versions" className="flex flex-wrap gap-1.5">
            {view.versions.map((x) => {
              const on = x === v;
              const tone = x.totals.pending ? "bg-[#fff7ed] text-approval" : x.totals.rejected ? "bg-[#fdecec] text-loss" : "bg-[#e7f9ef] text-finance";
              return (
                <button key={x.versionNo} role="tab" aria-selected={on} onClick={() => setSel(x.versionNo)} className={cn("rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors", on ? "border-royal ring-2 ring-royal/20" : "border-transparent", tone)}>
                  V{x.versionNo}{x.status === "OPEN" ? " · current" : ""}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 border-b border-border px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <div><p className="text-xs text-muted-foreground">Total</p><p className="text-lg font-bold text-navy">{inr(v.totals.amount)}</p></div>
          <div><p className="text-xs text-muted-foreground">In-house / vendor</p><p className="font-semibold">{inr(v.totals.inHouse)} / {inr(v.totals.vendor)}</p></div>
          <div><p className="text-xs text-muted-foreground">Shops</p><p className="font-semibold">{v.totals.shops}</p></div>
          <div><p className="text-xs text-muted-foreground">Status</p><p className="flex flex-wrap gap-1"><Badge tone="success">{v.totals.approved} approved</Badge>{v.totals.pending > 0 && <Badge tone="warning">{v.totals.pending} waiting</Badge>}{v.totals.rejected > 0 && <Badge tone="danger">{v.totals.rejected} rejected</Badge>}</p></div>
          <div><p className="text-xs text-muted-foreground">Sent</p><p className="text-xs font-medium">{v.submittedBy ?? "-"} · {formatDateTime(v.submittedAt)}</p><p className="text-[11px] text-muted-foreground">{v.reason}</p></div>
        </div>
        {v.justification && <p className="border-b border-border bg-[#F8FAFC] px-4 py-2 text-xs text-muted-foreground">Note from Operations: {v.justification}</p>}

        {v.versionNo > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
            <GitCompare className="size-4 text-royal" aria-hidden />
            <span className="font-semibold text-navy">Compared with V{v.versionNo - 1}:</span>
            <span>{v.items.filter((i) => i.change === "SAME").length} same · {v.items.filter((i) => i.change === "CHANGED").length} changed · {v.items.filter((i) => i.change === "NEW").length} new · {v.removed.length} removed</span>
            <label className="ml-auto inline-flex items-center gap-1.5"><input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} /> Show changes only</label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-4 py-2">
          <Chips label="Type" value={kind} onChange={setKind} options={[["", "All", v.items.length], ["IN_HOUSE", "In-house", count((i) => i.kind === "IN_HOUSE")], ["VENDOR", "Vendor", count((i) => i.kind === "VENDOR")]]} />
          <Chips label="Status" value={st} onChange={setSt} options={[["", "All", v.items.length], ["WAITING", "Waiting", count((i) => statusOk(i, "WAITING"))], ["APPROVED", "Approved", count((i) => i.status === "APPROVED")], ["REJECTED", "Rejected", count((i) => i.status === "REJECTED")]]} />
          <button type="button" disabled={!kind && !st && !onlyChanges} onClick={() => { setKind(""); setSt(""); setOnlyChanges(false); }} className="rounded-full border border-border px-2.5 py-0.5 text-xs font-semibold text-royal hover:bg-[#eef4ff] disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent">
            Reset filters{[kind, st, onlyChanges].filter(Boolean).length ? ` (${[kind, st, onlyChanges].filter(Boolean).length})` : ""}
          </button>
          {shops && <span className="ml-auto text-xs text-muted-foreground">Click a name to see its shops</span>}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-[#eef4ff] text-left text-xs uppercase tracking-wide text-navy">
              <tr>{ticks && <th className="w-10 px-3 py-2.5"><span className="sr-only">Select</span></th>}<th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5">Done by</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Operation Head</th><th className="px-4 py-2.5">CMD</th><th className="px-4 py-2.5">Phone</th><th className="px-4 py-2.5">Change</th>{actions && <th className="px-4 py-2.5">Action</th>}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((i) => {
                const h = head(i);
                const rejected = i.decisions.filter((d) => d.decision === "REJECTED").at(-1);
                return (
                  <tr key={i.key} className={cn("align-top", i.status === "REJECTED" && "bg-[#fff8f8]", ticks && select!.picked.has(i.key) && "bg-[#eef4ff]")}>
                    {ticks && <td className="px-3 py-2.5">{select!.can(i) && <input type="checkbox" className="size-4 accent-[#2563EB]" aria-label={`Select ${i.legName ?? i.legKey}: ${who(i)}`} checked={select!.picked.has(i.key)} onChange={() => select!.toggle(i.key)} />}</td>}
                    <td className="px-4 py-2.5 font-semibold text-navy">{i.legName ?? i.legKey}</td>
                    <td className="px-4 py-2.5">
                      {shops ? (
                        <button type="button" onClick={() => setOpen(i)} className="inline-flex items-center gap-1.5 font-medium text-royal hover:underline">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</button>
                      ) : <span className="inline-flex items-center gap-1.5 font-medium">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</span>}
                      {rejected && (
                        <p className="mt-1 max-w-xs rounded-md bg-[#fdecec] px-2 py-1 text-xs text-loss"><XCircle className="mr-1 inline size-3" aria-hidden />{rejected.comment}{rejected.suggestedVendorName ? ` · Suggested vendor: ${rejected.suggestedVendorName}` : ""}</p>
                      )}
                      {h?.decision === "VENDOR_CHANGED" && <p className="mt-1 text-xs text-royal">Head changed vendor: {h.fromVendorName} → {h.toVendorName}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{i.shops}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{inr(i.amount)}</td>
                    <td className="px-4 py-2.5"><DecisionCell d={h} waiting={i.status === "PENDING_HEAD"} /></td>
                    <td className="px-4 py-2.5"><DecisionCell d={cmd(i)} waiting={i.status === "PENDING_CMD"} notNeeded={!i.needsCmd} /></td>
                    <td className="px-4 py-2.5">{latest && i.onPhone ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-recce"><Smartphone className="size-3.5" aria-hidden />{i.onPhone} / {i.shops}</span> : i.status === "APPROVED" && latest ? <span className="text-xs text-muted-foreground">Not yet</span> : <span className="text-xs text-muted-foreground">–</span>}</td>
                    <td className="px-4 py-2.5">{i.change === "SAME" ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CheckCircle2 className="size-3.5" aria-hidden />Same{i.carriedFrom ? ` (V${i.carriedFrom})` : ""}</span> : <Badge tone={i.change === "NEW" ? "info" : "warning"}>{CHANGE_LABEL[i.change]}</Badge>}</td>
                    {actions && <td className="px-4 py-2.5">{latest && v.status === "OPEN" ? actions(i, v) : null}</td>}
                  </tr>
                );
              })}
              {!items.length && <tr><td colSpan={(actions ? 9 : 8) + (ticks ? 1 : 0)} className="px-4 py-6 text-center text-sm text-muted-foreground">No allocation matches these filters.</td></tr>}
              {v.removed.length > 0 && !onlyChanges && !kind && !st && v.removed.map((r) => (
                <tr key={`rm-${r.key}`} className="bg-muted/30 text-muted-foreground"><td className="px-4 py-2 line-through" colSpan={(actions ? 8 : 7) + (ticks ? 1 : 0)}>{r.label}</td><td className="px-4 py-2"><Badge tone="neutral">Removed</Badge></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {inhouse.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-bold text-navy">In-house people · V{v.versionNo}</h4>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {inhouse.map((i) => <ExpenseCard key={i.key} item={i} staff={staff} />)}
          </div>
        </div>
      )}

      {open && (
        <Modal open onOpenChange={(o) => !o && setOpen(null)} title={`${who(open)} · ${open.legName ?? open.legKey}`} description={`${open.kind === "IN_HOUSE" ? "In-house" : "Vendor"} · ${open.shops} shop${open.shops === 1 ? "" : "s"} · ${inr(open.amount)} · V${v.versionNo}`} className="max-w-2xl">
          {!shops?.size ? <p className="py-4 text-sm text-muted-foreground">Loading shops…</p> : (
            <div className="max-h-[60dvh] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="sticky top-0 bg-[#eef4ff] text-left text-xs text-navy"><tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Shop</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">District</th></tr></thead>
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
