"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { InhouseMailHistory } from "@/components/inhouse-allowance/mail-history";
import { VendorProjects } from "./vendor-projects";
import { AlertTriangle, ArrowLeft, Building2, CheckCircle2, ChevronDown, Clock, Eye, FileText, Fuel, History, ReceiptIndianRupee, RefreshCw, Undo2, RotateCcw, Search, UserRound, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import {
  fetchApproverBillFile, useApproverBills, useApproverBulk, useApproverCounts, useApproverDecide, useApproverProject,
  type ApproverBill, type ApproverPerson, type ApproverStage, type ApproverTab, type BillFile,
} from "@/lib/api/recceBills";
import { cn } from "@/lib/utils";
import { usePetrolClaims, useApproverPetrolProjects } from "@/lib/api/petrolClaims";
import { useRecceReturns } from "@/lib/api/recceReturns";
import { PetrolClaimsPanel } from "@/components/project-tracking/petrol-claims";
import { RecceReturnsPanel } from "@/components/project-tracking/recce-returns";
import { BillHistory, BillStatus, ClaimBreakdown, TravelModeTag, travelOf, type BillsTab, FileChips, FileViewer, inr, OverflowAccountsTag, OverflowReleaseModal, OverflowTag } from "@/components/project-tracking/recce-bills";
import { AmountCut, ApproveAmountModal } from "@/components/project-tracking/approve-amount";
import { fmtAt } from "@/components/project-tracking/ui";

/**
 * Recce bills for the Operation Head / CMD (2026-12-16): Operations verifies and moves the bills, then the Operation Head,
 * then CMD approve; CMD's approval settles them into the person's suspense. First a project table (Pending / Approved /
 * Rejected), then one project's bills person by person. Every amount is the backend's.
 */
const REASON_MIN = 5;
const REASON_MAX = 500;
const base = (stage: ApproverStage) => (stage === "HEAD" ? "/operation-head/recce-bills" : "/cmd/recce-bills");
const whoOf = (stage: ApproverStage) => (stage === "HEAD" ? "Operation Head" : "CMD");

function Tabs({ stage, tab, setTab, projectId }: { stage: ApproverStage; tab: ApproverTab; setTab: (t: ApproverTab) => void; projectId?: string }) {
  const counts = useApproverCounts(stage, projectId);
  // 2026-12-24: petrol claims waiting for this approver count in Pending too.
  const petrolWait = useApproverPetrolProjects(true);
  const pw = (petrolWait.data ?? []).filter((p) => !projectId || p.projectId === projectId).reduce((a, p) => ({ n: a.n + p.count, amt: a.amt + p.amount }), { n: 0, amt: 0 });
  const TABS: { k: ApproverTab; label: string; tone: string }[] = [
    { k: "pending", label: "Pending", tone: "#F97316" },
    { k: "approved", label: "Approved", tone: "#059669" },
    { k: "rejected", label: "Rejected", tone: "#DC2626" },
  ];
  return (
    <div role="tablist" aria-label="Bill status" className="flex flex-wrap gap-2">
      {TABS.map((t) => {
        const c = counts.data?.[t.k];
        const on = tab === t.k;
        return (
          <button key={t.k} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.k)}
            className={cn("inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold ring-1", on ? "text-white ring-transparent" : "bg-white text-[#374151] ring-[#E5E7EB] hover:bg-[#F3F4F6]")}
            style={on ? { background: t.tone } : undefined}>
            {t.label}
            <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", on ? "bg-white/25" : "bg-[#F3F4F6]")}>{c ? `${c.count} · ${inr(c.amount)}` : "…"}</span>
            {t.k === "pending" && pw.n > 0 && <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", on ? "bg-white/25" : "bg-[#F5F3FF] text-[#7C3AED]")}>Petrol {pw.n} · {inr(pw.amt)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** 2026-12-25: "25 Dec 2026, 05:30 PM" in India. */
function istStamp(s?: string | null) {
  if (!s) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).formatToParts(new Date(s)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod ?? "").toUpperCase()}`;
}

/* ------------------------------------------------------------------ project table */

type Row = { id: string; code: string; name: string; client: string; people: string[]; bills: number; amount: number; last: string; petrolCount?: number; petrolAmount?: number };

/** Recce Bills list (Operation Head / CMD): In-house bills (unchanged) or Vendor projects (read only, 2026-12-29). Kept in ?view=vendor. */
export function ApproverBills({ stage }: { stage: ApproverStage }) {
  const [kind, setKind] = useState<"inhouse" | "vendor">(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "vendor" ? "vendor" : "inhouse"));
  const pick = (k: "inhouse" | "vendor") => {
    setKind(k);
    const u = new URL(window.location.href);
    if (k === "vendor") u.searchParams.set("view", "vendor"); else u.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", u.toString());
  };
  const switcher = (
    <div role="tablist" aria-label="Recce bills view" className="inline-flex rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-sm">
      {([["inhouse", "In-house", UserRound], ["vendor", "Vendor", Building2]] as const).map(([k, label, Icon]) => (
        <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => pick(k)}
          className={cn("inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition", kind === k ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-[#F3F4F6]")}>
          <Icon className="size-4" aria-hidden />{label}
        </button>
      ))}
    </div>
  );
  return kind === "vendor" ? <VendorProjects stage={stage} switcher={switcher} /> : <InhouseBills stage={stage} switcher={switcher} />;
}

function InhouseBills({ stage, switcher }: { stage: ApproverStage; switcher: ReactNode }) {
  const [tab, setTab] = useState<ApproverTab>("pending");
  const [q, setQ] = useState("");
  const [client, setClient] = useState("");
  const [sort, setSort] = useState<"last" | "amount" | "bills">("last");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const { data, isLoading, isError, refetch } = useApproverBills(stage, tab);
  // 2026-12-24: petrol claims waiting for this approver (Head: verified by Operations; CMD: approved by the Head), pending tab.
  const petrol = useApproverPetrolProjects(tab === "pending");

  const rows = useMemo(() => {
    const m = new Map<string, Row>();
    for (const b of data ?? []) {
      const r = m.get(b.projectId) ?? { id: b.projectId, code: b.project.code ?? "-", name: b.project.name ?? "", client: b.project.client ?? "", people: [], bills: 0, amount: 0, last: b.submittedAt };
      r.bills += 1;
      r.amount += b.amount;
      const n = b.user.name ?? "In-house staff";
      if (!r.people.includes(n)) r.people.push(n);
      if (b.lastSubmittedAt > r.last) r.last = b.lastSubmittedAt;
      m.set(b.projectId, r);
    }
    if (tab === "pending") for (const p of petrol.data ?? []) {
      const r = m.get(p.projectId) ?? { id: p.projectId, code: p.code ?? "-", name: p.name ?? "", client: p.client ?? "", people: [], bills: 0, amount: 0, last: "" };
      r.petrolCount = p.count;
      r.petrolAmount = p.amount;
      for (const n of p.people) if (!r.people.includes(n)) r.people.push(n);
      m.set(p.projectId, r);
    }
    return [...m.values()];
  }, [data, petrol.data, tab]);
  const clients = useMemo(() => [...new Set(rows.map((r) => r.client).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows
      .filter((r) => (!client || r.client === client) && (!t || [r.code, r.name, r.client, ...r.people].some((x) => x.toLowerCase().includes(t))))
      .sort((a, b) => (sort === "amount" ? b.amount - a.amount : sort === "bills" ? b.bills - a.bills : b.last.localeCompare(a.last)));
  }, [rows, q, client, sort]);
  const totalPages = Math.max(1, Math.ceil(shown.length / limit));
  const cur = Math.min(page, totalPages);
  const pageRows = shown.slice((cur - 1) * limit, cur * limit);
  const filtered = !!(q || client);

  return (
    <div className="space-y-4">
      <PageHeader title="Recce Bills" icon={ReceiptIndianRupee}
        subtitle={stage === "HEAD" ? "Bills and petrol claims verified by Operations. Your approval sends them to CMD." : "Bills and petrol claims approved by the Operation Head. Your approval is the final one."} />
      {switcher}
      <Tabs stage={stage} tab={tab} setTab={(t) => { setTab(t); setPage(1); }} />

      <div className="grid gap-2 rounded-2xl border border-[#EEF0F3] bg-white p-3 sm:grid-cols-[1fr_220px_200px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9CA3AF]" aria-hidden />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search project, client, in-house person" className="pl-9" aria-label="Search projects" />
        </div>
        <Select value={client} onChange={(e) => { setClient(e.target.value); setPage(1); }} aria-label="Client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
          <option value="last">Sort: Latest bill</option>
          <option value="amount">Sort: Amount (high)</option>
          <option value="bills">Sort: Bills (most)</option>
        </Select>
        <Button variant="outline" onClick={() => { setQ(""); setClient(""); setPage(1); }} disabled={!filtered}><RotateCcw className="size-4" aria-hidden />Reset</Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
        {isLoading ? <RowsSkeleton className="p-4" />
          : isError ? <ErrorState onRetry={() => refetch()} title="Could not load the recce bills" />
          : !shown.length ? <EmptyState icon={ReceiptIndianRupee} title="No projects" description={filtered ? "No project matches these filters." : tab === "pending" ? `No recce bill or petrol claim is waiting for the ${whoOf(stage)}.` : `No ${tab} bills yet.`} className="py-10" />
          : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-sm">
                  <thead className="bg-[#eef3fb] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
                    <tr><th className="px-4 py-2.5">Project</th><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">In-house persons</th><th className="px-4 py-2.5 text-right">Bills</th><th className="px-4 py-2.5 text-right">Amount</th>{tab === "pending" && <th className="px-4 py-2.5 text-right">Petrol</th>}<th className="px-4 py-2.5">Last bill</th><th className="px-4 py-2.5">Action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {pageRows.map((r) => (
                      <tr key={r.id} className="align-top hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3"><b className="text-navy">{r.code}</b>{r.name && <span className="block text-xs text-[#6B7280]">{r.name}</span>}</td>
                        <td className="px-4 py-3 text-[#374151]">{r.client || "-"}</td>
                        <td className="px-4 py-3 text-[#374151]"><b>{r.people.length}</b><span className="block text-xs text-[#6B7280]">{r.people.join(", ")}</span></td>
                        <td className="px-4 py-3 text-right tabular-nums">{r.bills}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy">{inr(r.amount)}</td>
                        {tab === "pending" && <td className="px-4 py-3 text-right tabular-nums">{r.petrolCount ? <span className="font-semibold text-[#7C3AED]">{r.petrolCount} · {inr(r.petrolAmount ?? 0)}</span> : "-"}</td>}
                        <td className="px-4 py-3 text-xs text-[#4B5563]">{r.last ? fmtAt(r.last) : "-"}</td>
                        <td className="px-4 py-3">
                          <Link href={`${base(stage)}/${r.id}?tab=${tab}`} className="inline-flex items-center gap-1.5 rounded-lg bg-[#102449] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1b356b]"><Eye className="size-3.5" aria-hidden />View</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-[#EEF0F3] px-4 py-2">
                <Pagination meta={{ page: cur, limit, total: shown.length, totalPages }} onPage={setPage} onLimit={(l) => { setLimit(l); setPage(1); }} />
              </div>
            </>
          )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ one project, person by person */

export function ApproverProjectBills({ stage }: { stage: ApproverStage }) {
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;
  const toast = useToast();
  const [tab, setTab] = useState<ApproverTab>(() => {
    const t = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
    return t === "approved" || t === "rejected" ? t : "pending";
  });
  const project = useApproverProject(projectId);
  const { data, isLoading, isError, refetch } = useApproverBills(stage, tab, projectId);
  const decide = useApproverDecide(stage);
  const bulk = useApproverBulk(stage);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [approving, setApproving] = useState<ApproverBill | null>(null);
  const [rejecting, setRejecting] = useState<ApproverBill | null>(null);
  const [bulkList, setBulkList] = useState<ApproverBill[] | null>(null);
  const [reason, setReason] = useState("");
  const [viewing, setViewing] = useState<{ billId: string; file: BillFile } | null>(null);
  // 2026-12-16: one person open at a time (the first by default); opening another closes it.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  // 2026-12-19: per person tab. 2026-12-24: Bills | Breakdown | Petrol Claim (bike people) | Return Amount (people with returns).
  const [views, setViews] = useState<Record<string, BillsTab>>({});
  // The backend only sends the petrol claims this approver may see (Head: verified by Operations; CMD: approved by the Head).
  const petrolQ = usePetrolClaims(projectId, {});
  const retQ = useRecceReturns(projectId, {});
  const who = whoOf(stage);
  const canAct = tab === "pending";
  // 2026-12-21: CMD releases the CMD-approved overflow above the allocation (moved from Operations).
  const [payoutOpen, setPayoutOpen] = useState(false);
  // 2026-12-25 (CMD): main tabs Allocation | Mail history, kept in ?view= (the bill status stays in ?tab=).
  const [mainView, setMainView] = useState<"allocation" | "mails">(() => (stage === "CMD" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "mails" ? "mails" : "allocation"));
  const pickView = (v: "allocation" | "mails") => {
    setMainView(v);
    const u = new URL(window.location.href);
    if (v === "mails") u.searchParams.set("view", "mails"); else u.searchParams.delete("view");
    window.history.replaceState(window.history.state, "", u.toString());
  };
  const payouts = stage === "CMD" ? (project.data?.payouts ?? []) : [];

  const groups = useMemo(() => {
    const m = new Map<string, ApproverBill[]>();
    for (const b of data ?? []) m.set(b.user.id, [...(m.get(b.user.id) ?? []), b]);
    // 2026-12-24: people with a petrol claim in this tab show too, even without a bill here: pending = waiting for this
    // approver, approved = passed this approver, rejected = rejected at / after this approver. Cash returns (view only) in Approved.
    const later = stage === "HEAD" ? ["CMD", "APPROVED"] : ["APPROVED"];
    const inTab = (r: NonNullable<typeof petrolQ.data>["rows"][number]) => tab === "pending" ? r.approval?.stage === stage
      : tab === "approved" ? later.includes(r.approval?.stage ?? "") || (r.batches?.length ?? 0) > 0
      : r.status === "REJECTED" && (r.approval?.rejectedStage === "CMD" || (stage === "HEAD" && r.approval?.rejectedStage === "HEAD"));
    for (const r of petrolQ.data?.rows ?? []) if (inTab(r) && !m.has(r.employee.id)) m.set(r.employee.id, []);
    if (tab === "approved") for (const r of retQ.data?.returns ?? []) if (!m.has(r.user.id)) m.set(r.user.id, []);
    // People with petrol waiting for this approver first.
    const waits = (uid: string) => (petrolQ.data?.rows ?? []).some((r) => r.employee.id === uid && r.approval?.stage === stage);
    return [...m.entries()].sort((x, y) => Number(waits(y[0])) - Number(waits(x[0])));
  }, [data, petrolQ.data, retQ.data, tab, stage]);
  const nameOf = (uid: string) => (data ?? []).find((b) => b.user.id === uid)?.user.name ?? petrolQ.data?.rows.find((r) => r.employee.id === uid)?.employee.name ?? retQ.data?.returns.find((r) => r.user.id === uid)?.user.name ?? "In-house staff";
  const personOf = (id: string): ApproverPerson | undefined => project.data?.people.find((p) => p.id === id);
  const reasonOk = reason.trim().length >= REASON_MIN;

  const done = (msg: string) => { toast(msg); setApproving(null); setRejecting(null); setReason(""); };
  // 2026-12-24 part approval: the Head / CMD may change the amount (up to the claimed amount, reason required).
  const doApprove = (amount?: number, why?: string) => approving && decide.mutate(
    { id: approving.id, expectedVersion: approving.currentVersion, decision: "APPROVE", ...(amount != null ? { amount, reason: why } : {}) },
    { onSuccess: (b) => done(`${stage === "HEAD" ? `${b.billNo} approved; sent to CMD` : `${b.billNo} approved; ${inr(b.amount)} settled`}${b.cutAmount ? ` · ${inr(b.cutAmount)} rejected` : ""}.`), onError: (e) => toast(errorMessage(e), "error") },
  );
  const doReject = () => rejecting && reasonOk && decide.mutate(
    { id: rejecting.id, expectedVersion: rejecting.currentVersion, decision: "REJECT", reason: reason.trim() },
    { onSuccess: (b) => done(`${b.billNo} rejected.`), onError: (e) => toast(errorMessage(e), "error") },
  );
  const doBulk = () => bulkList && bulk.mutate(bulkList.map((b) => ({ id: b.id, expectedVersion: b.currentVersion })), {
    onSuccess: (r) => {
      toast(r.skipped.length ? `${r.approved} approved, ${r.skipped.length} skipped: ${r.skipped[0]!.reason}` : `${r.approved} bill${r.approved === 1 ? "" : "s"} approved.`, r.skipped.length ? "error" : undefined);
      setTicked({});
      setBulkList(null);
    },
    onError: (e) => toast(errorMessage(e), "error"),
  });
  const sum = (l: ApproverBill[]) => l.reduce((n, b) => n + b.amount, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Link href={base(stage)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F3F4F6]"><ArrowLeft className="size-4" aria-hidden />Back</Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-navy">{project.data ? `${project.data.code}${project.data.name ? ` · ${project.data.name}` : ""}` : "Recce Bills"}</h1>
          <p className="text-sm text-[#4B5563]">{project.data?.client ?? ""}{project.data?.client ? " · " : ""}Recce bills, person by person</p>
        </div>
        {!!payouts.length && (
          <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318]" onClick={() => setPayoutOpen(true)}>
            <AlertTriangle className="size-4" aria-hidden />Release overflow amount ({payouts.length} · {inr(payouts.reduce((n, p) => n + p.overflow, 0))})
          </Button>
        )}
        {payoutOpen && !!payouts.length && <OverflowReleaseModal projectId={projectId} rows={payouts} onClose={() => setPayoutOpen(false)} />}
      </div>
      {stage === "CMD" && (
        <div role="tablist" aria-label="Section" className="flex gap-1 border-b border-[#E5E7EB]">
          {([["allocation", "Allocation"], ["mails", "Mail History"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={mainView === k} onClick={() => pickView(k)}
              className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-semibold", mainView === k ? "border-royal text-royal" : "border-transparent text-[#6B7280] hover:text-navy")}>{label}</button>
          ))}
        </div>
      )}
      {mainView === "allocation" && <Tabs stage={stage} tab={tab} setTab={(t) => { setTab(t); setTicked({}); }} projectId={projectId} />}

      {mainView === "mails" ? <InhouseMailHistory source="OVERFLOW_RELEASE" projectId={projectId} people={(project.data?.people ?? []).map((x) => ({ id: x.id, name: x.name ?? "In-house staff" }))} />
        : isLoading ? <RowsSkeleton />
        : isError ? <ErrorState onRetry={() => refetch()} title="Could not load the recce bills" />
        : !groups.length ? <EmptyState icon={ReceiptIndianRupee} title="No bills" description={tab === "pending" ? `No bill or petrol claim of this project is waiting for the ${who}.` : `No ${tab} bills on this project.`} />
        : (
          <div className="space-y-4">
            {groups.map(([uid, bills], gi) => {
              const p = personOf(uid);
              const isOpen = openId === undefined ? gi === 0 : openId === uid;
              const mine = bills.filter((b) => ticked[b.id]);
              const allMine = canAct && mine.length === bills.length;
              const pRows = (petrolQ.data?.rows ?? []).filter((r) => r.employee.id === uid);
              const travel = travelOf(pRows);
              const showPetrol = travel.bike || pRows.some((r) => r.status !== "NOT_APPLICABLE");
              const retCount = (retQ.data?.returns ?? []).filter((r) => r.user.id === uid).length;
              const waiting = pRows.filter((r) => r.approval?.stage === stage).length;
              // 2026-12-24: petrol waiting for this approver opens the Petrol Claim tab by itself (until another tab is picked).
              const want = views[uid] ?? (waiting > 0 ? "petrol" : "bills");
              const view: BillsTab = (want === "petrol" && !showPetrol) || (want === "returns" && !retCount) ? "bills" : want;
              return (
                <section key={uid} className="overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
                  <div className={cn("flex flex-wrap items-center gap-3 bg-[#F8FAFC] px-4 py-3", isOpen && "border-b border-[#EEF0F3]")}>
                    <button type="button" onClick={() => setOpenId(isOpen ? null : uid)} aria-expanded={isOpen} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 text-left">
                      {/* 2026-12-29: name block keeps its width; the tags wrap below it when the page is narrow (sidebar open / half screen). */}
                      <span className="flex min-w-[14rem] flex-1 items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#e7f9ef] text-[#059669]"><UserRound className="size-5" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <b className="text-navy">{nameOf(uid)}</b>
                          {pRows.length > 0 && <TravelModeTag t={travel} small />}
                          {waiting > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-2.5 py-1 text-xs font-bold text-white shadow-sm ring-2 ring-[#FED7AA]">
                              <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75 motion-reduce:animate-none" /><span className="relative inline-flex size-2 rounded-full bg-white" /></span>
                              Petrol waiting ({waiting})
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-[#6B7280]">{p?.employeeId ? `Employee ID ${p.employeeId} · ` : ""}{bills.length} bill{bills.length === 1 ? "" : "s"} · {inr(sum(bills))}</span>
                      </span>
                      </span>
                      {/* 2026-12-25: last submitted / updated as tags on the right. */}
                      <span className="flex flex-wrap items-center gap-2">
                        {/* 2026-12-29: Accounts' answer on the person's overflow release mails. */}
                        <OverflowAccountsTag a={p?.overflowAccounts} />
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EFF6FF] px-2.5 py-1 text-xs text-[#1E40AF] ring-1 ring-[#BFDBFE]"><Clock className="size-3.5" aria-hidden />Last Submitted <b className="tabular-nums">{istStamp(p?.lastSubmittedAt) ?? "Not submitted"}</b></span>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-xs text-[#047857] ring-1 ring-[#A7F3D0]"><RefreshCw className="size-3.5" aria-hidden />Last Updated <b className="tabular-nums">{istStamp(p?.lastUpdatedAt) ?? "Not available"}</b></span>
                      </span>
                      <ChevronDown className={cn("size-5 shrink-0 text-[#6B7280] transition-transform", isOpen && "rotate-180")} aria-hidden />
                    </button>
                    {canAct && bills.length > 0 && (
                      <span className="ml-auto flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-medium text-navy">
                          <input type="checkbox" className="size-4 accent-[#16A34A]" checked={allMine}
                            onChange={(e) => setTicked((t) => ({ ...t, ...Object.fromEntries(bills.map((b) => [b.id, e.target.checked])) }))} />
                          Select all ({bills.length})
                        </label>
                        <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" disabled={!mine.length} onClick={() => setBulkList(mine)}>
                          <CheckCircle2 className="size-4" aria-hidden />Approve selected ({mine.length})
                        </Button>
                      </span>
                    )}
                  </div>
                  {isOpen && p && (
                    <div className="grid grid-cols-2 gap-2 border-b border-[#EEF0F3] px-4 py-3 text-xs sm:grid-cols-4">
                      {/* 2026-12-19: pending release and overflow (waiting approval / approved from the pending release / paid). */}
                      {/* 2026-12-21: plus the Operations page figures (submitted / approved / overflow / rejected), same small boxes. */}
                      {([["Approved allowance", p.approved, "#102449"], ["Released (issued)", p.issued, "#2563EB"], ["Pending release", p.pendingRelease ?? 0, "#0D9488"], ["Cleared by bills", p.settled, "#059669"], ["Returned", p.returned, "#6B7280"], ["Balance to clear", p.outstanding, "#DC2626"], ["Overflow waiting", (p.overflow?.waiting ?? 0) + (p.overflow?.adjustPending ?? 0), "#B45309"], ["Released overflow", p.overflow?.paid ?? 0, "#047857", p.overflow?.payApproved ? `Approved, waiting release ${inr(p.overflow.payApproved)}` : undefined],
                        // 2026-12-24 (Stage E): CMD-approved petrol: paid from the allocation, and above it (petrol overflow).
                        ...(p.petrol && (p.petrol.within + p.petrol.adjust + p.petrol.pay) > 0 ? [["Petrol from allocation", p.petrol.within + p.petrol.adjust, "#7C3AED", p.petrol.adjust ? `Of it ${inr(p.petrol.adjust)} with the pending release` : "From cash in hand"], ["Petrol overflow", p.petrol.pay, "#DC2626", p.petrol.pay ? (p.petrol.paid >= p.petrol.pay ? "Paid to the person" : "Waiting CMD release") : undefined]] : []),
                        ...(p.summary ? [["Submitted bills", p.summary.submittedBillsAmount, "#B45309", `${p.summary.submittedBillsCount} bill${p.summary.submittedBillsCount === 1 ? "" : "s"}`], ["Approved amount", p.summary.approved.amount, "#16A34A", `${p.summary.approved.count} bill${p.summary.approved.count === 1 ? "" : "s"}`], ["Overflow amount", p.excessAmount ?? 0, "#DC2626", p.excessAmount == null ? "Not available" : undefined], ["Rejected amount", p.summary.rejected.amount, "#DC2626", `${p.summary.rejected.count} bill${p.summary.rejected.count === 1 ? "" : "s"}${p.summary.rejected.partCut?.amount ? ` · incl. part cut ${inr(p.summary.rejected.partCut.amount)}` : ""}`]] : [])] as [string, number, string, string?][]).map(([k, v, c, sub]) => (
                        <div key={k} className="rounded-xl bg-[#F4F7FC] px-3 py-2"><p className="text-[#6B7280]">{k}</p><p className="text-sm font-bold tabular-nums" style={{ color: c }}>{inr(v)}</p>{sub && <p className="text-[11px] text-[#6B7280]">{sub}</p>}</div>
                      ))}
                      {/* 2026-12-24: pending petrol in one line — cash in hand first, then pending release, the rest is to pay (preview; backend splits at CMD approval). */}
                      {(() => {
                        const pend = pRows.filter((r) => ["PENDING_VERIFICATION", "CORRECTION_REQUIRED", "INCOMPLETE_TRAVEL"].includes(r.status) || (r.status === "VERIFIED" && (r.approval?.stage === "HEAD" || r.approval?.stage === "CMD")))
                          .reduce((n, r) => n + (r.status === "VERIFIED" ? r.review?.verifiedAmount ?? r.totals.amount : r.totals.amount), 0);
                        if (pend <= 0) return null;
                        const cash = Math.min(pend, Math.max(0, p.outstanding));
                        const rel = Math.min(pend - cash, Math.max(0, p.pendingRelease ?? 0));
                        const pay = Math.max(0, pend - cash - rel);
                        return (
                          <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[#E9D5FF] bg-[#FAF5FF] px-3 py-2 text-sm">
                            <span className="font-semibold text-[#7C3AED]">Petrol claim</span>
                            <b className="tabular-nums text-navy">{inr(pend)}</b>
                            <span className="text-[#6B7280]">− Cash in hand</span><b className="tabular-nums text-[#059669]">{inr(cash)}</b>
                            {rel > 0 && <><span className="text-[#6B7280]">− Pending release</span><b className="tabular-nums text-[#0D9488]">{inr(rel)}</b></>}
                            <span className="text-[#6B7280]">=</span>
                            <b className="tabular-nums text-[#DC2626]">{inr(pay)} to pay</b>
                            <span className="text-[11px] text-[#6B7280]">(petrol overflow, paid after CMD release)</span>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  {isOpen && (
                    <div className="border-b border-[#EEF0F3] px-4 py-3">
                      <div className="inline-flex flex-wrap rounded-xl bg-[#F3F4F6] p-1" role="tablist" aria-label="Bills, breakdown, petrol claim or return amount">
                        {([
                          ["bills", `Bills (${bills.length})`, ReceiptIndianRupee, true],
                          ["breakdown", "Breakdown", FileText, true],
                          ["petrol", "Petrol Claim", Fuel, showPetrol],
                          ["returns", `Return Amount (${retCount})`, Undo2, retCount > 0],
                        ] as const).filter((t) => t[3]).map(([k, label, Icon]) => (
                          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setViews((m) => ({ ...m, [uid]: k }))}
                            className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold", view === k ? "bg-[#102449] text-white" : "text-[#374151] hover:bg-white")}>
                            <Icon className="size-4" aria-hidden />{label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {isOpen && view === "breakdown" && (
                    <div className="px-4 py-3">
                      {p ? <ClaimBreakdown allocation={p.approved} issued={p.issued} bills={bills} /> : <p className="text-sm text-[#6B7280]">Allowance details not loaded.</p>}
                    </div>
                  )}
                  {isOpen && view === "petrol" && <div className="px-4 py-3"><PetrolClaimsPanel projectId={projectId} personId={uid} approver={stage} money={p ? { cash: p.outstanding, pendingRelease: p.pendingRelease ?? 0 } : undefined} /></div>}
                  {isOpen && view === "returns" && <div className="px-4 py-3"><RecceReturnsPanel projectId={projectId} personId={uid} readOnly /></div>}
                  {isOpen && view === "bills" && !bills.length && <p className="px-4 py-4 text-sm text-[#6B7280]">{tab === "pending" ? "No bill of this person is waiting for you." : `No ${tab} bills of this person.`}</p>}
                  {isOpen && view === "bills" && <ul className="divide-y divide-[#EEF0F3]">
                    {bills.map((b) => (
                      <BillRow key={b.id} bill={b} canAct={canAct} ticked={!!ticked[b.id]}
                        onTick={(v) => setTicked((t) => ({ ...t, [b.id]: v }))}
                        onApprove={() => setApproving(b)} onReject={() => { setReason(""); setRejecting(b); }}
                        onOpen={(file) => setViewing({ billId: b.id, file })} />
                    ))}
                  </ul>}
                </section>
              );
            })}
          </div>
        )}

      {approving && (
        <ApproveAmountModal
          title="Approve this bill?"
          description={`${approving.billNo} · ${approving.user.name ?? "In-house staff"}`}
          claimed={approving.claimedAmount ?? approving.amount}
          current={approving.amount}
          confirmLabel={stage === "HEAD" ? "Approve & send to CMD" : "Approve & settle"}
          loading={decide.isPending}
          onClose={() => setApproving(null)}
          onConfirm={(amount, why) => doApprove(amount, why)}
        />
      )}
      <ConfirmDialog
        open={!!bulkList}
        onOpenChange={(o) => !o && !bulk.isPending && setBulkList(null)}
        title={`Approve ${bulkList?.length ?? 0} bill${bulkList?.length === 1 ? "" : "s"}?`}
        description={`${inr(sum(bulkList ?? []))} in all. ${stage === "HEAD" ? "They go to CMD." : "Each one settles into the person's suspense."}`}
        confirmLabel="Approve"
        loading={bulk.isPending}
        onConfirm={doBulk}
      />
      <Modal
        open={!!rejecting}
        onOpenChange={(o) => !o && !decide.isPending && setRejecting(null)}
        title="Reject bill"
        description={rejecting ? `${rejecting.billNo} · ${rejecting.user.name ?? "In-house staff"} · ${inr(rejecting.amount)}` : undefined}
        className="max-w-md"
        persistent
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={decide.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={doReject} loading={decide.isPending} disabled={!reasonOk}>Reject bill</Button>
          </>
        }
      >
        <label htmlFor="approver-bill-reason" className="text-sm font-medium text-[#111827]">Reason <span className="text-[#DC2626]">*</span></label>
        <Textarea id="approver-bill-reason" value={reason} maxLength={REASON_MAX} rows={4} onChange={(e) => setReason(e.target.value)}
          placeholder="Tell the in-house person what to fix (shown to them in the app)" className="mt-1.5" />
        <p className="mt-1 text-xs text-[#6B7280]">At least {REASON_MIN} characters · {reason.length}/{REASON_MAX}</p>
      </Modal>
      {viewing && <FileViewer billId={viewing.billId} file={viewing.file} fetcher={fetchApproverBillFile} onClose={() => setViewing(null)} />}
    </div>
  );
}

function BillRow({ bill, canAct, ticked, onTick, onApprove, onReject, onOpen }: {
  bill: ApproverBill; canAct: boolean; ticked: boolean;
  onTick: (v: boolean) => void; onApprove: () => void; onReject: () => void; onOpen: (f: BillFile) => void;
}) {
  const [history, setHistory] = useState(false);
  const rejBy = bill.rejection?.stage === "CMD" ? "CMD" : bill.rejection?.stage === "HEAD" ? "Operation Head" : "Operations";
  return (
    <li className="px-4 py-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        {canAct && (
          <div className="pt-1">
            <input type="checkbox" className="size-4 accent-[#16A34A]" checked={ticked} onChange={(e) => onTick(e.target.checked)} aria-label={`Select ${bill.billNo}`} />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-[#111827]">{bill.billNo}</b>
            <BillStatus bill={bill} />
            {bill.currentVersion > 1 && <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-semibold text-[#374151]">V{bill.currentVersion}</span>}
            <span className="text-xs text-[#6B7280]">Submitted {fmtAt(bill.submittedAt)}</span>
          </div>
          {bill.description ? <p className="whitespace-pre-wrap text-sm text-[#111827]">{bill.description}</p> : <p className="text-sm italic text-[#9CA3AF]">No description</p>}
          <FileChips bill={bill} files={[...bill.files, ...bill.voice]} onOpen={onOpen} />
          {bill.overflow && <OverflowTag o={bill.overflow} />}
          {bill.status !== "REJECTED" && <AmountCut claimed={bill.claimedAmount} approved={bill.amount} />}
          <p className="text-xs text-[#6B7280]">
            {bill.opsApproval && <>Operations: {bill.opsApproval.by ?? "-"} ({fmtAt(bill.opsApproval.at)})</>}
            {bill.headApproval && <> · Operation Head: {bill.headApproval.by ?? "-"} ({fmtAt(bill.headApproval.at)})</>}
            {bill.status === "SETTLED" && bill.approval && <> · CMD: {bill.approval.by ?? "-"} ({fmtAt(bill.approval.at)}) · settled</>}
          </p>
          {bill.status === "REJECTED" && bill.rejection && (
            <p className="rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318]">
              <b>Rejected by {rejBy}</b> ({bill.rejection.by ?? "-"}, {fmtAt(bill.rejection.at)}): <span className="whitespace-pre-wrap">{bill.rejection.reason}</span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-row items-center gap-2 md:flex-col md:items-end">
          <p className="text-right">
            {bill.claimedAmount != null && bill.claimedAmount > bill.amount && <s className="block text-sm tabular-nums text-[#9CA3AF]">{inr(bill.claimedAmount)}</s>}
            <span className="text-xl font-bold tabular-nums text-[#111827]">{inr(bill.amount)}</span>
          </p>
          {canAct && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="border-[#FDA29B] text-[#B42318] hover:bg-[#FEF3F2]" onClick={onReject}>
                <XCircle className="size-4" aria-hidden />Reject
              </Button>
              <Button size="sm" className="bg-[#16A34A] text-white hover:bg-[#15803D]" onClick={onApprove}>
                <CheckCircle2 className="size-4" aria-hidden />Approve
              </Button>
            </div>
          )}
        </div>
      </div>
      <button type="button" onClick={() => setHistory((h) => !h)} className={cn("mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB]", canAct && "ml-7")} aria-expanded={history}>
        <History className="size-3.5" aria-hidden />History ({bill.versions.length} version{bill.versions.length === 1 ? "" : "s"})
        <ChevronDown className={cn("size-3.5 transition-transform", history && "rotate-180")} aria-hidden />
      </button>
      {history && <BillHistory bill={bill} onOpen={onOpen} />}
    </li>
  );
}
