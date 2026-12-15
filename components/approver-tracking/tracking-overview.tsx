"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2, CheckCircle2, Clock, Eye, FileText, FolderKanban, Home, IndianRupee, RotateCcw, Search, Store, Wallet, XCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { STATUS_LOOK, useInhouseWorkload } from "@/lib/api/planApproval";
import { StaffDetails } from "@/components/ops/plan/staff-workload";
import { usePlanShops } from "@/lib/api/costing";
import { useTrackingOverview, useTrackingProject, type TrackCounts, type TrackPerson, type TrackVendor } from "@/lib/api/approverTracking";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { approverBase } from "@/components/inhouse-approval/approver-dashboard";
import { addCounts, BillsCell, CountPills, DecisionCell, MoneyCell, ProgressCell, td, th, Tile } from "./parts";

type Tab = "projects" | "vendors" | "people";
type StatusF = "" | "waiting" | "rejected" | "approved";
type StageF = "" | "head" | "cmd";
const PROJECT_STATUS: Record<string, string> = { DRAFT: "Draft", ACTIVE: "Active", IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELLED: "Cancelled" };
const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("en-CA") : "");
const overdue = (due: string | null) => { if (!due) return 0; const d = Math.floor((Date.now() - new Date(due).getTime()) / 86_400_000); return d > 0 ? d : 0; };
const stageOk = (c: TrackCounts, f: StageF) => !f || (f === "head" ? c.head > 0 : c.cmd > 0);
const TABS: { key: Tab; label: string; icon: typeof Home }[] = [
  { key: "projects", label: "Project-wise", icon: FolderKanban },
  { key: "vendors", label: "Vendor-wise", icon: Building2 },
  { key: "people", label: "In-house person-wise", icon: Home },
];
const statusOk = (c: TrackCounts, f: StatusF) => !f || (f === "waiting" ? c.waiting > 0 : f === "rejected" ? c.rejected > 0 : c.waiting + c.rejected === 0 && c.approved > 0);
const has = (needle: string, ...xs: (string | number | null | undefined)[]) => !needle || xs.join(" ").toLowerCase().includes(needle);

/** /operation-head/project-tracking and /cmd/project-tracking: every project's latest plan, amounts, suspense, bills and progress. */
export function TrackingOverview({ stage }: { stage: "HEAD" | "CMD" }) {
  const q = useTrackingOverview();
  const base = `${approverBase(stage)}/project-tracking`;
  const [tab, setTab] = useState<Tab>("projects");
  const [search, setSearch] = useState("");
  const [st, setSt] = useState<StatusF>("");
  const [lineStage, setLineStage] = useState<StageF>("");
  const [district, setDistrict] = useState("");
  const [pStatus, setPStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [vendor, setVendor] = useState<TrackVendor | null>(null);
  const [person, setPerson] = useState<TrackPerson | null>(null);
  useEffect(() => setPage(1), [tab, search, st, lineStage, district, pStatus, from, to, size]);

  const needle = search.trim().toLowerCase();
  const data = q.data;
  const dist = district.toLowerCase();
  const sentOk = (at: string) => (!from || day(at) >= from) && (!to || day(at) <= to);
  const projects = useMemo(() => (data?.projects ?? []).filter((p) => {
    const c = addCounts(p.inHouseCounts, p.vendorCounts);
    return statusOk(c, st) && stageOk(c, lineStage) && (!dist || p.areas.some((a) => a.toLowerCase().includes(dist))) && (!pStatus || p.projectStatus === pStatus) && sentOk(p.submittedAt)
      && has(needle, p.client, p.code, p.campaign, p.orderNo, p.csPerson, p.opsPerson, ...p.areas);
  }), [data, st, lineStage, dist, pStatus, from, to, needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const whoOk = (v: { counts: TrackCounts; name: string; list: { code: string; client: string | null; legName: string }[] }) =>
    statusOk(v.counts, st) && stageOk(v.counts, lineStage) && (!dist || v.list.some((l) => l.legName.toLowerCase().includes(dist))) && has(needle, v.name, ...v.list.map((l) => `${l.code} ${l.client ?? ""} ${l.legName}`));
  const vendors = useMemo(() => (data?.vendors ?? []).filter(whoOk), [data, st, lineStage, dist, needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = useMemo(() => (data?.people ?? []).filter(whoOk), [data, st, lineStage, dist, needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const districts = useMemo(() => [...new Set((data?.projects ?? []).flatMap((p) => p.areas))].sort(), [data]);
  const statuses = useMemo(() => [...new Set((data?.projects ?? []).map((p) => p.projectStatus))], [data]);

  if (q.isPending) return <RowsSkeleton rows={8} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load project tracking" />;
  const k = q.data.kpi;
  const all = addCounts(k.inHouseCounts, k.vendorCounts);
  const split = (c: keyof TrackCounts) => `In-house ${k.inHouseCounts[c]} · Vendor ${k.vendorCounts[c]}`;
  const total = tab === "projects" ? projects.length : tab === "vendors" ? vendors.length : people.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const pg = Math.min(page, pages);
  const slice = <T,>(xs: T[]) => xs.slice((pg - 1) * size, pg * size);
  const sno = (i: number) => (pg - 1) * size + i + 1;
  const filtered = [search, st, lineStage, district, pStatus, from, to].filter(Boolean).length;
  const reset = () => { setSearch(""); setSt(""); setLineStage(""); setDistrict(""); setPStatus(""); setFrom(""); setTo(""); };
  const top = [...q.data.projects].sort((a, b) => b.total - a.total).slice(0, 6);
  const maxTotal = Math.max(1, ...top.map((p) => p.total));
  const lineTotal = Math.max(1, all.approved + all.waiting + all.rejected);
  const shopTotal = Math.max(1, k.inHouseShops + k.vendorShops);
  const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`;

  const money = (
    <>
        <Tile icon={Wallet} tone="royal" label="Suspense allocated (in-house)" value={inr(k.suspense.allocated)} sub={`Issued ${inr(k.suspense.issued)}`} />
        <Tile icon={Wallet} tone={k.suspense.balance > 0 ? "approval" : "finance"} label="In-house hand balance" value={inr(k.suspense.balance)} sub={`Settled ${inr(k.suspense.settled)} · Returned ${inr(k.suspense.returned)}`} />
        <Tile icon={FileText} tone="navy" label="Bills submitted" value={inr(k.bills.submitted)} sub={`${k.bills.count} bill(s)`} />
        <Tile icon={FileText} tone="finance" label="Bills approved" value={inr(k.bills.approved)} sub={`Pending ${inr(k.bills.pending)} · Rejected ${inr(k.bills.rejected)}`} />
    </>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">Project Tracking</h1>
        <p className="text-sm text-muted-foreground">Every project&apos;s latest plan: in-house and vendor allocations, amounts, suspense, bills and recce progress.</p>
      </div>

      <div className={cn("grid grid-cols-2 gap-3", stage === "HEAD" ? "xl:grid-cols-3" : "md:grid-cols-3 xl:grid-cols-6")}>
        <Tile icon={FolderKanban} tone="navy" label="Projects" value={k.projects} sub={`${k.shops} shops allocated`} />
        <Tile icon={IndianRupee} tone="royal" label="Plan amount" value={inr(k.total)} sub={`In-house ${inr(k.inHouse)} · Vendor ${inr(k.vendor)}`} />
        {stage !== "HEAD" && <>
        <Tile icon={Store} tone="recce" label="In-house / vendor shops" value={`${k.inHouseShops} / ${k.vendorShops}`} sub={`${k.progress.done} of ${k.shops} recce done`} />
        <Tile icon={CheckCircle2} tone="finance" label="Approved" value={all.approved} sub={split("approved")} />
        <Tile icon={Clock} tone="approval" label="Waiting" value={all.waiting} sub={`Signage Head ${all.head} · CMD ${all.cmd}`} />
        <Tile icon={XCircle} tone="loss" label="Rejected" value={all.rejected} sub={split("rejected")} />
        </>}
        {stage === "HEAD" && money}
      </div>
      {stage !== "HEAD" && <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{money}</div>}

      {stage !== "HEAD" && <div className="grid gap-3 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-surface p-4 shadow-soft">
          <h2 className="text-sm font-bold text-navy">Line decisions (latest versions)</h2>
          <div className="mt-3 flex h-3.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="bg-finance" style={{ width: pct(all.approved, lineTotal) }} /><div className="bg-approval" style={{ width: pct(all.waiting, lineTotal) }} /><div className="bg-loss" style={{ width: pct(all.rejected, lineTotal) }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-finance">{all.approved} approved</span> · <span className="font-semibold text-approval">{all.waiting} waiting</span> ({all.head} Head · {all.cmd} CMD) · <span className="font-semibold text-loss">{all.rejected} rejected</span></p>
        </section>
        <section className="rounded-xl border border-border bg-surface p-4 shadow-soft">
          <h2 className="text-sm font-bold text-navy">Top projects by plan amount</h2>
          <ul className="mt-2 space-y-1.5">
            {top.map((p) => (
              <li key={p.projectId} className="flex items-center gap-2 text-xs">
                <Link href={`${base}/${p.projectId}`} className="w-28 shrink-0 truncate font-semibold text-royal hover:underline" title={`${p.client ?? "-"} · ${p.code}`}>{p.client ?? p.code}</Link>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-royal" style={{ width: pct(p.total, maxTotal) }} /></span>
                <span className="w-20 shrink-0 text-right font-semibold tabular-nums text-navy">{inr(p.total)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-xl border border-border bg-surface p-4 shadow-soft">
          <h2 className="text-sm font-bold text-navy">Shops: in-house vs vendor</h2>
          <div className="mt-3 flex h-3.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="bg-finance" style={{ width: pct(k.inHouseShops, shopTotal) }} /><div className="bg-vendor" style={{ width: pct(k.vendorShops, shopTotal) }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-finance">In-house {k.inHouseShops}</span> · <span className="font-semibold text-vendor">Vendor {k.vendorShops}</span></p>
          <p className="mt-2 text-xs text-muted-foreground">Recce: <span className="font-semibold text-recce">{k.progress.done} of {k.shops} done</span> · {k.progress.approved} approved · {k.progress.rework} rework</p>
        </section>
      </div>}

      <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        <div role="tablist" aria-label="Views" className="flex flex-wrap gap-1.5 border-b border-border px-4 pt-3">
          {TABS.map((t) => {
            const n = t.key === "projects" ? q.data.projects.length : t.key === "vendors" ? q.data.vendors.length : q.data.people.length;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={cn("-mb-px inline-flex items-center gap-2 border-b-2 px-3 pb-2.5 text-sm font-semibold", tab === t.key ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-navy")}>
                <t.icon className="size-4" aria-hidden /> {t.label}
                <span className="rounded-full bg-muted px-1.5 text-[11px] font-bold tabular-nums">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3">
          <div className="relative min-w-[240px] flex-[2]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search" className="rounded-xl pl-9" placeholder={tab === "projects" ? "Search client, project code, campaign…" : "Search name, project, area…"} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="w-48 shrink-0">
            <Select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value as StatusF)} className="rounded-xl">
              <option value="">Status: All</option>
              <option value="waiting">Has waiting</option>
              <option value="rejected">Has rejected</option>
              <option value="approved">Fully approved</option>
            </Select>
          </div>
          <div className="w-44 shrink-0">
            <Select aria-label="Approval stage" value={lineStage} onChange={(e) => setLineStage(e.target.value as StageF)} className="rounded-xl">
              <option value="">Stage: All</option>
              <option value="head">Waiting Signage Head</option>
              <option value="cmd">Waiting CMD</option>
            </Select>
          </div>
          <div className="w-48 shrink-0">
            <Select aria-label="Area / district" value={district} onChange={(e) => setDistrict(e.target.value)} className="rounded-xl">
              <option value="">Area: All</option>
              {districts.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </div>
          {tab === "projects" && (
            <>
              <div className="w-44 shrink-0">
                <Select aria-label="Project status" value={pStatus} onChange={(e) => setPStatus(e.target.value)} className="rounded-xl">
                  <option value="">Project: All</option>
                  {statuses.map((x) => <option key={x} value={x}>{PROJECT_STATUS[x] ?? x}</option>)}
                </Select>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">Sent
                <Input type="date" aria-label="Sent from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()} className="w-36 rounded-xl" />
                to
                <Input type="date" aria-label="Sent to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()} className="w-36 rounded-xl" />
              </label>
            </>
          )}
          {filtered > 0 && <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><RotateCcw className="size-4" aria-hidden /> Reset ({filtered})</button>}
          <p className="ml-auto text-xs text-muted-foreground">Pills: <span className="font-semibold text-finance">approved</span> · <span className="font-semibold text-approval">waiting</span> · <span className="font-semibold text-loss">rejected</span> (latest version)</p>
        </div>

        {total === 0 ? <EmptyState icon={FolderKanban} title={filtered ? "Nothing matches" : "No plans sent for approval yet"} className="py-10" /> : (
          <div className="overflow-x-auto border-t border-border">
            {tab === "projects" && (
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr>
                  <th className={th}>S.No</th><th className={th}>Order no</th><th className={th}>Project code</th><th className={th}>Client</th><th className={th}>Client Servicing</th><th className={th}>Operations</th>
                  <th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>In-house / vendor</th><th className={th}>Start / end</th>{stage !== "HEAD" && <th className={th}>Approval (A/W/R)</th>}<th className={th}>Recce</th>
                  <th className={cn(th, "text-right")}>Issued suspense</th><th className={cn(th, "text-right")}>Outstanding</th><th className={th}>Project status</th><th className={th}>Mind map</th>
                </tr></thead>
                <tbody>
                  {slice(projects).map((p, i) => (
                    <tr key={p.projectId} className="border-t border-border hover:bg-[#F8FAFF]">
                      <td className={td}>{sno(i)}</td>
                      <td className={cn(td, "whitespace-nowrap font-semibold text-navy")}>{p.orderNo ?? "–"}</td>
                      <td className={td}><Link href={`${base}/${p.projectId}`} className="font-semibold text-royal hover:underline">{p.code}</Link><p className="text-xs text-muted-foreground">V{p.versionNo}{p.editing ? " · being changed" : ""}</p></td>
                      <td className={td}>{p.client ?? "–"}{p.campaign && <p className="text-xs text-muted-foreground">{p.campaign}</p>}</td>
                      <td className={td}>{p.csPerson ?? "–"}</td>
                      <td className={td}>{p.opsPerson ?? "–"}</td>
                      <td className={cn(td, "text-right font-semibold tabular-nums")}>{p.shops}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{p.inHouseShops} / {p.vendorShops}</td>
                      <td className={cn(td, "whitespace-nowrap text-xs", overdue(p.targetDate) && p.progress.done < p.shops && "font-semibold text-loss")}>
                        {p.startDate ? formatDate(p.startDate) : "–"} – {p.targetDate ? formatDate(p.targetDate) : "–"}
                        {overdue(p.targetDate) > 0 && p.progress.done < p.shops && <p className="text-[11px]">Overdue {overdue(p.targetDate)} day(s)</p>}
                      </td>
                      {stage !== "HEAD" && <td className={td}><CountPills c={addCounts(p.inHouseCounts, p.vendorCounts)} /></td>}
                      <td className={td}><ProgressCell p={p.progress} /></td>
                      <td className={cn(td, "text-right tabular-nums")}>{p.people ? inr(p.suspense.issued) : "–"}</td>
                      <td className={cn(td, "text-right font-semibold tabular-nums", p.suspense.balance > 0 && "text-approval")}>{p.people ? inr(p.suspense.balance) : "–"}</td>
                      <td className={td}><Badge tone={p.projectStatus === "COMPLETED" ? "success" : p.projectStatus === "CANCELLED" || p.projectStatus === "LOSS" ? "danger" : "info"}>{p.projectStatus.replace(/_/g, " ").toLowerCase().replace(/^\w/, (x) => x.toUpperCase())}</Badge></td>
                      <td className={td}><Link href={`${base}/${p.projectId}`} title="View mind map" aria-label={`View mind map of ${p.code}`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-semibold text-royal hover:bg-[#EEF4FF]"><Eye className="size-3.5" aria-hidden /> View</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {tab === "vendors" && (
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr>
                  <th className={th}>S.No</th><th className={th}>Vendor</th><th className={cn(th, "text-right")}>Projects</th><th className={cn(th, "text-right")}>Shops</th>
                  <th className={cn(th, "text-right")}>Plan amount</th><th className={cn(th, "text-right")}>Approved amount</th><th className={th}>A/W/R</th><th className={th}>Recce</th><th className={th}>View</th>
                </tr></thead>
                <tbody>
                  {slice(vendors).map((v, i) => (
                    <tr key={v.id} className="border-t border-border hover:bg-[#F8FAFF]">
                      <td className={td}>{sno(i)}</td>
                      <td className={td}><button type="button" onClick={() => setVendor(v)} className="text-left font-semibold text-vendor hover:underline">{v.name}</button></td>
                      <td className={cn(td, "text-right tabular-nums")}>{v.projects}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{v.shops}</td>
                      <td className={cn(td, "text-right font-bold tabular-nums text-navy")}>{inr(v.amount)}</td>
                      <td className={cn(td, "text-right tabular-nums text-finance")}>{inr(v.approvedAmount)}</td>
                      <td className={td}><CountPills c={v.counts} /></td>
                      <td className={td}><ProgressCell p={v.progress} /></td>
                      <td className={td}><button type="button" onClick={() => setVendor(v)} title="View projects" aria-label={`View ${v.name}`} className="inline-grid size-8 place-items-center rounded-lg border border-border text-royal hover:bg-[#EEF4FF]"><Eye className="size-4" aria-hidden /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {tab === "people" && (
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr>
                  <th className={th}>S.No</th><th className={th}>Person</th><th className={cn(th, "text-right")}>Projects</th><th className={cn(th, "text-right")}>Shops</th>
                  <th className={cn(th, "text-right")}>Plan amount</th><th className={th}>A/W/R</th><th className={th}>Recce</th><th className={cn(th, "text-right")}>Suspense allocated</th><th className={th}>Issued / in hand</th><th className={th}>Bills</th><th className={th}>View</th>
                </tr></thead>
                <tbody>
                  {slice(people).map((v, i) => (
                    <tr key={v.id} className="border-t border-border hover:bg-[#F8FAFF]">
                      <td className={td}>{sno(i)}</td>
                      <td className={td}><button type="button" onClick={() => setPerson(v)} className="text-left font-semibold text-finance hover:underline">{v.name}</button></td>
                      <td className={cn(td, "text-right tabular-nums")}>{v.projects}</td>
                      <td className={cn(td, "text-right tabular-nums")}>{v.shops}</td>
                      <td className={cn(td, "text-right font-bold tabular-nums text-navy")}>{inr(v.amount)}</td>
                      <td className={td}><CountPills c={v.counts} /></td>
                      <td className={td}><ProgressCell p={v.progress} /></td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(v.suspense.allocated)}</td>
                      <td className={td}><MoneyCell m={v.suspense} /></td>
                      <td className={td}><BillsCell b={v.bills} /></td>
                      <td className={td}><button type="button" onClick={() => setPerson(v)} title="View projects" aria-label={`View ${v.name}`} className="inline-grid size-8 place-items-center rounded-lg border border-border text-royal hover:bg-[#EEF4FF]"><Eye className="size-4" aria-hidden /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {total > 0 && <div className="border-t border-border px-4 py-3"><Pagination meta={{ page: pg, limit: size, total, totalPages: pages }} onPage={setPage} onLimit={setSize} sizes={[10, 25, 50]} /></div>}
      </section>

      <WhoModal key={`v:${vendor?.id ?? ""}`} personId={vendor?.id} title={vendor?.name} kind="VENDOR" rows={vendor?.list ?? []} base={base} onClose={() => setVendor(null)} open={!!vendor} />
      <WhoModal key={`p:${person?.id ?? ""}`} personId={person?.id} pendingBills={person?.bills.pending} title={person?.name} kind="IN_HOUSE" rows={person?.list ?? []} base={base} onClose={() => setPerson(null)} open={!!person} />
    </div>
  );
}

/** One vendor's / in-house person's projects and areas (latest versions). */
function WhoModal({ open, title, kind, rows, base, onClose, personId, pendingBills }: { open: boolean; title?: string; personId?: string; pendingBills?: number; kind: "VENDOR" | "IN_HOUSE"; rows: (TrackVendor["list"][number] & Partial<Pick<TrackPerson["list"][number], "suspense" | "bills">>)[]; base: string; onClose: () => void }) {
  const inhouse = kind === "IN_HOUSE";
  const [view, setView] = useState<"approval" | "suspense">("approval");
  const [q, setQ] = useState("");
  const [st, setSt] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const needle = q.trim().toLowerCase();
  const list = rows.map((r, i) => ({ r, n: i + 1 })).filter(({ r }) => (!st || r.status === st) && has(needle, r.client, r.code, r.legName));
  const pages = Math.max(1, Math.ceil(list.length / size));
  const pg = Math.min(page, pages);
  const statuses = [...new Set(rows.map((r) => r.status))];
  // Suspense of every project this person holds: the staff workload already gives it per person; any of their projects opens it.
  const load = useInhouseWorkload(rows[0]?.projectId ?? "", open && inhouse && view === "suspense");
  const staff = load.data?.find((x) => x.id === personId);
  const [pick, setPick] = useState<{ projectId: string; legName: string; label: string; shops: number } | null>(null);
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} variant="drawer" className="max-w-6xl" title={title ?? ""} description={inhouse ? "In-house person · every project and area in the latest plans" : "Vendor · every project and area in the latest plans"}
      icon={<span className={cn("grid size-10 place-items-center rounded-xl", inhouse ? "bg-finance/10 text-finance" : "bg-vendor/10 text-vendor")}>{inhouse ? <Home className="size-5" aria-hidden /> : <Building2 className="size-5" aria-hidden />}</span>}>
      {inhouse && (
        <div role="tablist" aria-label="Person views" className="mb-3 flex gap-1.5 border-b border-border">
          {([["approval", "Project approval"], ["suspense", "Suspense (all projects)"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-semibold", view === k ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-navy")}>{label}</button>
          ))}
        </div>
      )}
      {inhouse && view === "suspense" ? (
        load.isPending ? <RowsSkeleton rows={4} />
          : load.isError ? <ErrorState error={load.error} onRetry={() => load.refetch()} title="Could not load the suspense" />
          : !staff ? <p className="py-6 text-center text-sm text-muted-foreground">No suspense found for this person.</p>
          : <StaffDetails s={staff} clients={Object.fromEntries(rows.map((r) => [r.projectId, r.client]))} pendingBills={pendingBills ?? 0} />
      ) : (<>
      <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search projects" className="rounded-xl pl-9" placeholder="Search client, project code, area…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <Select aria-label="Status" value={st} onChange={(e) => { setSt(e.target.value); setPage(1); }} className="rounded-xl">
          <option value="">Status: All</option>
          {statuses.map((x) => <option key={x} value={x}>{STATUS_LOOK[x]?.label ?? x}</option>)}
        </Select>
        {(q || st) && <button type="button" onClick={() => { setQ(""); setSt(""); setPage(1); }} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><RotateCcw className="size-4" aria-hidden /> Reset ({[q, st].filter(Boolean).length})</button>}
      </div>
      <div className="max-w-full overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-[#EEF3FB]"><tr>
            <th className={th}>S.No</th><th className={th}>Project</th><th className={th}>Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Signage Head</th><th className={th}>CMD</th><th className={th}>Recce</th>
            {inhouse && <><th className={th}>Suspense</th><th className={th}>Bills</th></>}
          </tr></thead>
          <tbody>
            {!list.length && <tr><td colSpan={inhouse ? 11 : 9} className="py-8 text-center text-sm text-muted-foreground">Nothing matches</td></tr>}
            {list.slice((pg - 1) * size, pg * size).map(({ r, n }) => {
              const look = STATUS_LOOK[r.status];
              return (
                <tr key={`${r.projectId}:${r.legName}:${n}`} onClick={() => setPick({ projectId: r.projectId, legName: r.legName, label: `${r.client ?? "-"} · ${r.code}`, shops: r.shops })} title="Click to see the shops" className="cursor-pointer border-t border-border hover:bg-[#F8FAFF]">
                  <td className={td}>{n}</td>
                  <td className={td}><Link href={`${base}/${r.projectId}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-royal hover:underline">{r.client ?? "-"} · {r.code}</Link></td>
                  <td className={td}>{r.legName}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{r.shops}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(r.amount)}</td>
                  <td className={td}><Badge tone={look?.tone ?? "neutral"} dot>{look?.label ?? r.status}</Badge></td>
                  <td className={td}><DecisionCell list={r.decisions} stage="HEAD" /></td>
                  <td className={td}><DecisionCell list={r.decisions} stage="CMD" /></td>
                  <td className={td}><ProgressCell p={r.progress} /></td>
                  {inhouse && <><td className={td}><MoneyCell m={r.suspense ?? null} /></td><td className={td}>{r.bills ? <BillsCell b={r.bills} /> : <span className="text-muted-foreground">–</span>}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.length > 0 && <div className="mt-3"><Pagination meta={{ page: pg, limit: size, total: list.length, totalPages: pages }} onPage={setPage} onLimit={(n) => { setSize(n); setPage(1); }} sizes={[10, 25, 50]} /></div>}
      <p className="mt-2 text-xs text-muted-foreground">Click a row to see its shops.{inhouse ? " Suspense and bills are per project, shown on the first area of each project." : ""}</p>
      </>)}
      <Modal open={!!pick} onOpenChange={(o) => !o && setPick(null)} variant="drawer" title={pick ? `${title ?? ""} · ${pick.legName}` : ""} description={pick ? `${pick.label} · ${pick.shops} shop(s)` : undefined}>
        {pick && <RowShops projectId={pick.projectId} legName={pick.legName} kind={kind} whoId={personId ?? ""} />}
      </Modal>
    </Modal>
  );
}

/** The shops of one person's / vendor's area in one project (latest plan), with name and location. */
function RowShops({ projectId, legName, kind, whoId }: { projectId: string; legName: string; kind: "VENDOR" | "IN_HOUSE"; whoId: string }) {
  const q = useTrackingProject(projectId);
  const shopsQ = usePlanShops(projectId);
  if (q.isPending || shopsQ.isPending) return <RowsSkeleton rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the shops" />;
  const shops = new Map((shopsQ.data ?? []).map((x) => [x.id, x]));
  const lines = q.data.lines.filter((l) => l.kind === kind && l.id === whoId && l.legName === legName);
  const ids = [...new Set(lines.flatMap((l) => l.siteIds))];
  if (!lines.length) return <p className="py-6 text-center text-sm text-muted-foreground">No shops found for this area in the latest plan.</p>;
  if (!ids.length) return <p className="text-sm text-muted-foreground">Every shop of {legName}.</p>;
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th></tr></thead>
        <tbody>
          {ids.map((id, i) => { const x = shops.get(id); return <tr key={id} className="border-t border-border"><td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-navy")}>{x?.name ?? "Shop"}</td><td className={td}>{x ? [x.location, x.district].filter(Boolean).join(", ") : "–"}</td></tr>; })}
        </tbody>
      </table>
    </div>
  );
}
