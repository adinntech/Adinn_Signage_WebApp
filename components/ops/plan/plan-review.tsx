"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, RefreshCw, ArrowRight, Building2, CheckCircle2, ChevronDown, ChevronUp, ClipboardList, Clock, Eye, History, Info, Layers, MapPinned, Send, ShieldAlert, Smartphone, ThumbsDown, ThumbsUp, Truck, Users, Wallet, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TabPanel, Tabs, type TabDef } from "@/components/ui/tabs";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { useAssignPlan, useClientDecision, useDecidePlan, useSubmitPlan, type CostView, type PlanLeg } from "@/lib/api/costing";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { VendorLogins } from "@/components/vendors/vendor-logins";
import { inr } from "./leg-card";
import { LoginAssign } from "./login-assign";
import { useApproval, useInhouseWorkload } from "@/lib/api/planApproval";
import { useApprovalPolicy } from "@/lib/api/inhouseApproval";
import { usePlanShops } from "@/lib/api/costing";
import { ApprovalVersions } from "./approval-versions";
import { InhousePeople, toInhouse, type PeoplePick } from "./inhouse-people";
import { AreaShopsModal, AssigneeModal } from "./area-detail-modal";
import { ReassignPanel, rejectedFixes } from "./reassign-panel";
import { SectionHead } from "./section-head";

const who = (l: PlanLeg) => (l.channel === "IN_HOUSE" ? "In-house team" : l.channel === "VENDOR" ? (l.vendorName ?? "Vendor") : null);

function Banner({ tone, icon: Icon, title, children, action }: { tone: "ok" | "warn" | "bad" | "info"; icon: typeof CheckCircle2; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const c = { ok: "border-[#bbf0d3] bg-[#e7f9ef] text-finance", warn: "border-[#fcd5a8] bg-[#fff7ed] text-approval", bad: "border-[#f5c2c2] bg-[#fdecec] text-loss", info: "border-[#cfe0ff] bg-[#eef4ff] text-royal" }[tone];
  return (
    <div role="status" className={cn("flex items-center gap-3.5 rounded-2xl border px-4 py-3", c)}>
      <Icon className="size-8 shrink-0" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0 flex-1"><p className="text-[15px] font-bold">{title}</p>{children && <div className="text-[13px] text-foreground/80">{children}</div>}</div>
      {action}
    </div>
  );
}

const STAT_TONE = { royal: "bg-[#eef4ff] text-royal", navy: "bg-[#F4F7FC] text-navy", finance: "bg-[#e7f9ef] text-finance", approval: "bg-[#fff0e0] text-approval", loss: "bg-[#fdecec] text-loss" } as const;

/** Compact neutral KPI card: small tinted icon, label, number and an in-house / vendor split. */
function Stat({ icon: Icon, tone, value, label, split }: { icon: typeof CheckCircle2; tone: keyof typeof STAT_TONE; value: React.ReactNode; label: string; split?: [number, number] }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-soft">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", STAT_TONE[tone])}><Icon className="size-[18px]" aria-hidden /></span>
      {/* 2026-12-26: the allocation cards (with an in-house / vendor split) read larger; the Plan cost card stays as it was. */}
      <div className={cn("min-w-0", split && "flex-1")}>
        <p className={cn("truncate", split ? "text-sm font-medium text-[#374151]" : "text-xs text-muted-foreground")}>{label}</p>
        <p className={cn("truncate font-bold leading-tight tabular-nums text-navy", split ? "text-2xl" : "text-xl")}>{value}</p>
        {split && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border pt-1.5 text-[13px] font-medium text-[#374151]">
            <span className="inline-flex items-center gap-1"><Users className="size-3.5 text-recce" aria-hidden />In-house: <b className="font-bold tabular-nums text-navy">{split[0]}</b></span>
            <span className="text-[#9CA3AF]" aria-hidden>|</span>
            <span className="inline-flex items-center gap-1"><Truck className="size-3.5 text-vendor" aria-hidden />Vendor: <b className="font-bold tabular-nums text-navy">{split[1]}</b></span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Step 3: the final plan as one table (which district goes to whom, at what cost), then submit → approve → assign. */
export function PlanReview({ projectId, view, dirty, closed }: { projectId: string; view: CostView; dirty: boolean; closed: boolean }) {
  const toast = useToast();
  const { can } = useAuth();
  const submit = useSubmitPlan(projectId);
  const decide = useDecidePlan(projectId);
  const assign = useAssignPlan(projectId);
  const client = useClientDecision(projectId);
  const [why, setWhy] = useState("");
  const [whyErr, setWhyErr] = useState<string>();
  const [deciding, setDeciding] = useState<boolean | null>(null);
  const [remark, setRemark] = useState("");
  const [clientNo, setClientNo] = useState(false);
  const [lossWhy, setLossWhy] = useState("");
  const [tab, setTab] = useState("plan");
  const [planOpen, setPlanOpen] = useState(true);
  const [viewLeg, setViewLeg] = useState<PlanLeg | null>(null);
  const [whoLeg, setWhoLeg] = useState<PlanLeg | null>(null);
  const [noLogin, setNoLogin] = useState<{ id: string; name: string; email: string | null; mobile: string | null }[]>([]);

  const { plan, totals } = view;
  const legs = plan.legs;
  const open = legs.filter((l) => !l.channel);
  // Operation Head approval (2026-12-09): every send is a version; older plans keep the Finance special approval below.
  const head = plan.approvalFlow === "HEAD";
  const approval = useApproval(projectId, legs.length > 0);
  const latest = approval.data?.versions[0];
  const hasInhouse = legs.some((l) => l.channel === "IN_HOUSE");
  // Needed for the in-house split and for the shop list behind each name in "Approval & versions".
  const shops = usePlanShops(projectId, legs.length > 0);
  // Some lines of the latest version were rejected: Operations reassigns only those, even while other lines still wait.
  const fixing = head && latest?.status === "OPEN" && latest.items.some((i) => i.status === "REJECTED" && !i.givenTo);
  const staff = useInhouseWorkload(projectId, !!(hasInhouse || fixing)).data;
  const [people, setPeople] = useState<PeoplePick>({});
  // 2026-12-15: first release per in-house row (rupees as typed; empty = the whole amount). Key: area:person:added-from.
  const [release, setRelease] = useState<Record<string, string>>({});
  const relKey = (r: { legKey: string; userId: string; fromKey?: string | undefined }) => `${r.legKey}:${r.userId}:${r.fromKey ?? ""}`;
  const [seeded, setSeeded] = useState(0);
  // After a rejection, start from the people of the last version (Operations changes only what was rejected).
  useEffect(() => {
    if (!latest || seeded === latest.versionNo) return;
    setSeeded(latest.versionNo);
    const init: PeoplePick = {};
    // A rejected share given to a vendor as a new area (splitFrom) is no longer this person's.
    // 2026-12-15: a share the Head gave to another person is theirs now; a merged line goes back as its two parts and an
    // add-on line as an added share, so sending again keeps them as they are.
    for (const i of latest.items) {
      if (i.kind !== "IN_HOUSE" || !i.employee || i.givenTo || legs.some((l) => l.splitFrom === i.key)) continue;
      const rows = (init[i.legKey] ??= []);
      const extra = i.parts?.find((p) => p.kind === "EXTRA");
      const own = i.parts?.find((p) => p.kind === "ORIGINAL");
      if (extra && own && extra.fromKey) rows.push({ userId: i.employee, siteIds: own.siteIds }, { userId: i.employee, siteIds: extra.siteIds, fromKey: extra.fromKey });
      else if (i.addOnTo && i.addOnFrom) rows.push({ userId: i.employee, siteIds: i.siteIds, fromKey: i.addOnFrom });
      else rows.push({ userId: i.employee, siteIds: i.siteIds });
    }
    for (const k of Object.keys(init)) if (init[k]!.length === 1) init[k] = [{ userId: init[k]![0]!.userId, siteIds: [] }];
    setPeople(init);
    // The first releases sent last time (kept when sent again).
    const rel: Record<string, string> = {};
    const put = (k: string, r?: number | null, amount?: number) => { if (r != null && amount != null && r < amount) rel[k] = String(r); };
    for (const i of latest.items) {
      if (i.kind !== "IN_HOUSE" || !i.employee || i.givenTo) continue;
      const own = i.parts?.find((p) => p.kind === "ORIGINAL");
      const extra = i.parts?.find((p) => p.kind === "EXTRA");
      if (own && extra) { put(`${i.legKey}:${i.employee}:`, own.releaseAmount, own.amount); put(`${i.legKey}:${i.employee}:${extra.fromKey ?? ""}`, extra.releaseAmount, extra.amount); }
      else put(`${i.legKey}:${i.employee}:${i.addOnTo ? i.addOnFrom ?? "" : ""}`, i.releaseAmount, i.amount);
    }
    setRelease(rel);
  }, [latest, seeded, legs]);
  const inhouse = toInhouse(legs, people, shops.data);
  // The amount of each in-house row as last sent (when the same person / shops), to show next to its first release.
  const knownAmount = (r: { legKey: string; userId: string; siteIds?: string[]; fromKey?: string }) => {
    if (!latest) return null;
    if (r.fromKey) {
      const add = latest.items.find((i) => i.addOnFrom === r.fromKey && i.employee === r.userId);
      const merged = latest.items.find((i) => i.employee === r.userId && i.parts?.some((p) => p.kind === "EXTRA" && p.fromKey === r.fromKey));
      return add?.amount ?? merged?.parts?.find((p) => p.kind === "EXTRA")?.amount ?? latest.items.find((i) => i.key === r.fromKey)?.amount ?? null;
    }
    const line = latest.items.find((i) => i.kind === "IN_HOUSE" && i.legKey === r.legKey && i.employee === r.userId && !i.addOnTo);
    if (!line) return null;
    const own = line.parts?.find((p) => p.kind === "ORIGINAL");
    if (own) return own.amount;
    return !r.siteIds || r.siteIds.length === line.shops ? line.amount : null;
  };
  const relNum = (k: string) => { const n = Number(release[k]); return release[k]?.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined; };
  const relRows = inhouse.body ?? [];
  // 2026-12-16: the release is less than the total; Admin may give the release to the Operation Head (then not typed here).
  const policy = useApprovalPolicy();
  const headRelease = policy.data?.releaseBy === "HEAD";
  const relBad = headRelease ? undefined : relRows.find((r) => { const k = relKey(r); const t = knownAmount(r); const n = relNum(k); return !!release[k]?.trim() && (n == null || (t != null && n >= t)); });
  // Split in-house areas of the latest sent version: their lines are costed person by person.
  const splitOf = (l: PlanLeg) => (head && latest && l.channel === "IN_HOUSE" ? latest.items.filter((i) => i.legKey === l.key && i.kind === "IN_HOUSE") : []);
  const shownTotal = Math.round(legs.reduce((a, l) => { const p = splitOf(l); return a + (p.length > 1 ? p.reduce((s, i) => s + i.amount, 0) : l.channel === "IN_HOUSE" ? l.calc.inHouse.total : l.channel === "VENDOR" ? l.calc.vendor.total : 0); }, 0) * 100) / 100;
  const staffName = (id: string) => staff?.find((s) => s.id === id)?.name ?? "Person";
  const unfixed = fixing ? rejectedFixes(latest, legs, people, staffName).filter((f) => !f.now) : [];
  const canPlan = can("sites:write") && !closed;
  // Assigning stays open after the client accepts the cost: acceptance only locks editing of the plan.
  const canAssign = can("sites:write") && !closed;
  const canDecide = !head && can("finance:manage") && plan.status === "APPROVAL_PENDING";
  const ready = legs.length > 0 && open.length === 0 && !dirty;
  const submitted = ["APPROVAL_PENDING", "APPROVED", "CONFIRMED", "ASSIGNED"].includes(plan.status);
  const mayAssign = head ? plan.status !== "DRAFT" && plan.status !== "ASSIGNED" && (latest?.totals.approved ?? 0) > 0 : ["APPROVED", "CONFIRMED"].includes(plan.status);

  const doSubmit = () => {
    setWhyErr(undefined);
    if (!inhouse.body) return toast(inhouse.problem ?? "Choose the in-house people", "error");
    if (relBad) return toast("The first release must be more than 0 and less than the total, or leave it empty for the whole amount", "error");
    submit.mutate({ justification: why.trim() || undefined, inhouse: inhouse.body.map((r) => ({ ...r, ...(relNum(relKey(r)) != null ? { release: relNum(relKey(r))! } : {}) })) }, {
      onSuccess: () => { toast("Sent to the Operation Head for approval"); setWhy(""); },
      onError: (e) => { const fe = fieldErrorsOf(e); if (fe.justification) setWhyErr(fe.justification); else toast(errorMessage(e), "error"); },
    });
  };

  const showLogins = plan.status === "ASSIGNED" || (head && !!plan.assignedAt);
  const versions = head && approval.data && approval.data.versions.length > 0 ? approval.data : null;
  const shopMap = new Map((shops.data ?? []).map((s) => [s.id, s]));
  const peopleCount = latest?.items.filter((i) => i.kind === "IN_HOUSE").length ?? 0;
  // Allocation lines: one per in-house person, one per vendor area. From the sent version, else from the draft choice.
  const lines = latest ? latest.items : [];
  const split = (f: (i: { kind: string; status?: string }) => boolean): [number, number] => [lines.filter((i) => i.kind === "IN_HOUSE" && f(i)).length, lines.filter((i) => i.kind === "VENDOR" && f(i)).length];
  const alloc: [number, number] = latest ? split(() => true) : [legs.filter((l) => l.channel === "IN_HOUSE").reduce((a, l) => a + Math.max(1, people[l.key]?.length ?? 0), 0), legs.filter((l) => l.channel === "VENDOR").length];
  const approvedN = split((i) => i.status === "APPROVED");
  const waitingN = split((i) => i.status === "PENDING_HEAD" || i.status === "PENDING_CMD");
  const rejectedN = split((i) => i.status === "REJECTED");
  const sum = (p: [number, number]) => p[0] + p[1];
  // Sections of this step as tabs (2026-12-10): same content and buttons as before, only grouped.
  const tabs: TabDef[] = [
    { key: "plan", label: "Plan", icon: ClipboardList, count: unfixed.length ? `${unfixed.length} to fix` : legs.length },
    ...(versions ? [{ key: "versions", label: "Approval & versions", icon: History, count: `V${versions.versions[0]!.versionNo}` }] : []),
    ...(versions && peopleCount ? [{ key: "people", label: "In-house people", icon: Users, count: peopleCount }] : []),
    ...(showLogins ? [{ key: "logins", label: "Mobile login", icon: Smartphone }] : []),
  ];
  const active = tabs.some((t) => t.key === tab) ? tab : "plan";
  // Switching tab while scrolled down: bring the new tab's top into view (the tab bar stays stuck under the header).
  const changeTab = (k: string) => {
    setTab(k);
    const a = document.getElementById("plan-tabs-anchor");
    const head = parseFloat(getComputedStyle(a?.parentElement ?? document.body).getPropertyValue("--ops-head")) || 0;
    if (a && a.getBoundingClientRect().top < head) requestAnimationFrame(() => a.scrollIntoView({ block: "start" }));
  };
  // Banner "Reassign": open the Plan tab and bring the rejected areas into view.
  const goReassign = () => { setTab("plan"); setTimeout(() => document.getElementById("rejected-areas")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); };
  const th = "px-4 py-2.5";
  const td = "px-4 py-3";

  return (
    <div className="space-y-4">
      {legs.length === 0 ? (
        <Banner tone="info" icon={Clock} title="No plan yet">Create the areas in step 1, then compare and choose in step 2.</Banner>
      ) : (
        <>
          {plan.status !== "DRAFT" && plan.newSlotPending && <Banner tone="info" icon={Clock} title="New shop slot ready to send">The new slot areas are saved. Send them for approval below; the lines already sent stay with the Operation Head.</Banner>}
          {plan.status === "DRAFT" && <Banner tone="info" icon={Clock} title="Draft">{open.length ? `Still to choose: ${open.map((l) => l.name).join(", ")}.` : dirty ? "Save your changes in step 2 first." : "Every area is chosen. Submit the plan below."}</Banner>}
          {head && plan.status === "APPROVAL_PENDING" && <Banner tone="warn" icon={ShieldAlert} title={`Waiting for approval${latest ? ` · V${latest.versionNo}` : ""}`}>{latest ? `${latest.totals.approved} approved · ${latest.totals.pending} waiting for the Operation Head / CMD${latest.totals.rejected ? ` · ${latest.totals.rejected} rejected (reassign below, no need to go back)` : ""}. Each area goes to the recce phones by itself once all its lines are finally approved.` : ""}</Banner>}
          {head && plan.status === "REJECTED" && <Banner tone="bad" icon={AlertCircle} title="Some allocations were rejected" action={fixing && canPlan ? <Button size="sm" variant="outline" className="shrink-0 border-[#f5c2c2] bg-white text-loss hover:bg-[#fdecec] hover:text-loss" onClick={goReassign}><RefreshCw className="size-4" aria-hidden /> Reassign</Button> : undefined}>See the reason below. Use "Reassign" to give those areas to another person or vendor, then send again; approved areas stay approved.</Banner>}
          {head && plan.status === "APPROVED" && <Banner tone="ok" icon={ThumbsUp} title="Approved">The shops are sent to the approved person or vendor on the mobile app automatically. Use the buttons below only if something did not go out (for example a vendor without a mobile login).</Banner>}
          {!head && plan.status === "APPROVAL_PENDING" && <Banner tone="warn" icon={ShieldAlert} title="Waiting for admin's special approval">{plan.justification ? `Reason given: ${plan.justification}` : ""}</Banner>}
          {!head && plan.status === "REJECTED" && <Banner tone="bad" icon={XCircle} title="Special approval rejected">{plan.reviewRemark ?? ""} Change the plan in step 2 and submit it again.</Banner>}
          {!head && plan.status === "APPROVED" && <Banner tone="ok" icon={ThumbsUp} title="Special approval granted">{plan.reviewRemark ?? ""}{plan.reviewedAt ? ` · ${formatDate(plan.reviewedAt)}` : ""} Now assign the shops.</Banner>}
          {plan.status === "CONFIRMED" && <Banner tone="ok" icon={CheckCircle2} title="Plan confirmed: within all limits">Assign the shops to put it into action.</Banner>}
          {plan.status === "ASSIGNED" && <Banner tone="ok" icon={Truck} title="Shops assigned">{plan.assignedAt ? `On ${formatDate(plan.assignedAt)}. ` : ""}Each district&apos;s shops now belong to the in-house team or vendor shown below.</Banner>}

          <div className={cn("grid grid-cols-2 gap-3", head ? "md:grid-cols-3 xl:grid-cols-5" : "md:grid-cols-2")}>
            <Stat tone="royal" icon={Wallet} label="Plan cost" value={`₹${Math.round(shownTotal).toLocaleString("en-IN")}`} />
            <Stat tone="navy" icon={Layers} label="Total allocations" value={sum(alloc)} split={alloc} />
            {head && <Stat tone="finance" icon={CheckCircle2} label="Approved" value={sum(approvedN)} split={approvedN} />}
            {head && <Stat tone="approval" icon={Clock} label="Waiting" value={sum(waitingN)} split={waitingN} />}
            {head && <Stat tone="loss" icon={XCircle} label="Rejected" value={sum(rejectedN)} split={rejectedN} />}
          </div>

          {tabs.length > 1 && <div id="plan-tabs-anchor" className="scroll-mt-[var(--ops-head,0px)]" aria-hidden />}
          {tabs.length > 1 && <div className="sticky top-[var(--ops-head,0px)] z-30 border-b border-border bg-surface"><Tabs tabs={tabs} value={active} onChange={changeTab} label="Allocate shops sections" className="gap-0 px-0 pt-0 [&>button]:px-5 [&>button]:py-3 [&>button]:text-[15px] [&>button]:font-semibold [&>button+button]:before:absolute [&>button+button]:before:left-0 [&>button+button]:before:top-1/2 [&>button+button]:before:h-6 [&>button+button]:before:-translate-y-1/2 [&>button+button]:before:border-l [&>button+button]:before:border-border [&>button>span:not(.absolute)]:bg-[#eef4ff] [&>button>span:not(.absolute)]:px-2 [&>button>span:not(.absolute)]:font-semibold [&>button>span:not(.absolute)]:text-royal [&>button>span.absolute]:inset-x-0 [&>button>span.absolute]:h-[3px]" /></div>}
        </>
      )}

      <TabPanel k={active} className="space-y-4">
      {active === "plan" && (<>
      {legs.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <SectionHead icon={MapPinned} title="Final plan: who does which district" sub={`${legs.length} area${legs.length === 1 ? "" : "s"} · ${totals.shops} shops · ${totals.inHouseShops} in-house · ${totals.vendorShops} vendor`} className={cn(planOpen && "border-b border-border")}
            right={<button type="button" onClick={() => setPlanOpen((o) => !o)} aria-expanded={planOpen} aria-label={planOpen ? "Hide the final plan" : "Show the final plan"} className="grid size-9 place-items-center rounded-lg text-navy hover:bg-[#F4F7FC]">{planOpen ? <ChevronUp className="size-5" aria-hidden /> : <ChevronDown className="size-5" aria-hidden />}</button>} />
          {planOpen && <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="bg-[#eef4ff] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
                <tr><th className={th}>District / Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Distance</th><th className={th}>Recce by</th><th className={th}>Assigned to</th><th className={cn(th, "text-right")}>Days / nights</th><th className={cn(th, "text-right")}>Cost</th><th className={cn(th, "text-right")}>Per shop</th>{!head && <th className={th}>Check</th>}<th className={cn(th, "w-16 text-center")}>Action</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {legs.map((l) => {
                  const ch = l.channel;
                  // A split in-house area that was sent: each person has their own trip, so the area shows the sum of their lines.
                  const persons = splitOf(l);
                  const cost = persons.length > 1 ? persons.reduce((a, i) => a + i.amount, 0) : ch === "IN_HOUSE" ? l.calc.inHouse.total : ch === "VENDOR" ? l.calc.vendor.total : null;
                  const per = persons.length > 1 ? (l.shops ? cost! / l.shops : null) : ch === "IN_HOUSE" ? l.calc.inHouse.perShop : ch === "VENDOR" ? l.calc.vendor.perShop : null;
                  const flag = ch ? l.calc.needsApproval[ch] : false;
                  return (
                    <tr key={l.key} className="align-top transition-colors hover:bg-[#F8FAFC]">
                      <td className={cn(td, "text-sm font-bold text-navy")}>{(() => {
                        // 2026-12-21: an extra-shops slot area gets its own badge, so a new slot stands out from the first list.
                        const m = / · Slot (\d+)$/.exec(l.name);
                        const n = l.slot && l.slot > 1 ? l.slot : m ? Number(m[1]) : null;
                        if (!n) return l.name;
                        return (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            {m ? l.name.slice(0, m.index) : l.name}
                            <span className="rounded-full border border-planning/40 bg-planning/10 px-2 py-0.5 text-xs font-bold text-planning">Slot {n} · New shops</span>
                          </span>
                        );
                      })()}</td>
                      <td className={cn(td, "text-right font-semibold tabular-nums")}>{l.shops}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{l.distanceKm ? `${l.distanceKm} km` : "–"}</td>
                      <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{l.deadline ? formatDate(l.deadline) : "–"}</td>
                      <td className={td}>{ch ? <button type="button" onClick={() => setWhoLeg(l)} title="See the allocation" className={cn("inline-flex max-w-[300px] hover:underline items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold", ch === "IN_HOUSE" ? "bg-[#e7f9ef] text-finance" : "bg-[#eef4ff] text-royal")}>{ch === "IN_HOUSE" ? <Users className="size-3.5 shrink-0" aria-hidden /> : <Building2 className="size-3.5 shrink-0" aria-hidden />}<span className="min-w-0 truncate whitespace-nowrap" title={who(l) ?? undefined}>{who(l)}{persons.length > 1 ? ` · ${persons.length} people` : ""}</span></button> : <Badge tone="warning" dot>Not chosen</Badge>}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{persons.length > 1 ? <span className="text-xs text-muted-foreground">per person</span> : ch === "IN_HOUSE" ? `${l.calc.inHouse.days} / ${l.calc.inHouse.nights}` : "–"}</td>
                      <td className={cn(td, "text-right font-bold tabular-nums text-navy")}>{cost != null ? inr(cost) : "–"}</td>
                      <td className={cn(td, "text-right tabular-nums text-muted-foreground")}>{per != null ? inr(per) : "–"}</td>
                      {/* Operation Head flow has no amount limit: every line is approved, so the old limit check is shown only for older plans. */}
                      {!head && <td className={td}>{!ch ? <span className="text-xs text-muted-foreground">–</span> : flag ? <Badge tone="warning"><AlertTriangle className="size-3" aria-hidden />Needs approval</Badge> : <Badge tone="success">Within limit</Badge>}</td>}
                      <td className={cn(td, "py-2 text-center")}><button type="button" onClick={() => setViewLeg(l)} aria-label={`View shops of ${l.name}`} title="View shops" className="inline-grid size-8 place-items-center rounded-lg text-royal hover:bg-[#eef4ff]"><Eye className="size-4" aria-hidden /></button></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-border bg-[#dfe9ff] text-sm font-bold text-navy">
                <tr><td className={cn(th, "text-base")}>Total</td><td className={cn(th, "text-right tabular-nums")}>{totals.shops}</td><td colSpan={3} className={cn(th, "text-xs font-normal text-muted-foreground")}>{totals.inHouseShops} in-house · {totals.vendorShops} vendor</td><td /><td className={cn(th, "text-right tabular-nums")}>{inr(shownTotal)}</td><td className={cn(th, "text-right tabular-nums")}>{totals.shops ? inr(Math.round((shownTotal / totals.shops) * 100) / 100) : "–"}</td>{!head && <td />}<td /></tr>
              </tfoot>
            </table>
          </div>
          <p className="m-3 flex items-start gap-2.5 rounded-xl bg-[#F4F7FC] px-3 py-2.5 text-xs text-foreground/80">
            <Info className="size-5 shrink-0 text-royal" aria-hidden />
            <span>{legs.filter((l) => l.channel).map((l) => `${l.shops} ${l.name} → ${who(l)}`).join("  ·  ") || "Choose in-house or a vendor for every district."}
            {totals.chosenLegs === legs.length && view.totals.recommendedTotal < totals.chosenTotal ? `  ·  Cheapest mix would be ${inr(view.totals.recommendedTotal)}` : ""}</span>
          </p>
          </>}
        </section>
      )}

      {legs.length > 0 && canPlan && (fixing || plan.newSlotPending || ["DRAFT", "REJECTED"].includes(plan.status)) && (
        <section className="space-y-4">
          {fixing && latest ? <div id="rejected-areas" className="scroll-mt-28"><ReassignPanel projectId={projectId} legs={legs} latest={latest} people={people} onPeople={setPeople} staff={staff} /></div> : <InhousePeople projectId={projectId} legs={legs} value={people} onChange={setPeople} />}
          <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
            <SectionHead icon={Send} tone="approval" title="Send for approval" sub={`Every in-house person and vendor area goes to the Operation Head${approval.data?.policy.mode === "HEAD_CMD" ? ", then to CMD" : ""}. Nothing reaches the phone before it is approved.`} className="border-b border-border" />
            <div className="space-y-3 px-4 pb-3 pt-4">
              {relRows.length > 0 && !headRelease && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <p className="border-b border-border bg-[#F8FAFC] px-3 py-2 text-xs text-muted-foreground"><strong className="text-navy">First release (in-house):</strong> the amount to give first. The balance is released after the bills of this first part are approved. Leave empty to give the whole amount at once.</p>
                  <table className="w-full text-[13px]">
                    <thead className="bg-[#EEF3FB] text-left text-xs text-navy"><tr><th className="px-3 py-2">Person</th><th className="px-3 py-2">Area</th><th className="px-3 py-2 text-right">Shops</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2">First release (₹)</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {relRows.map((r) => {
                        const k = relKey(r);
                        const total = knownAmount(r);
                        const leg = legs.find((l) => l.key === r.legKey);
                        const n = relNum(k);
                        return (
                          <tr key={k}>
                            <td className="px-3 py-2 font-medium text-navy">{staffName(r.userId)}{r.fromKey && <Badge tone="info" className="ml-1.5">added share</Badge>}</td>
                            <td className="px-3 py-2">{leg?.name ?? r.legKey}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{r.siteIds?.length ?? leg?.shops ?? "-"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{total != null ? inr(total) : <span className="text-xs text-muted-foreground">worked out on send</span>}</td>
                            <td className="px-3 py-2">
                              <Input aria-label={`First release for ${staffName(r.userId)}`} inputMode="decimal" className="h-9 w-36" placeholder="Whole amount" value={release[k] ?? ""} onChange={(e) => setRelease((x) => ({ ...x, [k]: e.target.value.replace(/[^\d.]/g, "") }))} />
                              {n != null && total != null && n < total && <span className="mt-0.5 block text-[11px] text-approval">Balance {inr(Math.round((total - n) * 100) / 100)} after bills</span>}
                              {n != null && total != null && n >= total && <span className="mt-0.5 block text-[11px] text-loss">Must be less than the total {inr(total)}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Field label="Note for the Operation Head (optional)" htmlFor="plan-why" error={whyErr}><Textarea id="plan-why" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Only this vendor covers Coimbatore" /></Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4">
              <p className={cn("flex items-center gap-1.5 text-xs", unfixed.length || !ready ? "font-medium text-approval" : "text-muted-foreground")}>{unfixed.length || !ready ? <AlertTriangle className="size-3.5 shrink-0" aria-hidden /> : <CheckCircle2 className="size-3.5 shrink-0 text-finance" aria-hidden />}{!ready ? (dirty ? "Save your changes in step 2 first." : "Choose in-house or a vendor for every district first.") : unfixed.length ? <span>Reassign the rejected area{unfixed.length > 1 ? "s" : ""} first: <strong>{unfixed.map((f) => f.item.legName ?? f.item.legKey).join(", ")}</strong></span> : inhouse.problem ?? "Everything is chosen and saved."}</p>
              <div className="flex flex-wrap gap-2">
                <Button className="bg-navy hover:bg-navy/90" disabled={!ready || !inhouse.body || unfixed.length > 0} loading={submit.isPending} onClick={doSubmit}><Send className="size-4" aria-hidden /> Send for Approval</Button>
              </div>
            </div>
          </div>
        </section>
      )}

      {canDecide && (
        <div className="sticky bottom-16 z-20 flex flex-wrap gap-2 rounded-2xl border border-[#fcd5a8] bg-[#fff7ed] p-4">
          <p className="mr-auto self-center text-sm font-semibold text-approval">Your decision</p>
          <Button className="bg-finance hover:bg-finance/90" onClick={() => { setRemark(""); setDeciding(true); }}><ThumbsUp className="size-4" aria-hidden /> Approve</Button>
          <Button variant="outline" className="text-loss" onClick={() => { setRemark(""); setDeciding(false); }}><ThumbsDown className="size-4" aria-hidden /> Reject</Button>
        </div>
      )}

      {canAssign && mayAssign && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#bbf0d3] bg-[#e7f9ef] px-4 py-3.5">
          <CheckCircle2 className="size-9 shrink-0 text-finance" strokeWidth={1.75} aria-hidden />
          <p className="min-w-0 flex-1 text-[13px] text-foreground/80"><strong className="block text-base text-finance">{head ? "Approved areas go out automatically." : "Final review done."}</strong> {head ? "Use this only if an approved area did not reach the phone; it gives only approved areas, the others wait." : <>Assigning gives every district&apos;s shops to the team or vendor above.</>}</p>
          <Button className="bg-navy hover:bg-navy/90" loading={assign.isPending} onClick={() => assign.mutate(undefined, { onSuccess: (r) => { toast(`${r.assigned} shop(s) assigned${r.skipped.length ? `; not matched: ${r.skipped.join(", ")}` : ""}${r.stage === "IN_PROGRESS" ? ". Project is now in progress" : ""}`); setNoLogin(r.vendorsWithoutLogin); }, onError: (e) => toast(errorMessage(e), "error") })}><CheckCircle2 className="size-4" aria-hidden /> Confirm &amp; assign shops</Button>
        </div>
      )}

      {submitted && view.clientCost && (
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <SectionHead icon={Truck} title="Cost shown to the client" className="border-b border-border" />
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            <div className="rounded-xl bg-[#F4F7FC] px-4 py-3"><p className="text-xs text-muted-foreground">Total</p><p className="text-xl font-bold text-navy">{inr(view.clientCost.total)}</p></div>
            <div className="rounded-xl bg-[#F4F7FC] px-4 py-3"><p className="text-xs text-muted-foreground">Per shop</p><p className="text-xl font-bold text-navy">{inr(view.clientCost.perShop)}</p></div>
            <div className="rounded-xl bg-[#F4F7FC] px-4 py-3"><p className="text-xs text-muted-foreground">Per sq.ft ({view.totalSqft} sq.ft)</p><p className="text-xl font-bold text-navy">{view.clientCost.perSqft != null ? inr(view.clientCost.perSqft) : "Add measurements"}</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
            <span className="text-sm font-medium text-navy">Client decision:</span>
            <Badge dot tone={plan.clientDecision === "ACCEPTED" ? "success" : plan.clientDecision === "REJECTED" ? "danger" : "neutral"}>{plan.clientDecision === "PENDING" ? "Waiting" : plan.clientDecision === "ACCEPTED" ? "Accepted" : "Rejected"}</Badge>
            {plan.clientRemark && <span className="text-xs text-muted-foreground">{plan.clientRemark}</span>}
            {can("sites:write") && !closed && plan.clientDecision === "PENDING" && (
              <div className="ml-auto flex gap-2">
                <Button size="sm" className="bg-finance hover:bg-finance/90" onClick={() => client.mutate({ decision: "ACCEPTED" }, { onSuccess: () => toast("Client accepted the cost"), onError: (e) => toast(errorMessage(e), "error") })}>Client accepted</Button>
                <Button size="sm" variant="outline" className="text-loss" onClick={() => { setLossWhy(""); setClientNo(true); }}>Client rejected</Button>
              </div>
            )}
          </div>
        </section>
      )}
      </>)}

      {active === "versions" && versions && <ApprovalVersions view={versions} staff={staff} shops={shopMap} part="table" chipsOnly />}
      {active === "people" && versions && <ApprovalVersions view={versions} staff={staff} shops={shopMap} part="people" chipsOnly />}
      {active === "logins" && showLogins && (<>
        <LoginAssign projectId={projectId} canEdit={can("sites:write") && !closed} />
        {plan.status === "ASSIGNED" && <Button asChild variant="outline"><Link href={`/operations/allocation/${projectId}`}>See the allocation <ArrowRight className="size-4" aria-hidden /></Link></Button>}
      </>)}
      </TabPanel>

      <AreaShopsModal leg={viewLeg} shops={shops.data} onClose={() => setViewLeg(null)} />
      <AssigneeModal leg={whoLeg} items={latest?.items ?? []} shops={shops.data} onClose={() => setWhoLeg(null)} />

      <Modal
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={deciding ? "Approve the plan" : "Reject the plan"}
        className="max-w-md"
        footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDeciding(null)}>Back</Button><Button className="bg-royal hover:bg-royal/90" loading={decide.isPending} disabled={!deciding && remark.trim().length < 3} onClick={() => decide.mutate({ approve: !!deciding, remark: remark.trim() || undefined }, { onSuccess: () => { toast(deciding ? "Approved" : "Rejected"); setDeciding(null); }, onError: (e) => toast(errorMessage(e), "error") })}>{deciding ? "Approve" : "Reject"}</Button></div>}
      >
        <Field label={deciding ? "Remark (optional)" : "Reason"} htmlFor="plan-remark" required={!deciding}><Textarea id="plan-remark" rows={3} value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
      </Modal>

      <Modal
        open={clientNo}
        onOpenChange={setClientNo}
        title="Client rejected the cost"
        description="The project moves to LOSS with this reason and becomes read-only."
        className="max-w-md"
        footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setClientNo(false)}>Back</Button><Button className="bg-loss hover:bg-loss/90" loading={client.isPending} disabled={lossWhy.trim().length < 3} onClick={() => client.mutate({ decision: "REJECTED", remark: lossWhy.trim() }, { onSuccess: () => { toast("Project moved to LOSS"); setClientNo(false); }, onError: (e) => toast(errorMessage(e), "error") })}>Mark as LOSS</Button></div>}
      >
        <Field label="Client's reason" htmlFor="loss" required><Textarea id="loss" rows={3} value={lossWhy} onChange={(e) => setLossWhy(e.target.value)} placeholder="e.g. Cost per sq.ft is too high" /></Field>
      </Modal>

      <Modal
        open={noLogin.length > 0}
        onOpenChange={(o) => !o && setNoLogin([])}
        title="These vendors need a mobile login"
        description="Shops are assigned. A vendor sees them in the mobile app only after a login is created. Name, email and mobile are taken from the vendor record."
        className="max-w-lg"
        footer={<div className="flex justify-end"><Button variant="outline" onClick={() => setNoLogin([])}>Later</Button></div>}
      >
        <div className="space-y-3">
          {noLogin.map((v) => (
            <VendorLogins key={v.id} vendor={{ _id: v.id, name: v.name }} prefill={{ name: v.name, email: v.email ?? "", phone: v.mobile ?? "" }} />
          ))}
        </div>
      </Modal>
    </div>
  );
}
