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
import { STATUS_LOOK } from "@/lib/api/planApproval";
import { useTrackingOverview, type TrackCounts, type TrackPerson, type TrackVendor } from "@/lib/api/approverTracking";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { approverBase } from "@/components/inhouse-approval/approver-dashboard";
import { addCounts, BillsCell, CountPills, MoneyCell, ProgressCell, td, th, Tile } from "./parts";

type Tab = "projects" | "vendors" | "people";
type StatusF = "" | "waiting" | "rejected" | "approved";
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
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [vendor, setVendor] = useState<TrackVendor | null>(null);
  const [person, setPerson] = useState<TrackPerson | null>(null);
  useEffect(() => setPage(1), [tab, search, st, size]);

  const needle = search.trim().toLowerCase();
  const data = q.data;
  const projects = useMemo(() => (data?.projects ?? []).filter((p) => statusOk(addCounts(p.inHouseCounts, p.vendorCounts), st) && has(needle, p.client, p.code, p.campaign)), [data, st, needle]);
  const vendors = useMemo(() => (data?.vendors ?? []).filter((v) => statusOk(v.counts, st) && has(needle, v.name, ...v.list.map((l) => `${l.code} ${l.client ?? ""} ${l.legName}`))), [data, st, needle]);
  const people = useMemo(() => (data?.people ?? []).filter((v) => statusOk(v.counts, st) && has(needle, v.name, ...v.list.map((l) => `${l.code} ${l.client ?? ""} ${l.legName}`))), [data, st, needle]);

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
  const filtered = !!(search || st);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">Project Tracking</h1>
        <p className="text-sm text-muted-foreground">Every project&apos;s latest plan: in-house and vendor allocations, amounts, suspense, bills and recce progress.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile icon={FolderKanban} tone="navy" label="Projects" value={k.projects} sub={`${k.shops} shops allocated`} />
        <Tile icon={IndianRupee} tone="royal" label="Plan amount" value={inr(k.total)} sub={`In-house ${inr(k.inHouse)} · Vendor ${inr(k.vendor)}`} />
        <Tile icon={Store} tone="recce" label="In-house / vendor shops" value={`${k.inHouseShops} / ${k.vendorShops}`} sub={`${k.progress.done} of ${k.shops} recce done`} />
        <Tile icon={CheckCircle2} tone="finance" label="Approved" value={all.approved} sub={split("approved")} />
        <Tile icon={Clock} tone="approval" label="Waiting" value={all.waiting} sub={split("waiting")} />
        <Tile icon={XCircle} tone="loss" label="Rejected" value={all.rejected} sub={split("rejected")} />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile icon={Wallet} tone="royal" label="Suspense allocated (in-house)" value={inr(k.suspense.allocated)} sub={`Issued ${inr(k.suspense.issued)}`} />
        <Tile icon={Wallet} tone={k.suspense.balance > 0 ? "approval" : "finance"} label="In-house hand balance" value={inr(k.suspense.balance)} sub={`Settled ${inr(k.suspense.settled)} · Returned ${inr(k.suspense.returned)}`} />
        <Tile icon={FileText} tone="navy" label="Bills submitted" value={inr(k.bills.submitted)} sub={`${k.bills.count} bill(s)`} />
        <Tile icon={FileText} tone="finance" label="Bills approved" value={inr(k.bills.approved)} sub={`Pending ${inr(k.bills.pending)} · Rejected ${inr(k.bills.rejected)}`} />
      </div>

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
          {filtered && <button type="button" onClick={() => { setSearch(""); setSt(""); }} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><RotateCcw className="size-4" aria-hidden /> Reset</button>}
          <p className="ml-auto text-xs text-muted-foreground">Pills: <span className="font-semibold text-finance">approved</span> · <span className="font-semibold text-approval">waiting</span> · <span className="font-semibold text-loss">rejected</span> (latest version)</p>
        </div>

        {total === 0 ? <EmptyState icon={FolderKanban} title={filtered ? "Nothing matches" : "No plans sent for approval yet"} className="py-10" /> : (
          <div className="overflow-x-auto border-t border-border">
            {tab === "projects" && (
              <table className="w-full text-sm">
                <thead className="bg-[#EEF3FB]"><tr>
                  <th className={th}>S.No</th><th className={th}>Project</th><th className={th}>Due</th><th className={cn(th, "text-right")}>Shops</th>
                  <th className={cn(th, "text-right")}>In-house</th><th className={cn(th, "text-right")}>Vendor</th><th className={cn(th, "text-right")}>Total</th>
                  <th className={th}>In-house A/W/R</th><th className={th}>Vendor A/W/R</th><th className={th}>Recce</th><th className={th}>Suspense</th><th className={th}>Bills</th><th className={th}>View</th>
                </tr></thead>
                <tbody>
                  {slice(projects).map((p, i) => (
                    <tr key={p.projectId} className="border-t border-border hover:bg-[#F8FAFF]">
                      <td className={td}>{sno(i)}</td>
                      <td className={td}>
                        <Link href={`${base}/${p.projectId}`} className="font-semibold text-royal hover:underline">{p.client ?? "-"} · {p.code}</Link>
                        <p className="text-xs text-muted-foreground">V{p.versionNo}{p.campaign ? ` · ${p.campaign}` : ""}{p.editing ? " · being changed" : ""}</p>
                      </td>
                      <td className={cn(td, "whitespace-nowrap")}>{p.targetDate ? formatDate(p.targetDate) : "–"}</td>
                      <td className={cn(td, "text-right tabular-nums")}><p className="font-semibold">{p.shops}</p><p className="text-[11px] text-muted-foreground">{p.inHouseShops} / {p.vendorShops}</p></td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(p.inHouse)}<p className="text-[11px] text-muted-foreground">{p.people} people</p></td>
                      <td className={cn(td, "text-right tabular-nums")}>{inr(p.vendor)}<p className="text-[11px] text-muted-foreground">{p.vendors} vendor(s)</p></td>
                      <td className={cn(td, "text-right font-bold tabular-nums text-navy")}>{inr(p.total)}</td>
                      <td className={td}><CountPills c={p.inHouseCounts} /></td>
                      <td className={td}><CountPills c={p.vendorCounts} /></td>
                      <td className={td}><ProgressCell p={p.progress} /></td>
                      <td className={td}><MoneyCell m={p.people ? p.suspense : null} /></td>
                      <td className={td}><BillsCell b={p.bills} /></td>
                      <td className={td}><Link href={`${base}/${p.projectId}`} title="View project" aria-label={`View ${p.code}`} className="inline-grid size-8 place-items-center rounded-lg border border-border text-royal hover:bg-[#EEF4FF]"><Eye className="size-4" aria-hidden /></Link></td>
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

      <WhoModal title={vendor?.name} kind="VENDOR" rows={vendor?.list ?? []} base={base} onClose={() => setVendor(null)} open={!!vendor} />
      <WhoModal title={person?.name} kind="IN_HOUSE" rows={person?.list ?? []} base={base} onClose={() => setPerson(null)} open={!!person} />
    </div>
  );
}

/** One vendor's / in-house person's projects and areas (latest versions). */
function WhoModal({ open, title, kind, rows, base, onClose }: { open: boolean; title?: string; kind: "VENDOR" | "IN_HOUSE"; rows: (TrackVendor["list"][number] & Partial<Pick<TrackPerson["list"][number], "suspense" | "bills">>)[]; base: string; onClose: () => void }) {
  const inhouse = kind === "IN_HOUSE";
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} variant="drawer" className="max-w-5xl" title={title ?? ""} description={inhouse ? "In-house person · every project and area in the latest plans" : "Vendor · every project and area in the latest plans"}
      icon={<span className={cn("grid size-10 place-items-center rounded-xl", inhouse ? "bg-finance/10 text-finance" : "bg-vendor/10 text-vendor")}>{inhouse ? <Home className="size-5" aria-hidden /> : <Building2 className="size-5" aria-hidden />}</span>}>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="bg-[#EEF3FB]"><tr>
            <th className={th}>S.No</th><th className={th}>Project</th><th className={th}>Area</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Status</th><th className={th}>Recce</th>
            {inhouse && <><th className={th}>Suspense</th><th className={th}>Bills</th></>}
          </tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const look = STATUS_LOOK[r.status];
              return (
                <tr key={`${r.projectId}:${r.legName}:${i}`} className="border-t border-border">
                  <td className={td}>{i + 1}</td>
                  <td className={td}><Link href={`${base}/${r.projectId}`} className="font-semibold text-royal hover:underline">{r.client ?? "-"} · {r.code}</Link></td>
                  <td className={td}>{r.legName}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{r.shops}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(r.amount)}</td>
                  <td className={td}><Badge tone={look?.tone ?? "neutral"} dot>{look?.label ?? r.status}</Badge></td>
                  <td className={td}><ProgressCell p={r.progress} /></td>
                  {inhouse && <><td className={td}><MoneyCell m={r.suspense ?? null} /></td><td className={td}>{r.bills ? <BillsCell b={r.bills} /> : <span className="text-muted-foreground">–</span>}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {inhouse && <p className="mt-2 text-xs text-muted-foreground">Suspense and bills are per project, shown on the first area of each project.</p>}
    </Modal>
  );
}
