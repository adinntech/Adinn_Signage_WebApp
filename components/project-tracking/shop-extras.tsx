"use client";

import { useState, type ReactNode } from "react";
import { Download, Expand, FileText, IdCard, Layers, Mail, Phone, ExternalLink, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { allUnits, DecisionChip, nameHasSide, UnitBadge, unitName } from "@/components/unit-review/unit-shared";
import { errorMessage } from "@/lib/api";
import { openSubmissionReport, submissionReportUrl, useSubmissionReports, type RecceReport, type Workspace } from "@/lib/api/recceReview";
import { fmtAt, RED } from "./ui";
import { useApprovalView } from "./approval-view";
import { clientUnitKey } from "./client-approval";
import { useClientBoards } from "@/lib/api/projectTracking";

/** Shop Information extras of Recce Tracking: the units summary, the sales manager contact and the report PDFs the phone made (all read only). */

/** "GSB Board (Glow Sign Board)" → "GSB Board". */
const shortName = (n: string) => n.replace(/\s*\(.*\)\s*$/, "").trim() || n;

/** Compact card per unit: board, side + unit number, version, OPS / CS decision and status, with an approval progress bar. */
export function UnitsSummary({ w }: { w: Workspace }) {
  // 2026-12-22: Approval view: team = units approved by Operations / CS, client = units the client approved.
  const view = useApprovalView();
  const clientQ = useClientBoards(view === "client" && w.shop?.id ? w.project.id : null);
  const clientOk = (bk: string, fk?: string | null) => clientQ.data?.shops.find((s) => s.siteId === w.shop?.id)?.units.find((u) => u.key === clientUnitKey(bk, fk))?.status === "APPROVED";
  const every = allUnits(w);
  const units = view === "team" ? every.filter((x) => x.unit.status === "APPROVED") : view === "client" ? every.filter((x) => clientOk(x.board.key, x.unit.fieldKey)) : every;
  const approved = units.filter((x) => x.unit.status === "APPROVED").length;
  const pct = units.length ? Math.round((approved / units.length) * 100) : 0;
  return (
    <section className="rounded-2xl border border-[#EEF0F3] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-bold text-[#111827]"><Layers className="size-4" style={{ color: RED }} aria-hidden />Units{view === "client" || view === "team" ? ` · ${units.length} of ${every.length} ${view === "client" ? "client" : "Operations"} approved` : units.length ? ` · ${approved} of ${units.length} approved` : ""}</h3>
        {units.length > 0 && <span className="text-xs font-semibold text-[#6B7280]">{pct}%</span>}
      </div>
      {units.length > 0 && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F1F5F9]" role="progressbar" aria-valuemin={0} aria-valuemax={units.length} aria-valuenow={approved} aria-label="Units approved">
          <div className="h-full rounded-full bg-[#16A34A] transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      {!units.length ? <p className="mt-2 text-xs text-[#6B7280]">{every.length ? `No ${view === "client" ? "client-approved" : "Operations-approved"} units in this shop.` : "No units submitted yet."}</p> : (
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {units.map(({ board, unit }) => {
            const reviews = unit.versions.at(-1)?.reviews ?? [];
            const chips = (["OPS", "CS"] as const).map((st) => {
              const r = reviews.find((x) => x.stage === st);
              // A stage that is not needed for this unit shows no chip.
              return r && r.decision !== "VOID" ? <DecisionChip key={st} stage={st} decision={r.decision} /> : null;
            });
            return (
              <li key={`${board.key}/${unit.key}`} className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#EEF0F3] bg-[#FAFBFC] p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#6B7280]" title={board.name}>{shortName(board.name)}</p>
                    <p className="text-sm font-bold text-[#111827]">
                      {unitName(unit)}
                      {board.sideType && !nameHasSide(unit) && <span className="ml-1 font-medium text-[#6B7280]">· {board.sideType === "DOUBLE" ? "Double Side" : "Single Side"}</span>}
                    </p>
                  </div>
                  <UnitBadge status={unit.status} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[11px] font-bold text-[#374151]">{unit.currentVersion ? `V${unit.currentVersion}` : "Not submitted"}</span>
                  {chips}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Card({ icon: Icon, title, children }: { icon: typeof FileText; title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#EEF0F3]">
      <h3 className="flex items-center gap-2.5 bg-gradient-to-r from-[#FEF2F2] via-[#FFF7F7] to-white px-4 py-2.5 text-sm font-bold text-[#111827]"><Icon className="size-4" style={{ color: RED }} aria-hidden />{title}</h3>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function SalesManagerCard({ w }: { w: Workspace }) {
  const sm = w.salesManager;
  const [zoom, setZoom] = useState(false);
  return (
    <Card icon={UserRound} title="Sales Manager">
      {!sm ? <p className="text-xs text-[#6B7280]">No sales manager details added by the recce person.</p> : (
        <div className="flex flex-wrap gap-4">
          <dl className="min-w-0 flex-1 space-y-2.5 text-sm">
            <div className="flex gap-2"><UserRound className="mt-0.5 size-4 shrink-0 text-[#6B7280]" aria-hidden /><div><dt className="sr-only">Name</dt><dd className="font-semibold text-[#111827]">{sm.name || "-"}</dd></div></div>
            <div className="flex gap-2"><Phone className="mt-0.5 size-4 shrink-0 text-[#6B7280]" aria-hidden /><div><dt className="sr-only">Phone</dt><dd>{sm.phone ? <a href={`tel:${sm.phone}`} className="font-medium text-[#2563EB] hover:underline">{sm.phone}</a> : "-"}</dd></div></div>
            <div className="flex min-w-0 gap-2"><Mail className="mt-0.5 size-4 shrink-0 text-[#6B7280]" aria-hidden /><div className="min-w-0"><dt className="sr-only">Email</dt><dd className="break-all">{sm.email ? <a href={`mailto:${sm.email}`} className="font-medium text-[#2563EB] hover:underline">{sm.email}</a> : "-"}</dd></div></div>
            {sm.updatedAt && <p className="text-xs text-[#9CA3AF]">Updated {fmtAt(sm.updatedAt)}</p>}
          </dl>
          <div className="w-40 shrink-0">
            <p className="mb-1 flex items-center gap-1 text-xs text-[#6B7280]"><IdCard className="size-3.5" aria-hidden />Visiting card</p>
            {sm.cardUrl ? (
              <button type="button" onClick={() => setZoom(true)} className="group relative block w-full overflow-hidden rounded-xl border border-[#EEF0F3] focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="Preview visiting card">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                <img src={sm.cardUrl} alt="Sales manager visiting card" loading="lazy" className="aspect-[16/10] w-full bg-[#F8FAFC] object-cover" />
                <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-3.5" /></span>
              </button>
            ) : <div className="grid aspect-[16/10] place-items-center rounded-xl border border-dashed border-[#E5E7EB] bg-[#F9FAFB] text-[11px] text-[#9CA3AF]">Not added</div>}
          </div>
        </div>
      )}
      {sm?.cardUrl && (
        <Modal open={zoom} onOpenChange={setZoom} className="max-w-4xl" title="Visiting card" description={sm.name || undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
          <img src={sm.cardUrl} alt="Sales manager visiting card" className="mx-auto max-h-[75dvh] w-auto max-w-full rounded-lg object-contain" />
        </Modal>
      )}
    </Card>
  );
}

const sizeOf = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** `compact`: small panel version (shop marker card on the map): smaller type, name under the title, no outer card chrome. */
export function RecceReports({ id, compact = false }: { id: string; compact?: boolean }) {
  const q = useSubmissionReports(id);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<{ r: RecceReport; url: string } | null>(null);
  const run = async (r: RecceReport, download: boolean) => {
    setBusy(`${r.id}:${download}`);
    try {
      if (download) await openSubmissionReport(id, r, true);
      else setView({ r, url: await submissionReportUrl(id, r) });
    } catch (e) { toast(errorMessage(e), "error"); } finally { setBusy(null); }
  };
  const closeView = () => { if (view) URL.revokeObjectURL(view.url); setView(null); };
  const list = q.data ?? [];
  const modal = view ? (
    <Modal open onOpenChange={(o) => !o && closeView()} className="h-[90dvh] max-w-5xl" title={`V${view.r.versionNo} · ${view.r.scope === "SHOP" ? "Shop report" : view.r.scope}`} description={view.r.name}
      headerAction={<Button size="sm" variant="outline" loading={busy === `${view.r.id}:true`} onClick={() => run(view.r, true)}><Download className="size-3.5" aria-hidden /> Download</Button>}>
      <iframe src={view.url} title={view.r.name} className="h-full min-h-[60dvh] w-full rounded-lg border border-[#EEF0F3]" />
    </Modal>
  ) : null;
  if (compact) {
    return (
      <section className="rounded-xl border border-[#EEF0F3] p-2.5" aria-label="Recce Report PDF">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#102449]"><FileText className="size-4" style={{ color: RED }} aria-hidden />Recce Report PDF{list.length ? ` (${list.length})` : ""}</h3>
        {q.isLoading ? <p className="mt-1 text-xs text-[#6B7280]">Loading reports…</p>
          : q.isError ? <p className="mt-1 text-xs text-[#B91C1C]">{errorMessage(q.error)}</p>
          : !list.length ? <p className="mt-1 text-xs text-[#6B7280]">No report PDF yet. The phone uploads it after the recce is submitted.</p>
          : (
            <ul className="mt-1.5 space-y-1.5">
              {list.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-lg border border-[#EEF0F3] bg-white px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <span className="rounded bg-[#111827] px-1 py-px text-[10px] font-bold text-white">V{r.versionNo}</span>
                      <span className="truncate">{r.scope === "SHOP" ? "Shop report" : r.scope} · {r.lang === "ta" ? "Tamil" : "English"}</span>
                    </p>
                    <p className="truncate text-[11px] text-[#6B7280]" title={r.name}>{r.name}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" loading={busy === `${r.id}:false`} onClick={() => run(r, false)}><ExternalLink className="size-3" aria-hidden /> View</Button>
                    <Button size="sm" variant="outline" className="h-7 px-2" loading={busy === `${r.id}:true`} onClick={() => run(r, true)} aria-label={`Download ${r.name}`}><Download className="size-3" aria-hidden /></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        {modal}
      </section>
    );
  }
  return (
    <Card icon={FileText} title={`Recce Report PDF${list.length ? ` (${list.length})` : ""}`}>
      {q.isLoading ? <p className="text-xs text-[#6B7280]">Loading reports…</p>
        : q.isError ? <p className="text-xs text-[#B91C1C]">{errorMessage(q.error)}</p>
        : !list.length ? <p className="text-xs text-[#6B7280]">No report PDF yet. The phone uploads it after the recce is submitted.</p>
        : (
          <ul className="max-h-72 space-y-2 overflow-y-auto overscroll-contain pr-1">
            {list.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#EEF0F3] px-3 py-2">
                <FileText className="size-5 shrink-0" style={{ color: RED }} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[#111827]">
                    <span className="rounded-md bg-[#111827] px-1.5 py-0.5 text-[11px] font-bold text-white">V{r.versionNo}</span>
                    {r.scope === "SHOP" ? "Shop report" : r.scope} · {r.lang === "ta" ? "Tamil" : "English"}
                  </p>
                  <p className="truncate text-xs text-[#6B7280]" title={r.name}>{r.name} · {sizeOf(r.size)} · {fmtAt(r.uploadedAt)}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" loading={busy === `${r.id}:false`} onClick={() => run(r, false)}><ExternalLink className="size-3.5" aria-hidden /> View</Button>
                  <Button size="sm" variant="outline" loading={busy === `${r.id}:true`} onClick={() => run(r, true)} aria-label={`Download ${r.name}`}><Download className="size-3.5" aria-hidden /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      {view && (
        <Modal open onOpenChange={(o) => !o && closeView()} className="h-[90dvh] max-w-5xl" title={`V${view.r.versionNo} · ${view.r.scope === "SHOP" ? "Shop report" : view.r.scope}`} description={view.r.name}
          headerAction={<Button size="sm" variant="outline" loading={busy === `${view.r.id}:true`} onClick={() => run(view.r, true)}><Download className="size-3.5" aria-hidden /> Download</Button>}>
          <iframe src={view.url} title={view.r.name} className="h-full min-h-[60dvh] w-full rounded-lg border border-[#EEF0F3]" />
        </Modal>
      )}
    </Card>
  );
}
