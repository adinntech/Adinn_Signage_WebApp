"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Activity, ArrowLeft, Building2, CalendarDays, CheckCircle2, ClipboardCheck, Clock, Download, Eye, FileText, History, Home, IndianRupee, LayoutGrid, ListChecks, Loader2, MapPin, ReceiptIndianRupee, RotateCcw, Search, Store, Wallet, XCircle } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useCost, usePlanShops } from "@/lib/api/costing";
import { STATUS_LOOK, useApproval, useInhouseWorkload } from "@/lib/api/planApproval";
import { downloadRecceReport, useTrackingProject, useTrackingRecords, type TrackCounts, type TrackLine, type TrackProjectDetail } from "@/lib/api/approverTracking";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { SectionHead } from "@/components/ops/plan/section-head";
import { ApprovalVersions } from "@/components/ops/plan/approval-versions";
import { PeopleRouteMap } from "@/components/ops/plan/people-route-map";
import { approverBase } from "@/components/inhouse-approval/approver-dashboard";
import { addCounts, CountPills, DecisionCell, ProgressCell, td, th, Tile } from "./parts";
import { ActivityTab, MoneyTab, PeopleTab, ShopsTab } from "./project-records";
import { RateCardTab } from "./rate-card-tab";
import { RecceReturnsPanel } from "@/components/project-tracking/recce-returns";
import { PetrolClaimsPanel } from "@/components/project-tracking/petrol-claims";

type Tab = "overview" | "allocations" | "people" | "vendors" | "shops" | "money" | "recceBills" | "rates" | "route" | "versions" | "activity";
const TABS: { key: Tab; label: string; icon: typeof Home }[] = [
  { key: "overview", label: "Overview", icon: LayoutGrid },
  { key: "allocations", label: "Allocations", icon: ListChecks },
  { key: "people", label: "In-house people", icon: Home },
  { key: "vendors", label: "Vendors", icon: Building2 },
  { key: "shops", label: "Shops", icon: Store },
  { key: "money", label: "Money & bills", icon: Wallet },
  // 2026-12-23: Recce Bills section (Return Amount view only now; money map and petrol approval come next).
  { key: "recceBills", label: "Recce Bills", icon: IndianRupee },
  { key: "rates", label: "Rate card", icon: ReceiptIndianRupee },
  { key: "route", label: "Route & map", icon: MapPin },
  { key: "versions", label: "Version history", icon: History },
  { key: "activity", label: "Activity", icon: Activity },
];
const RECORD_TABS: Tab[] = ["people", "shops", "money", "activity"];
const CHANGE_LOOK = { NEW: { label: "New", tone: "info" }, CHANGED: { label: "Changed", tone: "warning" }, SAME: { label: "Same", tone: "neutral" } } as const;
const countsOf = (ls: TrackLine[]): TrackCounts => {
  const c: TrackCounts = { approved: 0, waiting: 0, rejected: 0, head: 0, cmd: 0 };
  for (const l of ls) { if (l.status === "APPROVED") c.approved++; else if (l.status === "REJECTED") c.rejected++; else { c.waiting++; if (l.status === "PENDING_CMD") c.cmd++; else c.head++; } }
  return c;
};
const sumProgress = (ls: TrackLine[]) => ls.reduce((a, l) => ({ shops: a.shops + l.progress.shops, done: a.done + l.progress.done, approved: a.approved + l.progress.approved, rework: a.rework + l.progress.rework, pending: a.pending + l.progress.pending }), { shops: 0, done: 0, approved: 0, rework: 0, pending: 0 });

/** One project's tracking for the Signage Head / CMD: every tab of the project in one place, read only. */
export function TrackingProject({ stage }: { stage: "HEAD" | "CMD" }) {
  const { projectId } = useParams<{ projectId: string }>();
  const q = useTrackingProject(projectId);
  const approval = useApproval(projectId);
  const shopsQ = usePlanShops(projectId);
  const [tab, setTab] = useState<Tab>("overview");
  const rec = useTrackingRecords(projectId, RECORD_TABS.includes(tab));
  const staffLoad = useInhouseWorkload(projectId, tab === "people" && !!q.data?.people).data;
  const cost = useCost(projectId);
  const [open, setOpen] = useState<TrackLine | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const toast = useToast();
  const base = approverBase(stage);

  if (q.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load this project" />;
  const p = q.data;
  const shops = new Map((shopsQ.data ?? []).map((s) => [s.id, s]));
  const latest = approval.data?.versions[0];
  const showShops = (l: TrackLine) => setOpen(l);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`${base}/project-tracking`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline"><ArrowLeft className="size-4" aria-hidden /> Back to Project Tracking</Link>
        <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pdfBusy || !q.data} onClick={() => { if (!q.data) return; setPdfBusy(true); downloadRecceReport(projectId, q.data.code).catch((e) => toast(errorMessage(e), "error")).finally(() => setPdfBusy(false)); }} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC] disabled:opacity-60">
          {pdfBusy ? <Loader2 className="size-4 animate-spin text-royal" aria-hidden /> : <Download className="size-4 text-royal" aria-hidden />} {pdfBusy ? "Preparing recce PDF…" : "Download recce PDF"}
        </button>
        <Link href={`${base}/projects/${projectId}`} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><ClipboardCheck className="size-4 text-royal" aria-hidden /> Open approval</Link>
        </div>
      </div>

      <header className="rounded-2xl border border-royal/20 bg-gradient-to-r from-[#EEF4FF] to-[#F8FAFF] p-5 text-navy shadow-soft">
        <p className="text-xs font-semibold uppercase tracking-wide text-royal">Project tracking · V{p.versionNo}</p>
        <h1 className="mt-1 text-xl font-bold">{p.client ?? "-"} · {p.code}</h1>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {p.campaign && <span>{p.campaign}</span>}
          {p.targetDate && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4 text-royal" aria-hidden />Due {formatDate(p.targetDate)}</span>}
          <span>{p.shops} shops ({p.inHouseShops} in-house · {p.vendorShops} vendor)</span>
          <span>Approval: {p.mode === "HEAD_ONLY" ? "Signage Head only" : "Signage Head + CMD"}</span>
          <span>Sent {formatDateTime(p.submittedAt)}{p.submittedBy ? ` by ${p.submittedBy}` : ""}</span>
          <span>Last activity {formatDateTime(p.lastActivity)}</span>
        </div>
        {(p.reason || p.justification) && <p className="mt-2 text-sm text-navy"><span className="font-semibold">Note from Operations:</span> {[p.reason, p.justification].filter(Boolean).join(" · ")}</p>}
        {p.editing && <p className="mt-2 text-sm font-semibold text-approval">Operations is changing this plan. A new version will come for approval.</p>}
      </header>

      <div className="sticky top-0 z-30 -mx-1 rounded-2xl border border-border bg-surface/95 px-2 shadow-soft backdrop-blur">
        <div role="tablist" aria-label="Project sections" className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={cn("inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-sm font-semibold", tab === t.key ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-navy")}>
              <t.icon className="size-4" aria-hidden /> {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && <Overview p={p} onShops={showShops} />}
      {tab === "allocations" && <Allocations p={p} onShops={showShops} />}
      {tab === "people" && <PeopleTab p={p} staffLoad={staffLoad} rec={rec} shops={shops} />}
      {tab === "vendors" && <Vendors p={p} onShops={showShops} />}
      {tab === "shops" && <ShopsTab p={p} rec={rec} shops={shops} />}
      {tab === "money" && <MoneyTab p={p} rec={rec} />}
      {tab === "recceBills" && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-navy">Petrol Claim</h2>
            <p className="text-xs text-muted-foreground">Bike km from the odometer photos × the petrol rate. Operations verify it, then the Operation Head approves, then CMD gives the final approval.</p>
          </div>
          <PetrolClaimsPanel projectId={projectId} approver={stage} />
          <div className="pt-3">
            <h2 className="text-base font-semibold text-navy">Return Amount <span className="ml-1 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#4B5563]">View only</span></h2>
            <p className="text-xs text-muted-foreground">Cash the in-house staff returned after their recce, with the payment photo. Operations verify it; nothing to approve here.</p>
          </div>
          <RecceReturnsPanel projectId={projectId} readOnly />
        </section>
      )}
      {tab === "rates" && <RateCardTab projectId={projectId} />}
      {tab === "route" && (latest ? <PeopleRouteMap projectId={projectId} items={latest.items} shops={shops} origin={cost.data?.project.origin ?? null} /> : <RowsSkeleton rows={6} className="p-4" />)}
      {tab === "versions" && (approval.data && approval.data.versions.length > 0 ? <ApprovalVersions view={approval.data} shops={shops} part="table" title="Approval history (all versions)" /> : <RowsSkeleton rows={6} className="p-4" />)}
      {tab === "activity" && <ActivityTab rec={rec} />}

      <Modal open={!!open} onOpenChange={(o) => !o && setOpen(null)} variant="drawer" title={open ? `${open.name} · ${open.legName}` : ""} description={open ? `${open.shops} shop(s) · ${inr(open.amount)}` : undefined}>
        {open && (open.siteIds.length === 0 ? <p className="text-sm text-muted-foreground">Every shop of {open.legName}.</p> : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th></tr></thead>
              <tbody>
                {open.siteIds.map((id, i) => {
                  const s = shops.get(id);
                  return <tr key={id} className="border-t border-border"><td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-navy")}>{s?.name ?? "Shop"}</td><td className={td}>{s ? [s.location, s.district].filter(Boolean).join(", ") : "–"}</td></tr>;
                })}
              </tbody>
            </table>
          </div>
        ))}
      </Modal>
    </div>
  );
}

const statusBadge = (l: TrackLine) => { const look = STATUS_LOOK[l.status]; return <Badge tone={look?.tone ?? "neutral"} dot>{look?.label ?? l.status}</Badge>; };
const eyeBtn = (l: TrackLine, onShops: (l: TrackLine) => void) => <button type="button" onClick={() => onShops(l)} title="View shops" aria-label={`View shops of ${l.name}`} className="inline-grid size-8 place-items-center rounded-lg border border-border text-royal hover:bg-[#EEF4FF]"><Eye className="size-4" aria-hidden /></button>;

/* ---------------------------------------- Overview ---------------------------------------- */

export function Overview({ p, onShops, full = true }: { p: TrackProjectDetail; onShops: (l: TrackLine) => void; full?: boolean }) {
  const all = addCounts(p.inHouseCounts, p.vendorCounts);
  const split = (c: "approved" | "waiting" | "rejected") => `In-house ${p.inHouseCounts[c]} · Vendor ${p.vendorCounts[c]}`;
  const n = p.lines.length;
  const headDone = p.lines.filter((l) => l.decisions.some((d) => d.stage === "HEAD")).length;
  const cmdLines = p.lines.filter((l) => l.status === "PENDING_CMD" || l.decisions.some((d) => d.stage === "CMD"));
  const approvedShops = p.lines.filter((l) => l.status === "APPROVED").reduce((a, l) => a + l.shops, 0);
  const lastAt = (stage: "HEAD" | "CMD") => p.lines.flatMap((l) => l.decisions.filter((d) => d.stage === stage).map((d) => d.at)).sort().pop();
  type Step = { title: string; value: string; sub: string; state: "done" | "active" | "todo" };
  const state = (done: number, total: number): Step["state"] => (total > 0 && done >= total ? "done" : done > 0 ? "active" : "todo");
  const steps: Step[] = [
    { title: "Plan sent", value: `V${p.versionNo}`, sub: formatDate(p.submittedAt), state: "done" },
    { title: "Signage Head", value: `${headDone}/${n} decided`, sub: all.head ? `${all.head} waiting` : lastAt("HEAD") ? formatDate(lastAt("HEAD")!) : "–", state: state(headDone, n) },
    ...(p.mode === "HEAD_ONLY" ? [] : [{ title: "CMD", value: `${cmdLines.length - all.cmd}/${cmdLines.length} decided`, sub: all.cmd ? `${all.cmd} waiting` : lastAt("CMD") ? formatDate(lastAt("CMD")!) : "–", state: state(cmdLines.length - all.cmd, cmdLines.length) } as Step]),
    { title: "Approved", value: `${all.approved}/${n} lines`, sub: inr(p.approvedAmount), state: state(all.approved, n) },
    { title: "Shops assigned", value: `${approvedShops}/${p.shops}`, sub: "approved lines", state: state(approvedShops, p.shops) },
    { title: "Suspense issued", value: inr(p.suspense.issued), sub: `of ${inr(p.suspense.allocated)} allocated`, state: p.people ? state(p.suspense.issued, p.suspense.allocated) : "done" },
    { title: "Recce done", value: `${p.progress.done}/${p.progress.shops}`, sub: `${p.progress.pending} pending`, state: state(p.progress.done, p.progress.shops) },
    { title: "Recce approved", value: `${p.progress.approved}/${p.progress.shops}`, sub: p.progress.rework ? `${p.progress.rework} rework` : "by Operations", state: state(p.progress.approved, p.progress.shops) },
    { title: "Bills settled", value: inr(p.bills.approved), sub: `of ${inr(p.bills.submitted)} sent`, state: p.bills.count ? state(p.bills.approved, p.bills.submitted - p.bills.rejected) : "todo" },
  ];
  const areas = [...new Map(p.lines.map((l) => [l.legName, p.lines.filter((x) => x.legName === l.legName)])).entries()];

  return (
    <div className="space-y-5">
      <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-3", full && "xl:grid-cols-6")}>
        <Tile icon={IndianRupee} tone="royal" label="Plan total" value={inr(p.total)} sub={`Approved ${inr(p.approvedAmount)}`} />
        <Tile icon={Home} tone="finance" label="In-house" value={inr(p.inHouse)} sub={`${p.inHouseShops} shops · ${p.people} people`} />
        <Tile icon={Building2} tone="vendor" label="Vendor" value={inr(p.vendor)} sub={`${p.vendorShops} shops · ${p.vendors} vendor(s)`} />
        {full && <>
        <Tile icon={CheckCircle2} tone="finance" label="Approved" value={all.approved} sub={split("approved")} />
        <Tile icon={Clock} tone="approval" label="Waiting" value={all.waiting} sub={`Signage Head ${all.head} · CMD ${all.cmd}`} />
        <Tile icon={XCircle} tone="loss" label="Rejected" value={all.rejected} sub={split("rejected")} />
        </>}
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile icon={Store} tone="recce" label="Recce progress" value={`${p.progress.done} / ${p.progress.shops}`} sub={`${p.progress.approved} approved · ${p.progress.pending} pending${p.progress.rework ? ` · ${p.progress.rework} rework` : ""}`} />
        <Tile icon={Wallet} tone="royal" label="Suspense allocated" value={inr(p.suspense.allocated)} sub={`Issued ${inr(p.suspense.issued)}`} />
        <Tile icon={Wallet} tone={p.suspense.balance > 0 ? "approval" : "finance"} label="In-house hand balance" value={inr(p.suspense.balance)} sub={`Settled ${inr(p.suspense.settled)} · Returned ${inr(p.suspense.returned)}`} />
        <Tile icon={FileText} tone="finance" label="Bills approved" value={inr(p.bills.approved)} sub={`Sent ${inr(p.bills.submitted)} · Pending ${inr(p.bills.pending)} · Rejected ${inr(p.bills.rejected)}`} />
      </div>

      {full && <section className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
        <h2 className="text-sm font-bold text-navy">Project pipeline</h2>
        <ol className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
          {steps.map((s, i) => (
            <li key={s.title} className={cn("rounded-xl border p-3", s.state === "done" ? "border-finance/30 bg-finance/5" : s.state === "active" ? "border-approval/40 bg-approval/5" : "border-border bg-[#F8FAFC]")}>
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                <span className={cn("grid size-5 place-items-center rounded-full text-[10px] text-white", s.state === "done" ? "bg-finance" : s.state === "active" ? "bg-approval" : "bg-muted-foreground/50")}>{s.state === "done" ? "✓" : i + 1}</span>{s.title}
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-navy">{s.value}</p>
              <p className="truncate text-[11px] text-muted-foreground">{s.sub}</p>
            </li>
          ))}
        </ol>
      </section>}

      <section>
        <h2 className="mb-2 text-sm font-bold text-navy">Areas</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {areas.map(([name, ls]) => {
            const vendor = ls.some((l) => l.kind === "VENDOR");
            return (
              <article key={name} className="rounded-xl border border-border bg-surface p-4 shadow-soft">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-navy">{name}</h3>
                  <Badge tone={vendor ? "primary" : "success"}>{vendor ? "Vendor" : "In-house"}</Badge>
                </div>
                <ul className="mt-2 space-y-1">
                  {ls.map((l) => (
                    <li key={l.key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <button type="button" onClick={() => onShops(l)} className={cn("font-semibold hover:underline", l.kind === "VENDOR" ? "text-vendor" : "text-finance")}>{l.name}</button>
                      <span className="tabular-nums text-muted-foreground">{l.shops} shops · {inr(l.amount)}</span>
                      {statusBadge(l)}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex items-end justify-between gap-3 border-t border-border pt-2">
                  <ProgressCell p={sumProgress(ls)} />
                  <CountPills c={countsOf(ls)} />
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ---------------------------------------- Allocations ---------------------------------------- */

export function Allocations({ p, onShops }: { p: TrackProjectDetail; onShops: (l: TrackLine) => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [st, setSt] = useState("");
  const [area, setArea] = useState("");
  const needle = q.trim().toLowerCase();
  const areas = [...new Set(p.lines.map((l) => l.legName))];
  const rows = p.lines.filter((l) => (!kind || l.kind === kind) && (!st || l.status === st) && (!area || l.legName === area) && (!needle || [l.legName, l.name, String(l.amount), inr(l.amount)].join(" ").toLowerCase().includes(needle)));
  const active = [q, kind, st, area].filter(Boolean).length;
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <SectionHead icon={ListChecks} tone="royal" title="All allocations" sub="Latest version: who does which shops, the trip, the amount, and every decision" className="border-b border-border" right={<CountPills c={addCounts(p.inHouseCounts, p.vendorCounts)} />} />
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-3">
        <div className="relative min-w-[220px] flex-[2]"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input aria-label="Search allocations" className="rounded-xl pl-9" placeholder="Search area, person / vendor, amount…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-40 shrink-0"><Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-xl"><option value="">Type: All</option><option value="IN_HOUSE">In-house</option><option value="VENDOR">Vendor</option></Select></div>
        <div className="w-52 shrink-0"><Select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value)} className="rounded-xl"><option value="">Status: All</option>{Object.entries(STATUS_LOOK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></div>
        <div className="w-48 shrink-0"><Select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className="rounded-xl"><option value="">Area: All</option>{areas.map((a) => <option key={a} value={a}>{a}</option>)}</Select></div>
        {active > 0 && <button type="button" onClick={() => { setQ(""); setKind(""); setSt(""); setArea(""); }} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><RotateCcw className="size-4" aria-hidden /> Reset ({active})</button>}
      </div>
      {rows.length === 0 ? <EmptyState icon={ListChecks} title="No allocation matches" className="py-8" /> : (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-sm">
            <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Area</th><th className={th}>Assigned to</th><th className={cn(th, "text-right")}>Shops</th><th className={th}>Trip</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Change</th><th className={th}>Status</th><th className={th}>Signage Head</th><th className={th}>CMD</th><th className={th}>Recce</th><th className={th}>Shops</th></tr></thead>
            <tbody>
              {rows.map((l, i) => {
                const ch = CHANGE_LOOK[l.change];
                return (
                  <tr key={l.key} className={cn("border-t border-border", l.status === "REJECTED" && "bg-loss/5")}>
                    <td className={td}>{i + 1}</td>
                    <td className={td}>{l.legName}</td>
                    <td className={td}><p className={cn("font-semibold", l.kind === "VENDOR" ? "text-vendor" : "text-finance")}>{l.name}</p><p className="text-[11px] text-muted-foreground">{l.kind === "VENDOR" ? "Vendor" : "In-house"}</p></td>
                    <td className={cn(td, "text-right tabular-nums")}>{l.shops}</td>
                    <td className={cn(td, "min-w-[170px] text-xs")}>
                      {l.kind === "VENDOR" ? <span className="text-muted-foreground">{l.shops ? `${inr(Math.round((l.amount / l.shops) * 100) / 100)} per shop` : "–"}</span> : <>
                        <p>{l.trip.start ? formatDateTime(l.trip.start) : "–"} – {l.trip.end ? formatDateTime(l.trip.end) : "–"}</p>
                        <p className="text-muted-foreground">{l.trip.days}d / {l.trip.nights}n · {l.trip.km} km</p>
                      </>}
                    </td>
                    <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(l.amount)}</td>
                    <td className={td}><Badge tone={ch.tone}>{ch.label}{l.carriedFrom ? ` (V${l.carriedFrom})` : ""}</Badge></td>
                    <td className={td}>{statusBadge(l)}</td>
                    <td className={td}><DecisionCell list={l.decisions} stage="HEAD" /></td>
                    <td className={td}><DecisionCell list={l.decisions} stage="CMD" /></td>
                    <td className={td}><ProgressCell p={l.progress} /></td>
                    <td className={td}>{eyeBtn(l, onShops)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------- Vendors ---------------------------------------- */

export function Vendors({ p, onShops }: { p: TrackProjectDetail; onShops: (l: TrackLine) => void }) {
  const vendors = p.lines.filter((l) => l.kind === "VENDOR");
  if (!vendors.length) return <EmptyState icon={Building2} title="No vendors in this plan" className="py-10" />;
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <SectionHead icon={Building2} tone="vendor" title="Vendors" sub="Vendor amount = the plan amount (approved when the line is approved)" className="border-b border-border" right={<CountPills c={p.vendorCounts} />} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Vendor</th><th className={th}>Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Per shop</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Signage Head</th><th className={th}>CMD</th><th className={th}>Recce</th><th className={th}>Shops</th></tr></thead>
          <tbody>
            {vendors.map((l, i) => (
              <tr key={l.key} className={cn("border-t border-border", l.status === "REJECTED" && "bg-loss/5")}>
                <td className={td}>{i + 1}</td>
                <td className={cn(td, "font-semibold text-vendor")}>{l.name}</td>
                <td className={td}>{l.legName}</td>
                <td className={cn(td, "text-right tabular-nums")}>{l.shops}</td>
                <td className={cn(td, "text-right tabular-nums")}>{l.shops ? inr(Math.round((l.amount / l.shops) * 100) / 100) : "–"}</td>
                <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(l.amount)}</td>
                <td className={td}>{statusBadge(l)}</td>
                <td className={td}><DecisionCell list={l.decisions} stage="HEAD" /></td>
                <td className={td}><DecisionCell list={l.decisions} stage="CMD" /></td>
                <td className={td}><ProgressCell p={l.progress} /></td>
                <td className={td}>{eyeBtn(l, onShops)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
