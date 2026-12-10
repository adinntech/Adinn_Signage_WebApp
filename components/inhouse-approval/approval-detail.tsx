"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Building2, CalendarDays, CheckCircle2, ExternalLink, Home, Map as MapIcon, Pencil, Repeat, Store, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { fetchLegLinks, useCost, usePlanShops, type PlanShop } from "@/lib/api/costing";
import { useApproval, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { useProject } from "@/lib/api/projects";
import { formatDate, formatDateTime } from "@/lib/format";
import { ApprovalVersions, ExpenseCard } from "@/components/ops/plan/approval-versions";
import { inr } from "@/components/ops/plan/leg-card";
import { VendorWorkloadButton } from "@/components/ops/plan/vendor-workload";
import { DecisionModal, type DecisionMode } from "./decision-modal";

/** Google Maps day routes of one plan area (the same links Operations uses). */
function RouteLinks({ projectId, legKey, name }: { projectId: string; legKey: string; name: string }) {
  const toast = useToast();
  const [days, setDays] = useState<{ day: number; stops: number; googleUrl: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { setDays((await fetchLegLinks(projectId, legKey)).days); } catch (e) { toast(errorMessage(e), "error"); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
      <MapIcon className="size-4 text-royal" aria-hidden />
      <span className="font-semibold text-navy">{name}</span>
      {!days ? <Button size="sm" variant="outline" className="ml-auto" loading={busy} onClick={load}>Show route</Button>
        : !days.length ? <span className="ml-auto text-xs text-muted-foreground">No shops to route</span>
        : <span className="ml-auto flex flex-wrap gap-1.5">{days.map((d) => <a key={d.day} href={d.googleUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md bg-[#eef4ff] px-2 py-1 text-xs font-semibold text-royal hover:underline">Day {d.day} ({d.stops}) <ExternalLink className="size-3" aria-hidden /></a>)}</span>}
    </div>
  );
}

function ShopsOf({ item, shops }: { item: PlanItem; shops: Map<string, PlanShop> }) {
  const [open, setOpen] = useState(false);
  const list = item.siteIds.map((id) => shops.get(id)).filter(Boolean) as PlanShop[];
  return (
    <div className="rounded-lg border border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
        {item.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}
        <span className="font-semibold text-navy">{item.kind === "IN_HOUSE" ? item.employeeName : item.vendorName}</span>
        <span className="text-xs text-muted-foreground">{item.legName} · {item.shops} shops</span>
        <span className="ml-auto text-xs text-royal">{open ? "Hide" : "Show"} shops</span>
      </button>
      {open && (
        <ul className="max-h-56 divide-y divide-border overflow-auto border-t border-border text-xs">
          {list.map((s) => <li key={s.id} className="flex gap-2 px-3 py-1.5"><Store className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /><span className="font-medium">{s.name}</span><span className="text-muted-foreground">{s.location || s.district}</span></li>)}
          {!list.length && <li className="px-3 py-2 text-muted-foreground">Shop names are not available.</li>}
        </ul>
      )}
    </div>
  );
}

/** Operation Head / CMD: one project's plan, people and vendors, expenses, route maps, versions; decide each line. */
export function ApprovalDetail({ stage, backHref }: { stage: "HEAD" | "CMD"; backHref: string }) {
  const { projectId } = useParams<{ projectId: string }>();
  const project = useProject(projectId);
  const approval = useApproval(projectId);
  const cost = useCost(projectId);
  const shopsQ = usePlanShops(projectId);
  const [act, setAct] = useState<{ item: PlanItem; v: PlanVersionView; mode: DecisionMode } | null>(null);

  if (approval.isPending || project.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (approval.isError) return <ErrorState error={approval.error} onRetry={() => approval.refetch()} title="Could not load the plan" />;
  const p = project.data;
  const view = approval.data;
  const latest = view.versions[0];
  const editing = view.plan?.status === "DRAFT";
  const shops = new Map((shopsQ.data ?? []).map((s) => [s.id, s]));
  const waiting = stage === "HEAD" ? "PENDING_HEAD" : "PENDING_CMD";

  const actions = (i: PlanItem, v: PlanVersionView) => {
    if (i.status !== waiting) return null;
    if (editing) return <span className="text-xs text-muted-foreground">Operations is changing the plan</span>;
    return (
      <span className="flex flex-wrap gap-1.5">
        <Button size="sm" className="h-7 bg-finance px-2 text-xs hover:bg-finance/90" onClick={() => setAct({ item: i, v, mode: "APPROVE" })}><CheckCircle2 className="size-3.5" aria-hidden /> Approve</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-loss" onClick={() => setAct({ item: i, v, mode: "REJECT" })}><XCircle className="size-3.5" aria-hidden /> Reject</Button>
        {stage === "HEAD" && i.kind === "VENDOR" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setAct({ item: i, v, mode: "CHANGE_VENDOR" })}><Repeat className="size-3.5" aria-hidden /> Change vendor</Button>}
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline"><ArrowLeft className="size-4" aria-hidden /> Back to the list</Link>

      <header className="rounded-2xl bg-gradient-to-r from-[#102449] to-[#2563EB] p-5 text-white shadow-soft">
        <p className="text-xs uppercase tracking-wide text-white/70">{stage === "HEAD" ? "Operation Head approval" : "CMD approval"}</p>
        <h1 className="mt-1 text-xl font-bold">{p ? `${p.client?.name ?? "-"} · ${p.code}` : projectId}</h1>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/85">
          {p?.campaign && <span>{p.campaign}</span>}
          {p?.targetDate && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden />Due {formatDate(p.targetDate)}</span>}
          {p && <span>{p.siteCount} shops</span>}
          {latest && <span>Plan total <strong>{inr(latest.totals.amount)}</strong> (in-house {inr(latest.totals.inHouse)} · vendor {inr(latest.totals.vendor)})</span>}
          <span>Limit {inr(view.policy.limit)} per in-house person · {view.policy.mode === "HEAD_CMD" ? "Head + CMD" : "Head only"}</span>
        </div>
      </header>

      {editing && <p role="status" className="flex items-center gap-2 rounded-xl border border-border bg-[#F8FAFC] p-3 text-sm text-muted-foreground"><Pencil className="size-4" aria-hidden /> Operations is changing this plan. Decisions open again when the new version is sent.</p>}
      {!latest ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">This project has no plan sent for approval yet.</p> : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2"><VendorWorkloadButton projectId={projectId} /></div>
          {stage === "CMD" && (() => {
            // CMD sees the in-house amounts above the limit that the Operation Head already approved, with that approval.
            const mine = latest.items.filter((i) => i.status === "PENDING_CMD");
            return (
              <section>
                <h3 className="mb-2 text-sm font-bold text-navy">Waiting for CMD ({mine.length})</h3>
                {!mine.length ? <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing in this project is waiting for CMD.</p> : (
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {mine.map((i) => {
                      const h = [...i.decisions].reverse().find((d) => d.stage === "HEAD");
                      return (
                        <ExpenseCard key={i.key} item={i} limit={latest.policy?.limit ?? view.policy.limit} actions={
                          <div className="space-y-2 border-t border-border pt-3">
                            {h && <p className="rounded-lg bg-[#e7f9ef] px-3 py-2 text-xs text-finance">Operation Head approved: <strong>{h.byName ?? "-"}</strong> · {formatDateTime(h.at)}{h.comment ? <><br />“{h.comment}”</> : null}</p>}
                            {actions(i, latest)}
                          </div>
                        } />
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}
          <ApprovalVersions view={view} actions={stage === "HEAD" ? actions : undefined} title={`${stage === "CMD" ? "Whole plan" : "Allocations"} · V${latest.versionNo}`} />

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-soft">
              <h3 className="text-sm font-bold text-navy">Shops by person / vendor</h3>
              {latest.items.map((i) => <ShopsOf key={i.key} item={i} shops={shops} />)}
            </section>
            <section className="space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-soft">
              <h3 className="text-sm font-bold text-navy">Route map</h3>
              {(cost.data?.plan.legs ?? []).map((l) => <RouteLinks key={l.key} projectId={projectId} legKey={l.key} name={`${l.name} · ${l.channel === "IN_HOUSE" ? "In-house" : l.vendorName ?? "Vendor"}`} />)}
              {cost.isPending && <RowsSkeleton rows={2} />}
            </section>
          </div>
        </>
      )}

      {act && <DecisionModal projectId={projectId} stage={stage} item={act.item} version={act.v} mode={act.mode} onClose={() => setAct(null)} />}
    </div>
  );
}
