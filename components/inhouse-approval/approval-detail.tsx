"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarDays, CheckCircle2, Pencil, Repeat, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useCost, usePlanShops, type PlanShop } from "@/lib/api/costing";
import { useApproval, useInhouseWorkload, type PlanItem, type PlanVersionView } from "@/lib/api/planApproval";
import { useProject } from "@/lib/api/projects";
import { formatDate } from "@/lib/format";
import { ApprovalVersions } from "@/components/ops/plan/approval-versions";
import { inr } from "@/components/ops/plan/leg-card";
import { StaffWorkloadButton } from "@/components/ops/plan/staff-workload";
import { VendorWorkloadButton } from "@/components/ops/plan/vendor-workload";
import { InhouseMailHistory } from "@/components/inhouse-allowance/mail-history";
import { cn } from "@/lib/utils";
import { PeopleRouteMap } from "@/components/ops/plan/people-route-map";
import { BulkApproveBar } from "./bulk-approve";
import { DecisionModal, type DecisionMode } from "./decision-modal";

/** Operation Head / CMD: one project's plan, people and vendors, expenses, route maps, versions; decide each line. */
export function ApprovalDetail({ stage, backHref }: { stage: "HEAD" | "CMD"; backHref: string }) {
  const { projectId } = useParams<{ projectId: string }>();
  const project = useProject(projectId);
  const approval = useApproval(projectId);
  const cost = useCost(projectId);
  const shopsQ = usePlanShops(projectId);
  // In-house staff work in hand, shown on every in-house card so the Head / CMD see how busy each person is.
  const staff = useInhouseWorkload(projectId, !!approval.data?.versions[0]?.items.some((i) => i.kind === "IN_HOUSE")).data;
  const [act, setAct] = useState<{ item: PlanItem; v: PlanVersionView; mode: DecisionMode } | null>(null);
  // Ticked lines for "Approve selected" (bulk). Only lines still waiting for this approver count.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // One version for the whole page (sticky bar): allocations, in-house people and the route map follow it.
  const [verNo, setVerNo] = useState<number | null>(null);
  // 2026-12-26 (CMD): Allocation | Mail History, kept in ?view=.
  const [mainView, setMainView] = useState<"allocation" | "mails">(() => (stage === "CMD" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "mails" ? "mails" : "allocation"));
  const pickView = (v: "allocation" | "mails") => {
    setMainView(v);
    const u = new URL(window.location.href);
    if (v === "mails") u.searchParams.set("view", "mails"); else u.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", u.toString());
  };

  if (approval.isPending || project.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (approval.isError) return <ErrorState error={approval.error} onRetry={() => approval.refetch()} title="Could not load the plan" />;
  const p = project.data;
  const view = approval.data;
  const latest = view.versions[0];
  const shown = view.versions.find((x) => x.versionNo === verNo) ?? latest;
  const editing = view.plan?.status === "DRAFT";
  const shops = new Map((shopsQ.data ?? []).map((s) => [s.id, s]));
  const waiting = stage === "HEAD" ? "PENDING_HEAD" : "PENDING_CMD";
  const openLines = latest && latest.status === "OPEN" && !editing ? latest.items.filter((i) => i.status === waiting) : [];
  const toggle = (key: string) => { const n = new Set(picked); if (n.has(key)) n.delete(key); else n.add(key); setPicked(n); };
  const bulkBar = latest && <BulkApproveBar projectId={projectId} stage={stage} version={latest} open={openLines} picked={picked} setPicked={setPicked} />;

  const actions = (i: PlanItem, v: PlanVersionView) => {
    if (i.status !== waiting) return null;
    if (editing) return <span className="text-xs text-muted-foreground">Operations is changing the plan</span>;
    return (
      <span className="flex flex-wrap gap-1.5">
        <Button size="sm" className="h-7 bg-finance px-2 text-xs hover:bg-finance/90" onClick={() => setAct({ item: i, v, mode: "APPROVE" })}><CheckCircle2 className="size-3.5" aria-hidden /> Approve</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-loss" onClick={() => setAct({ item: i, v, mode: "REJECT" })}><XCircle className="size-3.5" aria-hidden /> Reject</Button>
        {/* 2026-12-16: the Head gives the shops to another in-house person / vendor at once. */}
        {stage === "HEAD" && <Button size="sm" variant="outline" className="h-7 border-royal/40 px-2 text-xs text-royal" onClick={() => setAct({ item: i, v, mode: "ASSIGN" })}><Repeat className="size-3.5" aria-hidden /> Assign</Button>}
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline"><ArrowLeft className="size-4" aria-hidden /> Back to the list</Link>

      <header className="rounded-2xl border border-royal/20 bg-gradient-to-r from-[#EEF4FF] to-[#F8FAFF] p-5 text-navy shadow-soft">
        {/* 2026-12-26: the workload buttons sit in the header, top right, beside the title. */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-royal">{stage === "HEAD" ? "Operation Head approval" : "CMD approval"}</p>
            <h1 className="mt-1 text-xl font-bold">{p ? `${p.client?.name ?? "-"} · ${p.code}` : projectId}</h1>
          </div>
          {latest && shown && <div className="flex shrink-0 flex-wrap items-center gap-2"><StaffWorkloadButton projectId={projectId} highlight={latest.items.flatMap((i) => (i.employee ? [i.employee] : []))} /><VendorWorkloadButton projectId={projectId} /></div>}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {p?.campaign && <span>{p.campaign}</span>}
          {p?.targetDate && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4 text-royal" aria-hidden />Due {formatDate(p.targetDate)}</span>}
          {p && <span>{p.siteCount} shops</span>}
          {latest && <span>Plan total <strong className="text-royal">{inr(latest.totals.amount)}</strong> (in-house {inr(latest.totals.inHouse)} · vendor {inr(latest.totals.vendor)})</span>}
          <span>Approval: {view.policy.mode === "HEAD_CMD" ? "Operation Head + CMD" : "Operation Head only"}</span>
        </div>
      </header>

      {stage === "CMD" && (
        <div role="tablist" aria-label="Section" className="flex gap-1 border-b border-border">
          {([["allocation", "Allocation"], ["mails", "Mail History"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={mainView === k} onClick={() => pickView(k)}
              className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-semibold", mainView === k ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-navy")}>{label}</button>
          ))}
        </div>
      )}
      {mainView === "mails" ? (
        <InhouseMailHistory source="CMD_APPROVAL" projectId={projectId} full
          people={[...new Map(view.versions.flatMap((v) => v.items).filter((i) => i.kind === "IN_HOUSE" && i.employee).map((i) => [String(i.employee), { id: String(i.employee), name: i.employeeName ?? "In-house staff" }])).values()]} />
      ) : (<>
      {!editing && (view.plan?.newSlots?.length ?? 0) > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-planning/40 bg-planning/10 p-3 text-sm text-navy">
          <Pencil className="size-4 text-planning" aria-hidden />
          Operations is adding {view.plan!.newSlots!.map((s) => `Slot ${s.slot} (${s.shops} shops)`).join(", ")}. They will come as a new version; you can decide the current lines now.
        </p>
      )}
      {editing && <p role="status" className="flex items-center gap-2 rounded-xl border border-border bg-[#F8FAFC] p-3 text-sm text-muted-foreground"><Pencil className="size-4" aria-hidden /> Operations is changing this plan. Decisions open again when the new version is sent.</p>}
      {!latest || !shown ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">This project has no plan sent for approval yet.</p> : (
        <>
          {/* Head and CMD see the same versions table: tick lines for "Approve selected", or decide one line at a time. */}
          <ApprovalVersions view={view} staff={staff} shops={shops} select={{ can: (i) => openLines.some((x) => x.key === i.key), picked, toggle }} actions={actions} title={`Allocations · V${shown.versionNo}`} part="table" version={shown.versionNo} onVersion={setVerNo} toolbar={openLines.length > 0 ? bulkBar : null} />
          {/* In-house people: same search, status, area, sort, grid / list and pages as the Operations "In-house people" tab. */}
          {shown.items.some((i) => i.kind === "IN_HOUSE") && <ApprovalVersions view={view} staff={staff} shops={shops} part="people" version={shown.versionNo} />}

          <PeopleRouteMap projectId={projectId} items={shown.items} shops={shops} origin={cost.data?.project.origin ?? null} mapLinks={false} />
        </>
      )}
      </>)}

      {act && <DecisionModal projectId={projectId} stage={stage} item={act.item} version={act.v} mode={act.mode} onClose={() => setAct(null)} />}
    </div>
  );
}
