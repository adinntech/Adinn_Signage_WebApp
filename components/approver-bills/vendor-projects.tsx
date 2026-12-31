"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Building2, Eye, Lock, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { VendorSummaryPanel } from "@/components/project-tracking/vendor-summary";
import { inr } from "@/components/project-tracking/recce-bills";
import { fmtAt } from "@/components/project-tracking/ui";
import { useVendorProjects, useVendorSummary, type VendorProjectRow } from "@/lib/api/shopRefusal";
import { cn } from "@/lib/utils";

type Stage = "HEAD" | "CMD";
const base = (stage: Stage) => (stage === "HEAD" ? "/operation-head/recce-bills" : "/cmd/recce-bills");
const rs = (paise: number) => paise / 100;

/** Payment state of a project's vendor money. Paid = Accounts replied PAID to the payment mails (2026-12-30). */
type PayState = "LOCKED" | "PAYABLE" | "PAID";
const payOf = (r: VendorProjectRow): PayState => (r.locked ? "LOCKED" : r.payable > 0 ? "PAYABLE" : r.paid > 0 ? "PAID" : "PAYABLE");
const PAY: Record<PayState, { label: string; cls: string }> = {
  LOCKED: { label: "Locked", cls: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]" },
  PAYABLE: { label: "Payable", cls: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" },
  PAID: { label: "Paid", cls: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]" },
};

/** Operation Head / CMD Recce Bills -> Vendor: every project with vendor shops, read only. */
export function VendorProjects({ stage, switcher }: { stage: Stage; switcher: ReactNode }) {
  const { data, isLoading, isError, refetch } = useVendorProjects();
  const [pay, setPay] = useState<PayState | "ALL">("ALL");
  const [q, setQ] = useState("");
  const [client, setClient] = useState("");
  const [sort, setSort] = useState<"latest" | "eligible" | "pending">("latest");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const router = useRouter();
  const rows = useMemo(() => data ?? [], [data]);
  const clients = useMemo(() => [...new Set(rows.map((r) => r.client).filter(Boolean))].sort(), [rows]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows
      .filter((r) => (pay === "ALL" || payOf(r) === pay) && (!client || r.client === client) && (!t || [r.code, r.name, r.client, ...r.vendors].some((x) => x.toLowerCase().includes(t))))
      .sort((a, b) => (sort === "eligible" ? b.totalEligible - a.totalEligible : sort === "pending" ? b.pending - a.pending : (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")));
  }, [rows, pay, client, q, sort]);
  const totalPages = Math.max(1, Math.ceil(shown.length / limit));
  const cur = Math.min(page, totalPages);
  const pageRows = shown.slice((cur - 1) * limit, cur * limit);
  const filtered = !!(q || client || pay !== "ALL");
  const count = (p: PayState) => rows.filter((r) => payOf(r) === p).length;
  const sum = (k: "totalEligible" | "pending" | "paid" | "payable") => shown.reduce((a, r) => a + r[k], 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Recce Bills" icon={Building2} subtitle="Vendor recce money of every project with vendor shops. Read only: a vendor's payment is released after every shop of that vendor is completed." />
      {switcher}

      <div role="tablist" aria-label="Vendor payment" className="flex flex-wrap gap-2">
        {(["ALL", "LOCKED", "PAYABLE", "PAID"] as const).map((k) => {
          const on = pay === k;
          return (
            <button key={k} type="button" role="tab" aria-selected={on} onClick={() => { setPay(k); setPage(1); }}
              className={cn("inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition", on ? "border-[#102449] bg-[#102449] text-white" : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]")}>
              {k === "ALL" ? "All projects" : PAY[k].label}
              <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", on ? "bg-white/20" : "bg-[#F3F4F6]")}>{k === "ALL" ? rows.length : count(k)}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 rounded-2xl border border-[#EEF0F3] bg-white p-3 sm:grid-cols-[1fr_220px_220px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#9CA3AF]" aria-hidden />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search project, client, vendor" className="pl-9" aria-label="Search projects" />
        </div>
        <Select value={client} onChange={(e) => { setClient(e.target.value); setPage(1); }} aria-label="Client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
          <option value="latest">Sort: Latest approval / rejection</option>
          <option value="eligible">Sort: Eligible (high)</option>
          <option value="pending">Sort: Pending (high)</option>
        </Select>
        <Button variant="outline" onClick={() => { setQ(""); setClient(""); setPay("ALL"); setPage(1); }} disabled={!filtered}><RotateCcw className="size-4" aria-hidden />Reset</Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#EEF0F3] bg-white shadow-sm">
        {isLoading ? <RowsSkeleton className="p-4" />
          : isError ? <ErrorState onRetry={() => refetch()} title="Could not load the vendor projects" />
          : !shown.length ? <EmptyState icon={Building2} title="No projects" description={filtered ? "No project matches these filters." : "No project has vendor shops yet."} className="py-10" />
          : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1320px] text-sm">
                  <thead className="bg-[#eef3fb] text-left text-[11px] font-bold uppercase tracking-wide text-navy">
                    <tr>
                      <th className="px-4 py-2.5">S.No</th><th className="px-4 py-2.5">Project</th><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">Vendors</th>
                      <th className="px-4 py-2.5 text-right">Shops</th><th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Eligible</th><th className="px-4 py-2.5 text-right">Pending</th><th className="px-4 py-2.5 text-right">Paid</th><th className="px-4 py-2.5 text-right">Payable</th>
                      <th className="px-4 py-2.5" title="Last approve / reject / revert of a vendor shop (Ops / CS)">Last updated</th>
                      <th className="px-4 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF0F3]">
                    {pageRows.map((r, i) => {
                      const st = payOf(r);
                      const href = `${base(stage)}/vendor/${r.projectId}`;
                      return (
                        <tr key={r.projectId} onClick={() => router.push(href)} className="cursor-pointer align-top hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 tabular-nums text-[#6B7280]">{(cur - 1) * limit + i + 1}</td>
                          <td className="min-w-[15rem] px-4 py-3"><b className="text-navy">{r.code || "-"}</b>{r.name && <span className="block text-xs text-[#6B7280]">{r.name}</span>}</td>
                          <td className="px-4 py-3 text-[#374151]">{r.client || "-"}</td>
                          <td className="min-w-[18rem] px-4 py-3 text-[#374151]">
                            <span className="flex flex-wrap gap-1">
                              {r.vendors.map((v) => <span key={v} className="whitespace-nowrap rounded-full border border-[#E9D5FF] bg-[#FAF5FF] px-2 py-0.5 text-[11px] font-semibold text-[#7E22CE]">{v}</span>)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{r.shops}</td>
                          <td className="px-4 py-3">
                            <span className="flex max-w-[15rem] flex-wrap gap-1">
                              {([["Approved", r.counts.approved, "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"], ["Refused", r.counts.refused, "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"], ["Pending", r.counts.pending, "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"], ["Rework", r.counts.rework, "border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]"], ["Not started", r.counts.notStarted, "border-[#E5E7EB] bg-[#F3F4F6] text-[#4B5563]"]] as const)
                                .filter(([, n]) => n > 0)
                                .map(([l, n, c]) => <span key={l} className={cn("whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold", c)}>{l} {n}</span>)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#047857]">{inr(rs(r.totalEligible))}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#B45309]">{r.pending ? inr(rs(r.pending)) : "-"}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{inr(rs(r.paid))}</td>
                          <td className="px-4 py-3 text-right">
                            <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold", PAY[st].cls)}>
                              {st === "LOCKED" && <Lock className="size-3" aria-hidden />}{st === "LOCKED" ? `Locked · ${inr(rs(Math.max(0, r.totalEligible - r.paid)))}` : st === "PAYABLE" ? `${inr(rs(r.payable))}${r.requested ? " · mail waiting" : ""}` : "Paid"}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-[#374151]">{r.updatedAt ? fmtAt(r.updatedAt) : <span className="text-[#9CA3AF]">No approval yet</span>}</td>
                          <td className="px-4 py-3">
                            <Link href={href} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#102449] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1b356b]"><Eye className="size-3.5" aria-hidden />View</Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-[#F9FAFB] text-sm font-bold">
                    <tr>
                      <td className="px-4 py-2.5" colSpan={6}>Total ({shown.length} projects)</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#047857]">{inr(rs(sum("totalEligible")))}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#B45309]">{inr(rs(sum("pending")))}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{inr(rs(sum("paid")))}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{inr(rs(sum("payable")))}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div className="border-t border-[#EEF0F3] px-4 py-2">
                <Pagination meta={{ page: cur, limit, total: shown.length, totalPages }} onPage={setPage} onLimit={(l) => { setLimit(l); setPage(1); }} sizes={[10, 25, 50]} />
              </div>
            </>
          )}
      </div>
    </div>
  );
}

/** Operation Head / CMD: one project's vendor money, the same read-only panel Operations sees in Recce Tracking. */
export function VendorProjectView({ stage }: { stage: Stage }) {
  const { projectId } = useParams<{ projectId: string }>();
  const q = useVendorSummary(projectId);
  const p = q.data?.project;
  return (
    <div className="space-y-4">
      <Link href={`${base(stage)}?view=vendor`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#374151] hover:text-[#102449]"><ArrowLeft className="size-4" aria-hidden />Back to vendor projects</Link>
      <PageHeader title={p ? `${p.code} · ${p.name}` : "Vendor recce money"} icon={Building2} subtitle={p ? `Project ${p.status.toLowerCase().replace(/_/g, " ")} · read only` : "Read only"} />
      <VendorSummaryPanel projectId={projectId} />
    </div>
  );
}
