"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft, Building2, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, Download, FileText, FolderKanban, History,
  LayoutGrid, Loader2, Mail, ReceiptIndianRupee, Scan, Send, Settings2, Smartphone, Store, Truck, UserRound, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useCost, usePlanShops, type PlanShop } from "@/lib/api/costing";
import { STATUS_LOOK, useApproval, useInhouseWorkload } from "@/lib/api/planApproval";
import { downloadRecceReport, useTrackingFlow, useTrackingProject, useTrackingRecords, type TrackContact, type TrackFlow, type TrackLine} from "@/lib/api/approverTracking";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { ApprovalVersions } from "@/components/ops/plan/approval-versions";
import { PeopleRouteMap } from "@/components/ops/plan/people-route-map";
import { approverBase } from "@/components/inhouse-approval/approver-dashboard";
import { addCounts, td, th } from "./parts";
import { ActivityTab, MoneyTab, PeopleTab, ShopsTab } from "./project-records";
import { RateCardTab } from "./rate-card-tab";
import { Allocations, Overview, TrackingProject, Vendors } from "./tracking-project";

/**
 * Project Tracking mind map (Signage Head, 2026-12-14), read only. Centre: client and project; left: Operations; right:
 * Client Servicing; bottom: Recce Tracking; top: lifecycle and figures. Every node opens a drawer with the existing
 * Project Tracking parts (lazy: records, shops and the route load only when their drawer opens).
 */
type Tone = "done" | "progress" | "pending" | "failed" | "idle";
const TONE: Record<Tone, { dot: string; chip: string; label: string }> = {
  done: { dot: "bg-finance", chip: "bg-[#e7f9ef] text-finance", label: "Completed" },
  progress: { dot: "bg-royal", chip: "bg-[#eef4ff] text-royal", label: "In progress" },
  pending: { dot: "bg-approval", chip: "bg-[#fff4e5] text-approval", label: "Pending" },
  failed: { dot: "bg-loss", chip: "bg-[#fdecec] text-loss", label: "Rejected" },
  idle: { dot: "bg-muted-foreground/50", chip: "bg-muted text-muted-foreground", label: "Not started" },
};
type Key = "center" | "ops-plan" | "ops-engine" | "ops-team" | "ops-approval" | "ops-mobile" | "ops-suspense" | "ops-bills" | "ops-vendor" | "cs-create" | "cs-type" | "cs-rate" | "cs-email" | "cs-codes" | "cs-ops" | "recce" | "history";
const RECORDS: Key[] = ["ops-team", "ops-bills", "recce", "history"];
const SHOPS: Key[] = ["ops-engine", "ops-team", "ops-approval", "recce"];
const TYPE_LABEL = { ASO: "SO", SHOP_DETAILS: "Only Shop Details", SHOP_MEASUREMENT: "Shop + Measurement" } as const;
const words = (s?: string | null) => (s ? s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "–");
const when = (s?: string | null) => (s ? formatDateTime(s) : "–");
const day = (s?: string | null) => (s ? formatDate(s) : "–");
const rev = (n?: number | null) => (n ? `v1.${n - 1}` : "–");
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

function Chip({ tone, label }: { tone: Tone; label?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[tone].chip)}><span className={cn("size-1.5 rounded-full", TONE[tone].dot)} />{label ?? TONE[tone].label}</span>;
}

/** One mind map node: icon, title, status, a few figures, who and when. The whole card opens its drawer. */
function NodeCard({ icon: Icon, title, tone, status, rows, who, at, onOpen, compact, side }: { icon: LucideIcon; title: string; tone: Tone; status?: string; rows: [string, ReactNode][]; who?: string | null; at?: string | null; onOpen: () => void; compact: boolean; side: "left" | "right" }) {
  return (
    <div className="relative">
      <span aria-hidden className={cn("absolute top-1/2 hidden h-px w-6 bg-[#c7d5f2] xl:block", side === "left" ? "-right-6" : "-left-6")} />
      <span aria-hidden className={cn("absolute top-1/2 hidden size-2 -translate-y-1/2 rounded-full bg-royal xl:block", side === "left" ? "-right-[3px]" : "-left-[3px]")} />
      <button type="button" onClick={onOpen} className="w-full rounded-2xl border border-border bg-surface px-4 py-3 text-left shadow-soft transition-colors hover:border-royal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#eef4ff] text-royal"><Icon className="size-[18px]" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[15px] font-bold text-navy">{title}</p><Chip tone={tone} label={status} /></div>
            {!compact && rows.length > 0 && (
              <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
                {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 truncate font-semibold text-navy">{v}</dd></div>)}
              </dl>
            )}
            {!compact && (who || at) && <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{[who, at ? when(at) : null].filter(Boolean).join(" · ")}</p>}
          </div>
          <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        </div>
      </button>
    </div>
  );
}

function Branch({ title, sub, tone, side, open, onToggle, children }: { title: string; sub: string; tone: Tone; side: "left" | "right"; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="relative">
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn("mb-3 flex w-full items-center gap-2 rounded-2xl px-4 py-3 text-left", side === "left" ? "bg-[#eef4ff]" : "bg-[#f5eefe]")}>
        {open ? <ChevronDown className="size-4 text-navy" aria-hidden /> : <ChevronRight className="size-4 text-navy" aria-hidden />}
        <span className="text-lg font-bold text-navy">{title}</span><span className="text-sm text-muted-foreground">({sub})</span>
        <span className="ml-auto"><Chip tone={tone} /></span>
      </button>
      {open && (
        <div className="relative space-y-3">
          <span aria-hidden className={cn("absolute bottom-6 top-6 hidden w-px bg-[#c7d5f2] xl:block", side === "left" ? "-right-6" : "-left-6")} />
          {children}
        </div>
      )}
    </section>
  );
}

function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 rounded-xl border border-border p-3 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold text-navy">{v ?? "–"}</dd></div>)}
    </dl>
  );
}
function ContactsTable({ list, empty }: { list: TrackContact[]; empty: string }) {
  if (!list.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-[#EEF3FB]"><tr><th className={th}>Name</th><th className={th}>Designation</th><th className={th}>Mobile</th><th className={th}>Email</th><th className={th}>Primary</th></tr></thead>
        <tbody>{list.map((k, i) => <tr key={`${k.name}-${i}`} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{k.name}</td><td className={td}>{k.designation ?? "–"}</td><td className={td}>{k.phone ? `+91 ${k.phone.replace(/\D/g, "").slice(-10)}` : "–"}</td><td className={td}>{k.email ?? "–"}</td><td className={td}>{k.isPrimary ? <Badge tone="primary">Primary</Badge> : "–"}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
const H = ({ children }: { children: ReactNode }) => <h3 className="mt-4 mb-2 text-sm font-bold uppercase tracking-wide text-muted-foreground first:mt-0">{children}</h3>;

/** Where a plan line stands between approval and the phone. */
function phoneState(l: TrackLine, f: TrackFlow): [Tone, string, number] {
  const held = f.mobile.filter((m) => (l.kind === "IN_HOUSE" ? m.channel === "IN_HOUSE" && m.userId === l.id : m.vendorId === l.id)).reduce((n, m) => n + m.shops, 0);
  if (l.status === "REJECTED") return ["failed", "Rejected", held];
  if (l.status !== "APPROVED") return ["pending", "Approval pending", held];
  if (!held) return ["pending", "Approved · not on phone", held];
  if (l.shops && l.progress.approved >= l.shops) return ["done", "Completed", held];
  if (l.progress.done > 0 || l.progress.rework > 0) return ["progress", "In progress", held];
  return ["progress", "Assigned to mobile", held];
}

export function TrackingMindMap({ stage }: { stage: "HEAD" | "CMD" }) {
  const { projectId } = useParams<{ projectId: string }>();
  const base = approverBase(stage);
  const q = useTrackingProject(projectId);
  const fq = useTrackingFlow(projectId);
  const [view, setView] = useState<"map" | "tabs">("map");
  const [open, setOpen] = useState<Key | null>(null);
  const [compact, setCompact] = useState(false);
  const [branches, setBranches] = useState({ ops: true, cs: true });
  const [pdfBusy, setPdfBusy] = useState(false);
  const toast = useToast();

  // Lazy: only what the open drawer needs.
  const rec = useTrackingRecords(projectId, !!open && RECORDS.includes(open));
  const shopsQ = usePlanShops(projectId, !!open && SHOPS.includes(open));
  const staffLoad = useInhouseWorkload(projectId, open === "ops-team" && !!q.data?.people).data;
  const [lineShops, setLineShops] = useState<TrackLine | null>(null);

  if (view === "tabs") {
    return (
      <div className="space-y-3">
        <div className="mx-auto max-w-7xl"><button type="button" onClick={() => setView("map")} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><Scan className="size-4 text-royal" aria-hidden /> Back to mind map</button></div>
        <TrackingProject stage={stage} />
      </div>
    );
  }
  if (q.isPending || fq.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load this project" />;
  if (fq.isError) return <ErrorState error={fq.error} onRetry={() => fq.refetch()} title="Could not load the project details" />;
  const p = q.data;
  const f = fq.data;
  const o = f.order;
  const shops = new Map((shopsQ.data ?? []).map((s) => [s.id, s]));
  const inLines = p.lines.filter((l) => l.kind === "IN_HOUSE");
  const venLines = p.lines.filter((l) => l.kind === "VENDOR");
  const c = addCounts(p.inHouseCounts, p.vendorCounts);
  const lineCount = c.approved + c.waiting + c.rejected;

  // Statuses (from saved records only).
  const approvalTone: Tone = !lineCount ? "idle" : c.rejected ? "failed" : c.waiting ? "pending" : "done";
  const underReview = Math.max(0, p.progress.done - p.progress.approved);
  const recceTone: Tone = !p.shops ? "idle" : p.progress.approved >= p.shops ? "done" : p.progress.done || p.progress.rework ? "progress" : "pending";
  const mobileShops = f.mobile.reduce((n, m) => n + m.shops, 0);
  const mobileTone: Tone = !mobileShops ? (c.approved ? "pending" : "idle") : f.unassigned ? "progress" : "done";
  const money = p.suspense;
  const moneyTone: Tone = !money.issued ? "idle" : money.balance <= 0 && !p.bills.pending ? "done" : "progress";
  const csDone = !!o?.assign.at;
  const csTone: Tone = !o ? "idle" : csDone ? "done" : "progress";
  const opsTone: Tone = recceTone === "done" && approvalTone === "done" ? "done" : lineCount ? "progress" : "pending";
  const rateTone: Tone = !o?.rateCard.required ? "idle" : o.rateCard.doneAt ? "done" : "pending";
  const lastEmail = o?.emails[o.emails.length - 1] ?? null;
  const metrics: [string, ReactNode, string?][] = [
    ["Total shops", p.shops], ["Approved", p.progress.approved, "text-finance"], ["Under review", underReview, "text-royal"], ["Rework", p.progress.rework, "text-approval"], ["Pending", p.progress.pending, "text-approval"],
    ["Plan cost", inr(p.total)], ["Issued", inr(money.issued)], ["Bills approved", inr(p.bills.approved), "text-finance"], ["Bills rejected", inr(p.bills.rejected), "text-loss"], ["Outstanding", inr(money.balance), money.balance > 0 ? "text-approval" : undefined],
  ];
  const tripOf = (id: string) => inLines.filter((l) => l.id === id && l.status === "APPROVED").reduce((a, l) => ({ travel: a.travel + l.trip.travel, food: a.food + l.trip.food, stay: a.stay + l.trip.stay, other: a.other + l.trip.local + l.trip.other }), { travel: 0, food: 0, stay: 0, other: 0 });
  const people = p.staff.map((s) => {
    const rts = f.returns.filter((r) => r.userId === s.id);
    const allow = f.allowances.filter((a) => a.userId === s.id);
    return {
      ...s, trip: tripOf(s.id),
      excess: Math.max(0, Math.round((s.suspense.settled + s.bills.pending - (s.suspense.issued - s.suspense.returned)) * 100) / 100),
      returnPending: sum(rts.filter((r) => r.status === "PENDING" || r.status === "POSTING").map((r) => r.amount)),
      returnRejected: sum(rts.filter((r) => r.status === "REJECTED").map((r) => r.amount)),
      allowance: sum(allow.filter((a) => a.status === "SENT").map((a) => a.amount)), allowList: allow,
    };
  });

  const nodes = {
    ops: [
      { k: "ops-plan" as Key, icon: ClipboardList, title: "Project received & planning", tone: (f.project.planStatus ? "done" : "pending") as Tone, status: f.project.planStatus ? words(f.project.planStatus) : "Not planned", rows: [["Received", day(f.project.assignedAt)], ["Operations", f.project.operations ?? "–"], ["Recce window", `${day(f.project.plannedStart)} – ${day(f.project.plannedEnd)}`]] as [string, ReactNode][], who: f.project.operations, at: f.project.assignedAt },
      { k: "ops-engine" as Key, icon: Settings2, title: "Recce engine & allocation", tone: (lineCount ? "done" : "pending") as Tone, status: `V${p.versionNo}`, rows: [["Areas", p.areas.length], ["In-house / vendor shops", `${p.inHouseShops} / ${p.vendorShops}`], ["Plan cost", inr(p.total)]] as [string, ReactNode][], who: p.submittedBy, at: p.submittedAt },
      { k: "ops-team" as Key, icon: Users, title: "Team & allocation", tone: (lineCount ? "done" : "idle") as Tone, status: `${p.people} people · ${p.vendors} vendor(s)`, rows: [["In-house", inLines.map((l) => `${l.name} (${l.shops})`).join(", ") || "–"], ["Vendor", venLines.map((l) => `${l.name} (${l.shops})`).join(", ") || "–"]] as [string, ReactNode][] },
      { k: "ops-approval" as Key, icon: ClipboardCheck, title: "Signage Head & CMD approvals", tone: approvalTone, status: c.rejected ? `${c.rejected} rejected` : c.waiting ? `${c.waiting} waiting` : lineCount ? "Approved" : "Not sent", rows: [["Approved", `${c.approved} · ${inr(p.approvedAmount)}`], ["Waiting Head / CMD", `${c.head} / ${c.cmd}`], ["Rejected", c.rejected]] as [string, ReactNode][], at: p.lastActivity },
      { k: "ops-mobile" as Key, icon: Smartphone, title: "Mobile assignment (recce app)", tone: mobileTone, status: mobileShops ? `${mobileShops} on phone` : "Not assigned", rows: [["In-house logins", f.mobile.filter((m) => m.channel === "IN_HOUSE").length], ["Vendor logins", f.mobile.filter((m) => m.channel === "VENDOR").length], ["Shops not on a phone", f.unassigned]] as [string, ReactNode][], at: f.mobile.reduce<string | null>((a, m) => (m.lastAt && (!a || m.lastAt > a) ? m.lastAt : a), null) },
      { k: "ops-suspense" as Key, icon: Wallet, title: "Suspense & allowance", tone: moneyTone, status: inr(money.balance) + " outstanding", rows: [["Issued", inr(money.issued)], ...people.map((s) => [s.name, inr(s.suspense.issued)] as [string, ReactNode])].slice(0, 4) as [string, ReactNode][], who: f.project.operations ? `Responsible: ${f.project.operations}` : null },
      { k: "ops-bills" as Key, icon: ReceiptIndianRupee, title: "Bill claims & settlement", tone: (p.bills.pending ? "pending" : p.bills.count ? "done" : "idle") as Tone, status: `${p.bills.count} bill(s)`, rows: [["Submitted", inr(p.bills.submitted)], ["Approved", inr(p.bills.approved)], ["Rejected", inr(p.bills.rejected)], ["Returned", inr(money.returned)]] as [string, ReactNode][] },
      { k: "ops-vendor" as Key, icon: Truck, title: "Vendor payment tracking", tone: (venLines.length ? "progress" : "idle") as Tone, status: venLines.length ? `${venLines.length} vendor area(s)` : "No vendors", rows: [["Vendor shops", p.vendorShops], ["Approved allocation", inr(sum(venLines.filter((l) => l.status === "APPROVED").map((l) => l.amount)))], ["Paid", "Not available"]] as [string, ReactNode][] },
    ],
    cs: [
      { k: "cs-create" as Key, icon: FolderKanban, title: "Create project", tone: (o ? "done" : "idle") as Tone, rows: [["Order", o?.orderNo ?? "–"], ["Client", o?.client?.name ?? p.client ?? "–"]] as [string, ReactNode][], who: o?.createdBy, at: o?.createdAt },
      { k: "cs-type" as Key, icon: ClipboardList, title: "Assign type & details", tone: (o?.handoverDoneAt ? "done" : o ? "pending" : "idle") as Tone, rows: [["Assign type", o?.handoverType ? TYPE_LABEL[o.handoverType] : "–"], ["Contact", o?.contacts.find((k) => k.isPrimary)?.name ?? o?.contacts[0]?.name ?? "–"], ["Shop list", o?.shopList.total != null ? `${o.shopList.total} shops` : "–"]] as [string, ReactNode][], who: o?.handoverDoneBy, at: o?.handoverDoneAt },
      { k: "cs-rate" as Key, icon: ReceiptIndianRupee, title: "Rate card", tone: rateTone, status: !o?.rateCard.required ? "Not needed" : o.rateCard.choice === "SKIPPED" ? "Skipped" : o.rateCard.doneAt ? "Saved" : "Pending", rows: [["Version", rev(o?.rateCard.revision)]] as [string, ReactNode][], who: o?.rateCard.doneBy, at: o?.rateCard.doneAt },
      { k: "cs-email" as Key, icon: Mail, title: "Project code request email", tone: (!lastEmail ? "pending" : lastEmail.status === "SENT" ? "done" : lastEmail.status === "FAILED" ? "failed" : "progress") as Tone, status: lastEmail ? words(lastEmail.status) : "Not sent", rows: [["Emails", o?.emails.length ?? 0], ["Request ID", lastEmail?.requestId ?? "–"]] as [string, ReactNode][], at: lastEmail?.at },
      { k: "cs-codes" as Key, icon: FileText, title: "Project & estimation code", tone: (o?.codes.projectCode ? "done" : "pending") as Tone, rows: [["Project code", o?.codes.projectCode ?? p.code], ["Estimation code", o?.codes.estimationCode ?? f.project.estimationCode ?? "–"], ["Client ID", o?.codes.clientId ?? "–"]] as [string, ReactNode][], who: o?.codes.savedBy, at: o?.codes.savedAt },
      { k: "cs-ops" as Key, icon: Send, title: "Assign to Operations", tone: csTone, rows: [["Operations", o?.assign.to ?? f.project.operations ?? "–"], ["Assigned by", o?.assign.by ?? f.project.assignedBy ?? "–"]] as [string, ReactNode][], at: o?.assign.at ?? f.project.assignedAt },
    ],
  };
  const titleOf: Record<Key, string> = {
    center: "Project overview", "ops-plan": "Project received & planning", "ops-engine": "Recce engine & allocation", "ops-team": "Team & allocation", "ops-approval": "Signage Head & CMD approvals",
    "ops-mobile": "Mobile assignment", "ops-suspense": "Suspense & additional allowance", "ops-bills": "Bill claims & settlement", "ops-vendor": "Vendor payment tracking",
    "cs-create": "Create project", "cs-type": "Assign type & details", "cs-rate": "Rate card", "cs-email": "Project code request email", "cs-codes": "Project & estimation code", "cs-ops": "Assign to Operations",
    recce: "Recce tracking", history: "Activity & history",
  };

  // Section 10: each part's own status (the project status itself stays the backend's).
  const completion: { part: string; tone: Tone; pending: string; who: string | null; at: string | null }[] = [
    { part: "Client Servicing hand-over", tone: csTone, pending: csDone ? "Done" : "Assign to Operations", who: o?.assign.by ?? o?.createdBy ?? null, at: o?.assign.at ?? null },
    { part: "Operations allocation", tone: lineCount ? "done" : "pending", pending: lineCount ? `Plan V${p.versionNo} sent` : "Run the recce engine and send for approval", who: f.project.operations, at: p.submittedAt },
    { part: "Approval", tone: approvalTone, pending: c.rejected ? `${c.rejected} rejected line(s) to reassign` : c.waiting ? `${c.head} with Signage Head, ${c.cmd} with CMD` : "Done", who: c.rejected ? f.project.operations : c.head ? "Signage Head" : c.cmd ? "CMD" : null, at: p.lastActivity },
    { part: "Mobile assignment", tone: mobileTone, pending: f.unassigned ? `${f.unassigned} shop(s) not on a phone` : mobileShops ? "Done" : "Waiting for approval", who: f.project.operations, at: null },
    { part: "Recce completion", tone: recceTone, pending: recceTone === "done" ? "Done" : `${p.progress.pending} pending · ${underReview} under review · ${p.progress.rework} rework`, who: f.project.operations, at: p.lastActivity },
    { part: "Financial settlement", tone: moneyTone, pending: !money.issued ? "No suspense issued" : moneyTone === "done" ? "Settled" : `${inr(money.balance)} outstanding · ${inr(p.bills.pending)} bills pending`, who: f.project.operations, at: null },
  ];

  const drawer = (k: Key): ReactNode => {
    switch (k) {
      case "center":
        return (
          <>
            <H>Client & project</H>
            <Kv rows={[["Client", o?.client?.name ?? p.client], ["Client ID", o?.codes.clientId ?? o?.client?.clientId], ["Order", o?.orderNo], ["Project code", p.code], ["Estimation code", o?.codes.estimationCode ?? f.project.estimationCode], ["Assign type", o?.handoverType ? TYPE_LABEL[o.handoverType] : null], ["Total shops", p.shops], ["Project status", words(f.project.status)], ["Planned start – end", `${day(f.project.plannedStart)} – ${day(f.project.plannedEnd)}`], ["Actual start", day(f.project.actualStart)], ["Created", `${f.project.createdBy ?? "–"} · ${when(f.project.createdAt)}`], ["Operations", f.project.operations]]} />
            <H>Completion by part</H>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>Part</th><th className={th}>Status</th><th className={th}>Pending action</th><th className={th}>Responsible</th><th className={th}>Last updated</th></tr></thead>
                <tbody>{completion.map((r) => <tr key={r.part} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{r.part}</td><td className={td}><Chip tone={r.tone} /></td><td className={td}>{r.pending}</td><td className={td}>{r.who ?? "–"}</td><td className={cn(td, "whitespace-nowrap text-xs")}>{when(r.at)}</td></tr>)}</tbody></table>
            </div>
          </>
        );
      case "ops-plan":
        {
        const rej = p.lines.filter((l) => l.status === "REJECTED");
        const planStatus = f.project.planStatus === "REJECTED" && p.lines.length
          ? rej.length >= p.lines.length ? `Rejected – ${rej.length} rejected` : `Partly rejected – ${p.lines.filter((l) => l.status === "APPROVED").length} approved · ${rej.length} rejected`
          : words(f.project.planStatus);
        const rejNotes = rej.length ? (
          <ul className="space-y-1">
            {rej.map((l) => { const d = [...l.decisions].reverse().find((x) => x.decision === "REJECTED"); return <li key={l.key}><span className="text-loss">{l.name}</span> · {l.legName}: {d ? `${d.stage === "CMD" ? "CMD" : "Signage Head"}${d.byName ? ` (${d.byName})` : ""} – ${d.comment || "no comment"}` : "rejected"}</li>; })}
          </ul>
        ) : null;
        return <Kv rows={[["Received", when(f.project.assignedAt)], ["Assigned by", f.project.assignedBy], ["Responsible Operations", f.project.operations], ["Start point", f.project.origin], ["Recce window", `${day(f.project.plannedStart)} – ${day(f.project.plannedEnd)}`], ["Plan status", planStatus], ["Shops in project", f.project.shops], ["Plan version", `V${p.versionNo} · ${when(p.submittedAt)}`], ["Areas", p.areas.join(", ")], ...(rejNotes ? [["Rejected - reason", rejNotes] as [string, ReactNode]] : []), ["Plan note (when sent)", p.reason ?? p.justification]]} />;
        }
      case "ops-engine":
        return <><Overview p={p} onShops={setLineShops} full={false} /><H>Route & map</H><RouteBlock projectId={projectId} shops={shops} /></>;
      case "ops-team":
        return <><H>In-house people</H><PeopleTab p={p} staffLoad={staffLoad} rec={rec} shops={shops} /><H>Vendors</H><Vendors p={p} onShops={setLineShops} /></>;
      case "ops-approval":
        return <><Allocations p={p} onShops={setLineShops} /><H>All versions</H><VersionsBlock projectId={projectId} shops={shops} /></>;
      case "ops-mobile":
        return (
          <>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>Person / vendor</th><th className={th}>Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>On phone</th><th className={th}>Status</th><th className={th}>Recce</th></tr></thead>
                <tbody>{p.lines.map((l) => { const [tone, label, held] = phoneState(l, f); return <tr key={l.key} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{l.name}<p className="text-[11px] font-normal text-muted-foreground">{l.kind === "IN_HOUSE" ? "In-house" : "Vendor"}</p></td><td className={td}>{l.legName}</td><td className={cn(td, "text-right tabular-nums")}>{l.shops}</td><td className={cn(td, "text-right tabular-nums")}>{held}</td><td className={td}><Chip tone={tone} label={label} /></td><td className={cn(td, "text-xs")}>{l.progress.done}/{l.shops} submitted · {l.progress.approved} approved</td></tr>; })}</tbody></table>
            </div>
            <H>Mobile logins holding shops</H>
            {f.mobile.length ? (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>Login</th><th className={th}>Channel</th><th className={cn(th, "text-right")}>Shops</th><th className={th}>First assigned</th><th className={th}>Last assigned</th></tr></thead>
                  <tbody>{f.mobile.map((m) => <tr key={`${m.userId}-${m.channel}-${m.vendorId}`} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{m.name ?? "Login"}</td><td className={td}>{m.channel === "VENDOR" ? "Vendor" : "In-house"}</td><td className={cn(td, "text-right tabular-nums")}>{m.shops}</td><td className={cn(td, "text-xs")}>{when(m.firstAt)}</td><td className={cn(td, "text-xs")}>{when(m.lastAt)}</td></tr>)}</tbody></table>
              </div>
            ) : <p className="text-sm text-muted-foreground">No shop is on a recce phone yet.</p>}
            {f.unassigned > 0 && <p className="mt-2 text-sm font-semibold text-approval">{f.unassigned} shop(s) are not on any phone.</p>}
          </>
        );
      case "ops-suspense":
        return (
          <>
            <p className="mb-2 text-sm text-muted-foreground">Responsible Operations: <strong className="text-navy">{f.project.operations ?? "–"}</strong>. The total below is the sum of the people, not a separate suspense. Outstanding = issued − settled bills − returned.</p>
            {!people.length ? <EmptyState icon={Wallet} title="No in-house person on this project" className="py-8" /> : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-[#EEF3FB]"><tr>{["Person", "Allocated", "Issued", "Travel", "Food", "Stay", "Local / other", "Allowance mail", "Bills submitted", "Bills pending", "Bills settled", "Bills rejected", "Excess", "Return pending", "Returned", "Return rejected", "Outstanding"].map((h, i) => <th key={h} className={cn(th, i && "text-right")}>{h}</th>)}</tr></thead>
                  <tbody>
                    {people.map((s) => (
                      <tr key={s.id} className="border-t border-border">
                        <td className={cn(td, "font-semibold text-navy")}>{s.name}</td>
                        {[s.suspense.allocated, s.suspense.issued, s.trip.travel, s.trip.food, s.trip.stay, s.trip.other, s.allowance, s.bills.submitted, s.bills.pending, s.bills.approved, s.bills.rejected, s.excess, s.returnPending, s.suspense.returned, s.returnRejected].map((v, i) => <td key={i} className={cn(td, "text-right tabular-nums")}>{inr(v)}</td>)}
                        <td className={cn(td, "text-right font-bold tabular-nums", s.suspense.balance > 0 ? "text-approval" : "text-finance")}>{inr(s.suspense.balance)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border bg-[#F8FAFF] font-bold">
                      <td className={cn(td, "text-navy")}>Total · {f.project.operations ?? "Operations"}</td>
                      {[money.allocated, money.issued, sum(people.map((s) => s.trip.travel)), sum(people.map((s) => s.trip.food)), sum(people.map((s) => s.trip.stay)), sum(people.map((s) => s.trip.other)), sum(people.map((s) => s.allowance)), p.bills.submitted, p.bills.pending, p.bills.approved, p.bills.rejected, sum(people.map((s) => s.excess)), sum(people.map((s) => s.returnPending)), money.returned, sum(people.map((s) => s.returnRejected)), money.balance].map((v, i) => <td key={i} className={cn(td, "text-right tabular-nums")}>{inr(v)}</td>)}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <H>Additional allowance (mails to Accounts)</H>
            {!f.allowances.length ? <p className="text-sm text-muted-foreground">No allowance mail for this project.</p> : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>Request</th><th className={th}>Person</th><th className={th}>Lines (days × per day)</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>From</th><th className={th}>Status</th><th className={th}>Sent</th></tr></thead>
                  <tbody>{f.allowances.map((a) => <tr key={a.id} className="border-t border-border"><td className={cn(td, "text-xs font-semibold text-navy")}>{a.requestId}</td><td className={td}>{a.person ?? "–"}</td><td className={cn(td, "text-xs")}>{a.rows.map((r) => `${r.description}: ${r.days} × ${inr(r.perDay)}`).join("; ")}</td><td className={cn(td, "text-right tabular-nums")}>{inr(a.amount)}</td><td className={td}>{a.source === "CMD_APPROVAL" ? "CMD approval" : "Operations"}</td><td className={td}><Chip tone={a.status === "SENT" ? "done" : "failed"} label={a.status === "SENT" ? "Sent" : "Failed"} />{a.error && <p className="text-[11px] text-loss">{a.error}</p>}</td><td className={cn(td, "text-xs")}>{when(a.sentAt)}</td></tr>)}</tbody></table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">An allowance mail is a request to Accounts; it is not part of the issued suspense.</p>
          </>
        );
      case "ops-bills":
        return (
          <>
            <MoneyTab p={p} rec={rec} />
            <H>Cash returns</H>
            {!f.returns.length ? <p className="text-sm text-muted-foreground">No cash return for this project.</p> : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>Person</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Submitted</th><th className={th}>Approved</th><th className={th}>Reason</th></tr></thead>
                  <tbody>{f.returns.map((r) => <tr key={r.id} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{r.person ?? "–"}</td><td className={cn(td, "text-right tabular-nums")}>{inr(r.amount)}</td><td className={td}><Chip tone={r.status === "RETURNED" ? "done" : r.status === "REJECTED" ? "failed" : "pending"} label={words(r.status)} /></td><td className={cn(td, "text-xs")}>{when(r.submittedAt)}</td><td className={cn(td, "text-xs")}>{when(r.approvedAt)}</td><td className={cn(td, "text-xs")}>{r.rejectionReason ?? "–"}</td></tr>)}</tbody></table>
              </div>
            )}
          </>
        );
      case "ops-vendor":
        return !venLines.length ? <EmptyState icon={Truck} title="No vendor on this project" className="py-8" /> : (
          <>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr>{["Vendor", "Area", "Shops", "Submitted", "Approved", "Pending", "Rework", "Rate / shop", "Approved allocation", "Payable estimate", "Paid", "Pending payment"].map((h, i) => <th key={h} className={cn(th, i > 1 && "text-right")}>{h}</th>)}</tr></thead>
                <tbody>{venLines.map((l) => <tr key={l.key} className="border-t border-border"><td className={cn(td, "font-semibold text-navy")}>{l.name}</td><td className={td}>{l.legName}</td>{[l.shops, l.progress.done, l.progress.approved, l.progress.pending, l.progress.rework].map((v, i) => <td key={i} className={cn(td, "text-right tabular-nums")}>{v}</td>)}<td className={cn(td, "text-right tabular-nums")}>{inr(l.shops ? l.amount / l.shops : 0)}</td><td className={cn(td, "text-right tabular-nums")}>{l.status === "APPROVED" ? inr(l.amount) : <span className="text-muted-foreground">{STATUS_LOOK[l.status]?.label ?? l.status}</span>}</td>{["Not available", "Not available", "Not available"].map((v, i) => <td key={i} className={cn(td, "text-right text-xs text-muted-foreground")}>{v}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Vendor payments are not recorded in the CRM, so payable, paid and pending payment are not available. The approved allocation is the plan amount, not a payment. Vendors get no suspense or travel allowance.</p>
          </>
        );
      case "cs-create":
        return !o ? <p className="text-sm text-muted-foreground">This project has no Client Servicing order.</p> : <Kv rows={[["Order number", o.orderNo], ["Created", when(o.createdAt)], ["Created by", o.createdBy], ["Client", o.client?.name], ["Client ID", o.client?.clientId], ["Email", o.client?.email], ["Phone", o.client?.phone], ["Address", o.client?.address || null]]} />;
      case "cs-type":
        return !o ? <p className="text-sm text-muted-foreground">No order.</p> : (
          <>
            <Kv rows={[["Assign type", o.handoverType ? TYPE_LABEL[o.handoverType] : null], ["Saved", `${o.handoverDoneBy ?? "–"} · ${when(o.handoverDoneAt)}`], ["Shop list", o.shopList.total != null ? `${o.shopList.total} shops${o.shopList.file ? ` · ${o.shopList.file}` : ""}` : null], ["Documents", o.documents], ["Messages", o.messages]]} />
            <H>Client contact persons</H><ContactsTable list={o.contacts} empty="No contact person." />
            <H>POC contacts</H><ContactsTable list={o.poc} empty="No POC contact." />
            <p className="mt-2 text-xs text-muted-foreground">The shop list itself is in the Recce tracking node.</p>
          </>
        );
      case "cs-rate":
        return <RateCardTab projectId={projectId} />;
      case "cs-email":
        return !o?.emails.length ? <p className="text-sm text-muted-foreground">No project code request email recorded.</p> : (
          <div className="space-y-2">
            {[...o.emails].reverse().map((m, i) => (
              <div key={`${m.requestId}-${i}`} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-navy">{m.subject ?? words(m.kind)}</p><Chip tone={m.status === "SENT" ? "done" : m.status === "FAILED" ? "failed" : "pending"} label={words(m.status)} /></div>
                <p className="mt-1 text-xs text-muted-foreground">{when(m.at)}{m.requestId ? ` · ${m.requestId}` : ""}{m.rateCard ? ` · rate card ${rev(m.rateCard)}` : ""}</p>
                <p className="mt-1 text-xs">To: {m.to.join(", ") || "–"}{m.cc.length ? ` · CC: ${m.cc.join(", ")}` : ""}</p>
                {m.attachments.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Attachments: {m.attachments.join(", ")}</p>}
                {m.error && <p className="mt-1 text-xs text-loss">{m.error}</p>}
              </div>
            ))}
          </div>
        );
      case "cs-codes":
        return <Kv rows={[["Project code", o?.codes.projectCode ?? p.code], ["Estimation code", o?.codes.estimationCode ?? f.project.estimationCode], ["Client ID", o?.codes.clientId], ["Saved", `${o?.codes.savedBy ?? "–"} · ${when(o?.codes.savedAt)}`]]} />;
      case "cs-ops":
        return <Kv rows={[["Operations person", o?.assign.to ?? f.project.operations], ["Assigned by", o?.assign.by ?? f.project.assignedBy], ["Assigned", when(o?.assign.at ?? f.project.assignedAt)], ["Planned start – end", `${day(f.project.plannedStart)} – ${day(f.project.plannedEnd)}`], ["Start point", f.project.origin], ["Note", o?.assign.note], ["Client Servicing status", csDone ? "Completed" : "In progress"]]} />;
      case "recce":
        return <ShopsTab p={p} rec={rec} shops={shops} />;
      case "history":
        return <ActivityTab rec={rec} />;
    }
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`${base}/project-tracking`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline"><ArrowLeft className="size-4" aria-hidden /> Back to Project Tracking</Link>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setOpen("center")} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><Building2 className="size-4 text-royal" aria-hidden /> Full details</button>
          <button type="button" onClick={() => setOpen("history")} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><History className="size-4 text-royal" aria-hidden /> History</button>
          <button type="button" onClick={() => setView("tabs")} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><LayoutGrid className="size-4 text-royal" aria-hidden /> Detailed tabs</button>
          <button type="button" disabled={pdfBusy} onClick={() => { setPdfBusy(true); downloadRecceReport(projectId, p.code).catch((e) => toast(errorMessage(e), "error")).finally(() => setPdfBusy(false)); }} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC] disabled:opacity-60">
            {pdfBusy ? <Loader2 className="size-4 animate-spin text-royal" aria-hidden /> : <Download className="size-4 text-royal" aria-hidden />} Recce PDF
          </button>
          <Link href={`${base}/projects/${projectId}`} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#F4F7FC]"><ClipboardCheck className="size-4 text-royal" aria-hidden /> Open approval</Link>
        </div>
      </div>

      <header className="rounded-2xl border border-[#dbe6fb] bg-gradient-to-r from-[#EEF4FF] to-[#F8FAFF] px-5 py-4 shadow-soft">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-bold text-navy">{o?.orderNo ? `${o.orderNo} – ` : ""}{o?.client?.name ?? p.client ?? p.code}</h1>
          <Chip tone={f.project.status === "COMPLETED" ? "done" : f.project.status === "CANCELLED" || f.project.status === "LOSS" ? "failed" : "progress"} label={words(f.project.status)} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Project code {p.code} · Est. code {o?.codes.estimationCode ?? f.project.estimationCode ?? "–"} · Client ID {o?.codes.clientId ?? "–"} · {day(f.project.plannedStart)} – {day(f.project.plannedEnd)}</p>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {metrics.map(([k, v, cls]) => <div key={k} className="rounded-xl bg-surface px-3 py-2"><dt className="truncate text-[11px] text-muted-foreground">{k}</dt><dd className={cn("text-base font-bold tabular-nums text-navy", cls)}>{v}</dd></div>)}
        </dl>
      </header>

      <div className="relative rounded-2xl border border-border bg-[#F7F9FD] p-4 sm:p-5">
        <div className="mb-3 flex justify-end">
          <button type="button" onClick={() => setCompact((v) => !v)} aria-pressed={compact} title={compact ? "Show node details" : "Collapse nodes"} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-navy shadow-soft hover:bg-[#EEF4FF]">
            {compact ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4 -rotate-90" aria-hidden />} {compact ? "Expand nodes" : "Collapse nodes"}
          </button>
        </div>
        <div>
          <div>
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_260px_minmax(0,1fr)] xl:gap-x-12">
              <Branch title="Operations" sub="assigned & execution" tone={opsTone} side="left" open={branches.ops} onToggle={() => setBranches((b) => ({ ...b, ops: !b.ops }))}>
                {nodes.ops.map((n) => <NodeCard key={n.k} {...n} side="left" compact={compact} onOpen={() => setOpen(n.k)} />)}
              </Branch>
              <div className="relative flex flex-col items-center justify-center">
                <span aria-hidden className="absolute -bottom-10 left-1/2 top-1/2 hidden w-px bg-[#c7d5f2] xl:block" />
                <div className="relative flex w-full items-center justify-center">
                <span aria-hidden className="absolute left-0 right-0 top-1/2 hidden h-px bg-[#c7d5f2] xl:block" />
                <button type="button" onClick={() => setOpen("center")} className="relative grid size-[260px] place-items-center rounded-full border-[6px] border-[#dbe6fb] bg-surface p-6 text-center shadow-soft hover:border-royal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal">
                  <span className="space-y-1">
                    <span className="mx-auto grid size-11 place-items-center rounded-xl bg-royal text-white"><Store className="size-6" aria-hidden /></span>
                    <span className="block text-lg font-bold leading-tight text-navy">{o?.client?.name ?? p.client ?? p.code}</span>
                    <span className="block text-xs text-muted-foreground">Client ID {o?.codes.clientId ?? "–"} · {o?.orderNo ?? "–"}</span>
                    <span className="block text-xs text-muted-foreground">Project {p.code}{o?.handoverType ? ` · ${TYPE_LABEL[o.handoverType]}` : ""}</span>
                    <span className="block"><Chip tone="progress" label={words(f.project.status)} /></span>
                  </span>
                </button>
                </div>
              <div className="relative z-10 mx-auto mt-5 w-fit space-y-1 rounded-xl border border-border bg-surface px-4 py-2.5 text-center shadow-soft">
                <p className="text-base font-bold text-navy">{p.shops} shops</p>
                <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground"><CalendarDays className="size-3.5" aria-hidden />{day(f.project.plannedStart)} – {day(f.project.plannedEnd)}</p>
                <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground"><UserRound className="size-3.5" aria-hidden />{f.project.operations ?? "–"}</p>
              </div>
              </div>
              <Branch title="Client Servicing" sub="planning & setup" tone={csTone} side="right" open={branches.cs} onToggle={() => setBranches((b) => ({ ...b, cs: !b.cs }))}>
                {nodes.cs.map((n) => <NodeCard key={n.k} {...n} side="right" compact={compact} onOpen={() => setOpen(n.k)} />)}
              </Branch>
            </div>
            <button type="button" onClick={() => setOpen("recce")} className="mt-10 w-full rounded-2xl border border-border bg-surface px-5 py-4 text-left shadow-soft hover:border-royal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-2 text-lg font-bold text-navy"><Smartphone className="size-5 text-royal" aria-hidden /> Recce tracking <span className="text-sm font-normal text-muted-foreground">(shop execution)</span></p><Chip tone={recceTone} /></div>
              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
                {([["Total", p.shops, ""], ["Approved", p.progress.approved, "text-finance"], ["Under review", underReview, "text-royal"], ["Rework", p.progress.rework, "text-approval"], ["Pending", p.progress.pending, "text-approval"], ["Not on phone", f.unassigned, f.unassigned ? "text-loss" : ""]] as [string, number, string][]).map(([k, v, cls]) => <div key={k} className="rounded-xl bg-[#F8FAFF] px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className={cn("text-xl font-bold tabular-nums text-navy", cls)}>{v}</p></div>)}
              </div>
            </button>
          </div>
        </div>
      </div>

      <Modal open={!!open} onOpenChange={(v) => !v && setOpen(null)} variant="drawer" className="max-w-6xl" title={open ? titleOf[open] : ""} description={p.code}>
        {open && drawer(open)}
      </Modal>
      <Modal open={!!lineShops} onOpenChange={(v) => !v && setLineShops(null)} variant="drawer" title={lineShops ? `${lineShops.name} · ${lineShops.legName}` : ""} description={lineShops ? `${lineShops.shops} shop(s) · ${inr(lineShops.amount)}` : undefined}>
        {lineShops && (lineShops.siteIds.length === 0 ? <p className="text-sm text-muted-foreground">Every shop of {lineShops.legName}.</p> : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm"><thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th></tr></thead>
              <tbody>{lineShops.siteIds.map((id, i) => { const s = shops.get(id); return <tr key={id} className="border-t border-border"><td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-navy")}>{s?.name ?? "Shop"}</td><td className={td}>{s ? [s.location, s.district].filter(Boolean).join(", ") : "–"}</td></tr>; })}</tbody></table>
          </div>
        ))}
      </Modal>
    </div>
  );
}

/** Route & map of the latest version (loaded only inside its drawer). */
function RouteBlock({ projectId, shops }: { projectId: string; shops: Map<string, PlanShop> }) {
  const approval = useApproval(projectId);
  const cost = useCost(projectId);
  const latest = approval.data?.versions[0];
  return latest ? <PeopleRouteMap projectId={projectId} items={latest.items} shops={shops} origin={cost.data?.project.origin ?? null} /> : <RowsSkeleton rows={5} className="p-2" />;
}
/** Every plan version with the Head / CMD decisions (loaded only inside its drawer). */
function VersionsBlock({ projectId, shops }: { projectId: string; shops: Map<string, PlanShop> }) {
  const approval = useApproval(projectId);
  return approval.data && approval.data.versions.length > 0 ? <ApprovalVersions view={approval.data} shops={shops} part="table" title="Approval history (all versions)" /> : <RowsSkeleton rows={5} className="p-2" />;
}

