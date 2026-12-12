"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, Download, Eye, FileText, Home, Paperclip, RotateCcw, Search, Store, Wallet } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { Badge, type Tone } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import type { PlanShop } from "@/lib/api/costing";
import { STATUS_LOOK, type StaffLoad } from "@/lib/api/planApproval";
import { openShopReport, type TrackLine, type TrackProjectDetail, type TrackRecords, type TrackReport } from "@/lib/api/approverTracking";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inr } from "@/components/ops/plan/leg-card";
import { SectionHead } from "@/components/ops/plan/section-head";
import { BillsCell, td, th } from "./parts";

/** Project Tracking tabs that read the project's records: In-house people, Shops, Money & bills, Activity. */
type Rec = { data?: TrackRecords | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
function Loading({ rec, children }: { rec: Rec; children: (d: TrackRecords) => React.ReactNode }) {
  if (rec.isPending) return <RowsSkeleton rows={6} className="p-4" />;
  if (rec.isError || !rec.data) return <ErrorState error={rec.error as Error} onRetry={() => rec.refetch()} title="Could not load these records" />;
  return <>{children(rec.data)}</>;
}

export const RECCE_LOOK: Record<string, { label: string; tone: Tone }> = {
  NONE: { label: "Not started", tone: "neutral" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  SUBMITTED: { label: "Submitted", tone: "primary" },
  UNDER_REVIEW: { label: "Under review", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REWORK_REQUIRED: { label: "Rework", tone: "danger" },
  REJECTED: { label: "Rejected", tone: "danger" },
};
const BILL_LOOK: Record<TrackRecords["bills"][number]["status"], { label: string; tone: Tone }> = {
  PENDING: { label: "Pending", tone: "warning" },
  SETTLING: { label: "Approved · settling", tone: "success" },
  SETTLED: { label: "Approved · settled", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
};
const SUS_LOOK: Record<TrackRecords["suspense"][number]["status"], { label: string; tone: Tone }> = {
  PENDING_ISSUE: { label: "Allocated · not issued", tone: "warning" },
  ISSUED: { label: "Issued", tone: "info" },
  SETTLED: { label: "Settled", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
const words = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const Look = ({ look }: { look: { label: string; tone: Tone } }) => <Badge tone={look.tone} dot>{look.label}</Badge>;

/* ---------------------------------------- In-house people ---------------------------------------- */

export function PeopleTab({ p, staffLoad, rec, shops }: { p: TrackProjectDetail; staffLoad: StaffLoad[] | undefined; rec: Rec; shops: Map<string, PlanShop> }) {
  const [open, setOpen] = useState<string | null>(null);
  const lines = p.lines.filter((l) => l.kind === "IN_HOUSE");
  if (!p.staff.length) return <EmptyState icon={Home} title="No in-house people in this plan" className="py-10" />;
  const person = p.staff.find((s) => s.id === open);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {p.staff.map((s) => {
          const mine = lines.filter((l) => l.id === s.id);
          const sum = (f: (l: TrackLine) => number) => mine.reduce((a, l) => a + f(l), 0);
          const load = staffLoad?.find((x) => x.id === s.id);
          return (
            <article key={s.id} className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-full bg-finance/10 font-bold text-finance">{s.name.slice(0, 1)}</span>
                  <div>
                    <h3 className="font-bold text-navy">{s.name}</h3>
                    <p className="text-xs text-muted-foreground">{mine.map((l) => l.legName).join(", ")} · {sum((l) => l.shops)} shops</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">{mine.map((l) => { const look = STATUS_LOOK[l.status]; return <Badge key={l.key} tone={look?.tone ?? "neutral"} dot>{look?.label ?? l.status}</Badge>; })}</div>
              </div>
              {mine.map((l) => (
                <p key={l.key} className="mt-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-navy">{l.legName}:</span> {l.trip.start ? formatDateTime(l.trip.start) : "–"} – {l.trip.end ? formatDateTime(l.trip.end) : "–"} · {l.trip.days} day(s) / {l.trip.nights} night(s) · {l.trip.km} km
                </p>
              ))}
              <div className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                <dl className="space-y-1 text-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-navy">Cost breakdown</p>
                  {([["Travel", (l: TrackLine) => l.trip.travel], ["Food", (l: TrackLine) => l.trip.food], ["Stay", (l: TrackLine) => l.trip.stay], ["Local / other", (l: TrackLine) => l.trip.local + l.trip.other]] as const).map(([k, f]) => (
                    <div key={k} className="flex justify-between"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{inr(sum(f))}</dd></div>
                  ))}
                  <div className="flex justify-between rounded-lg bg-[#F4F7FC] px-2 py-1 font-bold text-navy"><dt>Total</dt><dd className="tabular-nums">{inr(sum((l) => l.amount))}</dd></div>
                </dl>
                <dl className="space-y-1 text-xs">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-navy">Money &amp; bills (this project)</p>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Allocated / issued</dt><dd className="tabular-nums">{inr(s.suspense.allocated)} / {inr(s.suspense.issued)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Settled / returned</dt><dd className="tabular-nums">{inr(s.suspense.settled)} / {inr(s.suspense.returned)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>In hand</dt><dd className={cn("tabular-nums", s.suspense.balance > 0 ? "text-approval" : "text-finance")}>{inr(s.suspense.balance)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Bills sent / approved</dt><dd className="tabular-nums">{inr(s.bills.submitted)} / {inr(s.bills.approved)}</dd></div>
                </dl>
              </div>
              {load && (
                <p className="mt-3 rounded-lg bg-[#F4F7FC] px-3 py-2 text-xs text-navy">
                  <span className="font-semibold">Work in hand (all projects):</span> {load.activeProjects} active projects · {load.openShops} pending shops · {load.completed} completed · {load.approved ?? 0} approved by Ops · suspense balance {inr(load.suspense?.balance ?? 0)} · last submit {load.lastSubmitAt ? formatDate(load.lastSubmitAt) : "–"}
                  {load.workedHere.length > 0 && <> · worked in {load.workedHere.join(", ")}</>}
                </p>
              )}
              <button type="button" onClick={() => setOpen(s.id)} className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-royal hover:bg-[#EEF4FF]">View shops, suspense and bills</button>
            </article>
          );
        })}
      </div>

      <Modal open={!!person} onOpenChange={(o) => !o && setOpen(null)} variant="drawer" className="max-w-5xl" title={person?.name ?? ""} description="In-house person · this project's shops, suspense ledger and bills"
        icon={<span className="grid size-10 place-items-center rounded-xl bg-finance/10 text-finance"><Home className="size-5" aria-hidden /></span>}>
        {person && (
          <Loading rec={rec}>
            {(d) => {
              const mine = lines.filter((l) => l.id === person.id);
              const recce = new Map(d.shops.map((x) => [x.siteId, x]));
              const ids = mine.flatMap((l) => l.siteIds.map((id) => ({ id, area: l.legName })));
              return (
                <div className="space-y-5">
                  <section>
                    <h3 className="mb-2 text-sm font-bold text-navy">Shops ({ids.length || mine.reduce((a, l) => a + l.shops, 0)})</h3>
                    {ids.length === 0 ? <p className="text-sm text-muted-foreground">Every shop of {mine.map((l) => l.legName).join(", ")}.</p> : (
                      <div className="max-h-80 overflow-auto rounded-xl border border-border">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th><th className={th}>Area</th><th className={th}>Recce</th><th className={th}>Submitted</th></tr></thead>
                          <tbody>
                            {ids.map(({ id, area }, i) => {
                              const s = shops.get(id); const r = recce.get(id);
                              return (
                                <tr key={id} className="border-t border-border">
                                  <td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-navy")}>{s?.name ?? "Shop"}</td><td className={td}>{s ? [s.location, s.district].filter(Boolean).join(", ") : "–"}</td><td className={td}>{area}</td>
                                  <td className={td}><Look look={RECCE_LOOK[r?.status ?? "NONE"] ?? RECCE_LOOK.NONE!} /></td><td className={cn(td, "text-xs")}>{r?.submittedAt ? formatDateTime(r.submittedAt) : "–"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                  <section>
                    <h3 className="mb-2 text-sm font-bold text-navy">Suspense ledger</h3>
                    <Ledger rows={d.suspense.filter((x) => x.userId === person.id)} />
                  </section>
                  <section>
                    <h3 className="mb-2 text-sm font-bold text-navy">Bills</h3>
                    <BillsTable rows={d.bills.filter((x) => x.userId === person.id)} />
                  </section>
                </div>
              );
            }}
          </Loading>
        )}
      </Modal>
    </>
  );
}

/* ---------------------------------------- Shops ---------------------------------------- */

export function ShopsTab({ p, rec, shops }: { p: TrackProjectDetail; rec: Rec; shops: Map<string, PlanShop> }) {
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [who, setWho] = useState("");
  const [st, setSt] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [pdfs, setPdfs] = useState<{ name: string; submissionId: string; reports: TrackReport[] } | null>(null);
  const toast = useToast();
  const openPdf = (submissionId: string, r: TrackReport, download?: boolean) => openShopReport(p.projectId, submissionId, r, download).catch((e) => toast(errorMessage(e), "error"));
  useEffect(() => setPage(1), [q, area, who, st, size]);
  const lineOf = useMemo(() => { const m = new Map<string, TrackLine>(); for (const l of p.lines) for (const id of l.siteIds) m.set(id, l); return m; }, [p.lines]);
  return (
    <Loading rec={rec}>
      {(d) => {
        const recce = new Map(d.shops.map((x) => [x.siteId, x]));
        const all = [...shops.values()].map((s) => {
          const l = lineOf.get(s.id); const r = recce.get(s.id);
          return { s, l, r, area: l?.legName ?? s.planArea ?? s.district ?? "-", who: l?.name ?? r?.assignee ?? "Not assigned", status: r?.status ?? "NONE" };
        });
        const areas = [...new Set(all.map((x) => x.area))].sort();
        const whos = [...new Set(all.map((x) => x.who))].sort();
        const needle = q.trim().toLowerCase();
        const rows = all.filter((x) => (!area || x.area === area) && (!who || x.who === who) && (!st || x.status === st) && (!needle || [x.s.name, x.s.location, x.s.district, x.area, x.who].join(" ").toLowerCase().includes(needle)));
        const pages = Math.max(1, Math.ceil(rows.length / size)); const pg = Math.min(page, pages);
        const cnt = (k: string) => all.filter((x) => x.status === k).length;
        const active = [q, area, who, st].filter(Boolean).length;
        return (
          <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
            <SectionHead icon={Store} tone="recce" title={`All shops · ${all.length}`} sub={`${cnt("APPROVED")} approved · ${cnt("SUBMITTED") + cnt("UNDER_REVIEW")} submitted / in review · ${cnt("REWORK_REQUIRED")} rework · ${cnt("IN_PROGRESS") + cnt("NONE")} not done yet`} className="border-b border-border" />
            <div className="flex flex-wrap items-center gap-2.5 px-4 py-3">
              <div className="relative min-w-[220px] flex-[2]"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input aria-label="Search shops" className="rounded-xl pl-9" placeholder="Search shop, location, person…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <div className="w-48 shrink-0"><Select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className="rounded-xl"><option value="">Area: All</option>{areas.map((a) => <option key={a} value={a}>{a}</option>)}</Select></div>
              <div className="w-48 shrink-0"><Select aria-label="Assigned to" value={who} onChange={(e) => setWho(e.target.value)} className="rounded-xl"><option value="">Assigned: All</option>{whos.map((a) => <option key={a} value={a}>{a}</option>)}</Select></div>
              <div className="w-44 shrink-0"><Select aria-label="Recce status" value={st} onChange={(e) => setSt(e.target.value)} className="rounded-xl"><option value="">Recce: All</option>{Object.entries(RECCE_LOOK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></div>
              {active > 0 && <button type="button" onClick={() => { setQ(""); setArea(""); setWho(""); setSt(""); }} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-navy hover:bg-[#F4F7FC]"><RotateCcw className="size-4" aria-hidden /> Reset ({active})</button>}
            </div>
            {rows.length === 0 ? <EmptyState icon={Store} title="No shops match" className="py-8" /> : (
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full text-sm">
                  <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Shop</th><th className={th}>Location</th><th className={th}>Area</th><th className={th}>Assigned to</th><th className={th}>Recce status</th><th className={th}>Submitted</th><th className={cn(th, "text-right")}>Units</th><th className={th}>Approved on</th><th className={th}>Report PDF</th></tr></thead>
                  <tbody>
                    {rows.slice((pg - 1) * size, pg * size).map((x, i) => (
                      <tr key={x.s.id} className="border-t border-border hover:bg-[#F8FAFF]">
                        <td className={td}>{(pg - 1) * size + i + 1}</td>
                        <td className={cn(td, "font-semibold text-navy")}>{x.s.name}</td>
                        <td className={td}>{[x.s.location, x.s.district].filter(Boolean).join(", ") || "–"}</td>
                        <td className={td}>{x.area}</td>
                        <td className={td}>{x.l ? <span className={cn("font-semibold", x.l.kind === "VENDOR" ? "text-vendor" : "text-finance")}>{x.who}</span> : <span className="text-muted-foreground">{x.who}</span>}</td>
                        <td className={td}><Look look={RECCE_LOOK[x.status] ?? RECCE_LOOK.NONE!} />{x.r && x.r.version > 1 && <p className="mt-0.5 text-[10px] text-muted-foreground">Version {x.r.version}</p>}</td>
                        <td className={cn(td, "whitespace-nowrap text-xs")}>{x.r?.submittedAt ? formatDateTime(x.r.submittedAt) : "–"}</td>
                        <td className={cn(td, "text-right tabular-nums")}>{x.r?.units || "–"}</td>
                        <td className={cn(td, "whitespace-nowrap text-xs")}>{x.r?.approvedAt ? formatDate(x.r.approvedAt) : "–"}</td>
                        <td className={td}>
                          {x.r && x.r.reports.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button type="button" onClick={() => openPdf(x.r!.id, x.r!.reports[0]!)} title="Open the latest report PDF" className="inline-flex items-center gap-1 rounded-lg border border-royal/30 bg-[#EEF4FF] px-2 py-1 text-xs font-semibold text-royal hover:bg-[#dfe9ff]"><FileText className="size-3.5" aria-hidden />V{x.r.reports[0]!.versionNo} · {x.r.reports[0]!.lang.toUpperCase()}</button>
                              {x.r.reports.length > 1 && <button type="button" onClick={() => setPdfs({ name: x.s.name, submissionId: x.r!.id, reports: x.r!.reports })} className="text-xs font-semibold text-royal hover:underline">All ({x.r.reports.length})</button>}
                            </div>
                          ) : <span className="text-xs text-muted-foreground">No PDF yet</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows.length > 0 && <div className="border-t border-border px-4 py-3"><Pagination meta={{ page: pg, limit: size, total: rows.length, totalPages: pages }} onPage={setPage} onLimit={setSize} sizes={[25, 50, 100]} /></div>}
            <Modal open={!!pdfs} onOpenChange={(o) => !o && setPdfs(null)} title={pdfs ? `${pdfs.name} · report PDFs` : ""} description="Built on the recce phone for each submitted version; earlier versions are kept">
              {pdfs && (
                <ul className="divide-y divide-border rounded-xl border border-border">
                  {pdfs.reports.map((r, i) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <div>
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-navy">Version {r.versionNo} · {r.lang === "ta" ? "Tamil" : "English"}{i === 0 && <Badge tone="success">Latest</Badge>}</p>
                        <p className="text-[11px] text-muted-foreground">{r.scope.replace(/_/g, " ").toLowerCase()} · {r.at ? formatDateTime(r.at) : "–"} · {Math.max(1, Math.round(r.size / 1024))} KB</p>
                      </div>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => openPdf(pdfs.submissionId, r)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-royal hover:bg-[#EEF4FF]"><Eye className="size-3.5" aria-hidden /> Open</button>
                        <button type="button" onClick={() => openPdf(pdfs.submissionId, r, true)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-navy hover:bg-[#F4F7FC]"><Download className="size-3.5" aria-hidden /> Download</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Modal>
          </section>
        );
      }}
    </Loading>
  );
}

/* ---------------------------------------- Money & bills ---------------------------------------- */

function Ledger({ rows }: { rows: TrackRecords["suspense"] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No suspense allocated yet.</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {rows.map((c) => (
        <article key={c.id} className="rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-navy">{c.person ?? "-"} · {c.area ?? "-"} <span className="font-normal text-muted-foreground">({c.shops} shops)</span></p>
            <Look look={SUS_LOOK[c.status]} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Estimated {inr(c.estimated)} · Allocated <strong className="text-navy">{inr(c.allocated)}</strong> · Issued {inr(c.issued)} · Settled {inr(c.settled)} · Returned {inr(c.returned)} · <span className={cn("font-semibold", c.balance > 0 ? "text-approval" : "text-finance")}>In hand {inr(c.balance)}</span></p>
          {c.remarks && <p className="mt-1 text-xs text-navy">{c.remarks}</p>}
          <ol className="mt-2 space-y-1.5 border-l-2 border-border pl-3">
            {c.history.map((h, i) => (
              <li key={i} className="text-xs"><span className="font-semibold text-navy">{words(h.action)}</span> <span className="text-muted-foreground">· {h.by ?? "-"} · {formatDateTime(h.at)}</span>{h.note && <p className="text-muted-foreground">{h.note}</p>}</li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}

function BillsTable({ rows }: { rows: TrackRecords["bills"] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No bills submitted.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-[#EEF3FB]"><tr><th className={th}>Bill no</th><th className={th}>Person</th><th className={th}>Date</th><th className={cn(th, "text-right")}>Amount</th><th className={th}>Description</th><th className={th}>Files</th><th className={th}>Status</th><th className={th}>Decided by</th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className={cn("border-t border-border", b.status === "REJECTED" && "bg-loss/5")}>
              <td className={cn(td, "whitespace-nowrap font-semibold text-navy")}>{b.billNo}{b.versions > 1 && <p className="text-[10px] font-normal text-muted-foreground">{b.versions} versions</p>}</td>
              <td className={td}>{b.person ?? "-"}</td>
              <td className={cn(td, "whitespace-nowrap text-xs")}>{formatDateTime(b.submittedAt)}</td>
              <td className={cn(td, "text-right font-semibold tabular-nums")}>{inr(b.amount)}</td>
              <td className={cn(td, "max-w-[260px] text-xs")}>{b.description || "–"}</td>
              <td className={td}>{b.files ? <span className="inline-flex items-center gap-1 text-xs"><Paperclip className="size-3.5" aria-hidden />{b.files}</span> : "–"}</td>
              <td className={td}><Look look={BILL_LOOK[b.status]} /></td>
              <td className={cn(td, "text-xs")}>
                {b.status === "REJECTED" ? <><p>{b.rejectedBy ?? "-"} · {b.rejectedAt ? formatDateTime(b.rejectedAt) : "–"}</p>{b.rejectionReason && <p className="text-loss">{b.rejectionReason}</p>}</>
                  : b.approvedBy ? <p>{b.approvedBy} · {b.approvedAt ? formatDateTime(b.approvedAt) : "–"}</p> : <span className="text-muted-foreground">Waiting for Operations</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MoneyTab({ p, rec }: { p: TrackProjectDetail; rec: Rec }) {
  const [who, setWho] = useState("");
  const [st, setSt] = useState("");
  const lines = p.lines.filter((l) => l.kind === "IN_HOUSE");
  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
        <SectionHead icon={Wallet} tone="finance" title="In-house money per person" sub="Plan amount, suspense Operations allocated and issued, what is still in hand, and bills" className="border-b border-border" />
        {!p.staff.length ? <EmptyState icon={Home} title="No in-house people in this plan" className="py-8" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#EEF3FB]"><tr><th className={th}>S.No</th><th className={th}>Person</th><th className={cn(th, "text-right")}>Plan amount</th><th className={cn(th, "text-right")}>Allocated</th><th className={cn(th, "text-right")}>Issued</th><th className={cn(th, "text-right")}>Settled</th><th className={cn(th, "text-right")}>Returned</th><th className={cn(th, "text-right")}>In hand</th><th className={th}>Bills</th><th className={cn(th, "text-right")}>Pending</th><th className={cn(th, "text-right")}>Rejected</th></tr></thead>
              <tbody>
                {p.staff.map((s, i) => (
                  <tr key={s.id} className="border-t border-border">
                    <td className={td}>{i + 1}</td><td className={cn(td, "font-semibold text-finance")}>{s.name}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{inr(lines.filter((l) => l.id === s.id).reduce((a, l) => a + l.amount, 0))}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.allocated)}</td><td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.issued)}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.settled)}</td><td className={cn(td, "text-right tabular-nums")}>{inr(s.suspense.returned)}</td>
                    <td className={cn(td, "text-right font-bold tabular-nums", s.suspense.balance > 0 ? "text-approval" : "text-finance")}>{inr(s.suspense.balance)}</td>
                    <td className={td}><BillsCell b={s.bills} /></td>
                    <td className={cn(td, "text-right tabular-nums")}>{inr(s.bills.pending)}</td><td className={cn(td, "text-right tabular-nums text-loss")}>{inr(s.bills.rejected)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t-2 border-border bg-[#F8FAFC] font-bold text-navy">
                <td className={td} /><td className={td}>Total</td><td className={cn(td, "text-right tabular-nums")}>{inr(p.inHouse)}</td>
                <td className={cn(td, "text-right tabular-nums")}>{inr(p.suspense.allocated)}</td><td className={cn(td, "text-right tabular-nums")}>{inr(p.suspense.issued)}</td>
                <td className={cn(td, "text-right tabular-nums")}>{inr(p.suspense.settled)}</td><td className={cn(td, "text-right tabular-nums")}>{inr(p.suspense.returned)}</td>
                <td className={cn(td, "text-right tabular-nums")}>{inr(p.suspense.balance)}</td><td className={td}><BillsCell b={p.bills} /></td>
                <td className={cn(td, "text-right tabular-nums")}>{inr(p.bills.pending)}</td><td className={cn(td, "text-right tabular-nums")}>{inr(p.bills.rejected)}</td>
              </tr></tfoot>
            </table>
          </div>
        )}
      </section>
      <Loading rec={rec}>
        {(d) => {
          const people = [...new Map(d.bills.map((b) => [b.userId, b.person ?? "-"])).entries()];
          const bills = d.bills.filter((b) => (!who || b.userId === who) && (!st || b.status === st));
          return (
            <>
              <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
                <SectionHead icon={FileText} tone="royal" title={`Bills · ${d.bills.length}`} sub="Every bill the in-house people sent from the mobile app and what Operations decided" className="border-b border-border"
                  right={<div className="flex flex-wrap gap-2">
                    <div className="w-44"><Select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)} className="rounded-xl"><option value="">Person: All</option>{people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></div>
                    <div className="w-40"><Select aria-label="Bill status" value={st} onChange={(e) => setSt(e.target.value)} className="rounded-xl"><option value="">Status: All</option>{Object.entries(BILL_LOOK).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></div>
                  </div>} />
                <div className="p-4"><BillsTable rows={bills} /></div>
              </section>
              <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
                <SectionHead icon={Wallet} tone="approval" title="Suspense ledger" sub="Every allocation: allocated, issued, settled by bills, returned, with who did it and when" className="border-b border-border" />
                <div className="p-4"><Ledger rows={d.suspense} /></div>
              </section>
            </>
          );
        }}
      </Loading>
    </div>
  );
}

/* ---------------------------------------- Activity ---------------------------------------- */

export function ActivityTab({ rec }: { rec: Rec }) {
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  return (
    <Loading rec={rec}>
      {(d) => {
        const kinds = [...new Set(d.activity.map((a) => a.entity))].sort();
        const needle = q.trim().toLowerCase();
        const rows = d.activity.filter((a) => (!kind || a.entity === kind) && (!needle || [a.action, a.reason, a.user, a.entity].join(" ").toLowerCase().includes(needle)));
        return (
          <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
            <SectionHead icon={Activity} tone="royal" title="Activity log" sub="Newest first (last 300 events): plan, decisions, shops, suspense, bills, recce" className="border-b border-border"
              right={<div className="flex flex-wrap gap-2">
                <div className="relative w-56"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input aria-label="Search activity" className="rounded-xl pl-9" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                <div className="w-44"><Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-xl"><option value="">Type: All</option>{kinds.map((k) => <option key={k} value={k}>{k}</option>)}</Select></div>
              </div>} />
            {rows.length === 0 ? <EmptyState icon={Activity} title="No activity" className="py-8" /> : (
              <ol className="max-h-[640px] space-y-0 overflow-auto px-4 py-3">
                {rows.map((a) => (
                  <li key={a.id} className="relative border-l-2 border-border py-2 pl-5">
                    <span className="absolute -left-[7px] top-3.5 size-3 rounded-full border-2 border-white bg-royal" aria-hidden />
                    <p className="text-sm"><span className="font-semibold text-navy">{words(a.action)}</span> <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{a.entity}</span></p>
                    {a.reason && <p className="text-xs text-navy">{a.reason}</p>}
                    <p className="text-[11px] text-muted-foreground">{a.user ?? "-"}{a.role ? ` (${words(a.role)})` : ""} · {formatDateTime(a.at)}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      }}
    </Loading>
  );
}
