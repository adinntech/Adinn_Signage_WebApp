"use client";

import { useState, type ReactNode } from "react";
import { Building2, CheckCircle2, Clock, GitCompare, History, Home, Smartphone, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import { CHANGE_LABEL, STATUS_LOOK, type ApprovalView, type PlanDecision, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";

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

/** In-house person's card: shops, dates, days / nights, km and the expense split, with the status and decisions. */
export function ExpenseCard({ item, limit, actions }: { item: PlanItem; limit?: number; actions?: ReactNode }) {
  const look = STATUS_LOOK[item.status];
  const rows: [string, number][] = [["Travel", item.travel], ["Food", item.food], ["Stay", item.stay], ["Local / other", item.local + item.other]];
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-soft">
      <header className="flex items-start gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#e7f9ef] text-finance"><Home className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-navy">{who(item)}</p>
          <p className="text-xs text-muted-foreground">{item.legName ?? item.legKey} · {item.shops} shop{item.shops === 1 ? "" : "s"}</p>
        </div>
        <Badge tone={look.tone}>{look.label}</Badge>
      </header>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-muted-foreground">Dates</dt><dd className="font-medium">{item.tripStart ? `${formatDateTime(item.tripStart)}${item.tripEnd ? ` → ${formatDateTime(item.tripEnd)}` : ""}` : "-"}</dd></div>
        <div><dt className="text-muted-foreground">Days / nights</dt><dd className="font-medium">{item.days} / {item.nights}</dd></div>
        <div><dt className="text-muted-foreground">Distance</dt><dd className="font-medium">{item.routeKm} km</dd></div>
      </dl>
      <dl className="divide-y divide-border rounded-lg border border-border text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between px-3 py-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{inr(v)}</dd></div>)}
        <div className="flex justify-between bg-[#F8FAFC] px-3 py-2 font-bold text-navy"><dt>Total</dt><dd className="tabular-nums">{inr(item.amount)}</dd></div>
      </dl>
      {limit != null && <p className={cn("text-xs font-semibold", item.needsCmd ? "text-approval" : "text-finance")}>{item.needsCmd ? `Above the ${inr(limit)} limit: CMD approves after the Operation Head` : `Within the ${inr(limit)} limit: Operation Head only`}</p>}
      <DecisionTimeline item={item} />
      {actions}
    </article>
  );
}

/**
 * Every "Send for Approval" as a version (V1, V2…): who does which area, the amount, the Head / CMD decision, what reached the
 * phone and what changed from the version before. `actions` adds the approver buttons (Operation Head / CMD screens).
 */
export function ApprovalVersions({ view, actions, title = "Approval & versions" }: { view: ApprovalView; actions?: (item: PlanItem, v: PlanVersionView) => ReactNode; title?: string }) {
  const [sel, setSel] = useState<number | null>(null);
  const [onlyChanges, setOnlyChanges] = useState(false);
  if (!view.versions.length) return null;
  const v = view.versions.find((x) => x.versionNo === sel) ?? view.versions[0]!;
  const latest = v === view.versions[0];
  const items = onlyChanges ? v.items.filter((i) => i.change !== "SAME") : v.items;
  const inhouse = v.items.filter((i) => i.kind === "IN_HOUSE");

  return (
    <section className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-soft">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <History className="size-4 text-royal" aria-hidden />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-navy">{title}</h3>
            <p className="text-xs text-muted-foreground">Limit {inr(view.policy.limit)} per in-house person · {view.policy.mode === "HEAD_CMD" ? "above it CMD approves after the Operation Head" : "Operation Head approves every amount"}</p>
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

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-[#eef4ff] text-left text-xs uppercase tracking-wide text-navy">
              <tr><th className="px-4 py-2.5">Area</th><th className="px-4 py-2.5">Done by</th><th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Operation Head</th><th className="px-4 py-2.5">CMD</th><th className="px-4 py-2.5">Phone</th><th className="px-4 py-2.5">Change</th>{actions && <th className="px-4 py-2.5">Action</th>}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((i) => {
                const h = head(i);
                const rejected = i.decisions.filter((d) => d.decision === "REJECTED").at(-1);
                return (
                  <tr key={i.key} className={cn("align-top", i.status === "REJECTED" && "bg-[#fff8f8]")}>
                    <td className="px-4 py-2.5 font-semibold text-navy">{i.legName ?? i.legKey}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 font-medium">{i.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}{who(i)}</span>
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
              {v.removed.length > 0 && !onlyChanges && v.removed.map((r) => (
                <tr key={`rm-${r.key}`} className="bg-muted/30 text-muted-foreground"><td className="px-4 py-2 line-through" colSpan={actions ? 8 : 7}>{r.label}</td><td className="px-4 py-2"><Badge tone="neutral">Removed</Badge></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {inhouse.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-bold text-navy">In-house people · V{v.versionNo}</h4>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {inhouse.map((i) => <ExpenseCard key={i.key} item={i} limit={v.policy?.limit ?? view.policy.limit} />)}
          </div>
        </div>
      )}
    </section>
  );
}
