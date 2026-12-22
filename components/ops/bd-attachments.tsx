"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Eye, FileSpreadsheet, Paperclip, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { FileTypeIcon } from "@/components/upload/file-drop";
import { FilePreviewDialog } from "@/components/upload/file-preview-dialog";
import { isSheet } from "@/components/upload/sheet-preview";
import { ImportWizard } from "@/components/sites/import-wizard";
import { AttachmentChip } from "@/components/sales/order-comments";
import type { FileRef } from "@/lib/api/files";
import { useProjectHandover } from "@/lib/api/recce";
import { errorMessage } from "@/lib/api";
import { downloadFile, useProjectFiles, type StoredFile } from "@/lib/api/pipeline";
import type { Project } from "@/lib/api/projects";
import { FileActions } from "@/components/upload/file-actions";
import { formatBytes, formatDateTime } from "@/lib/format";
import { MeasurementCheck } from "./measurement-check";

/**
 * The files BD attached to the project. Operations opens the Excel right here, and "Extract shops" turns its rows into
 * editable shop records in one step (the columns are matched automatically). No download and re-upload.
 */
export function BdAttachments({ project, canEdit, readOnly }: { project: Project; canEdit: boolean; readOnly: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const files = useProjectFiles(project._id, "BD_CLIENT_DETAILS");
  const [preview, setPreview] = useState<StoredFile | null>(null);
  const [extract, setExtract] = useState<StoredFile | null>(null);
  const handover = useProjectHandover(project._id).data;
  // Every file of the Client Servicing workflow (server list with sources); older responses: shop Excel, SO and chat files.
  const fromCs: (FileRef & { source?: string })[] = handover?.files ?? [
    ...(handover?.documents ?? []).map((d) => d.file),
    ...(handover?.soDocuments ?? []),
    ...(handover?.messages ?? []).flatMap((m) => m.attachments ?? []),
  ].filter((f, i, a) => f?.fileId && a.findIndex((x) => x.fileId === f.fileId) === i);
  const list = files.data ?? [];
  // 2026-12-21: a shop list whose slot is fully extracted shows "Extracted" (Extract again stays as a small link).
  const slotOfSource = (src?: string) => { if (!src) return null; const m = /Slot (\d+)/.exec(src); return m ? Number(m[1]) : /^Shop list \(/.test(src) ? 1 : null; };
  // 2026-12-22: a Slot 2+ list with no shop extracted yet (New Slot banner): its row is highlighted.
  const newSlot = (src?: string) => { const n = slotOfSource(src); const c = n != null && n > 1 ? handover?.slotCounts?.find((x) => x.slot === n) : undefined; return !!c && c.shops > 0 && c.extracted === 0; };
  const doneSlot = (src?: string) => { const n = slotOfSource(src); const c = n != null ? handover?.slotCounts?.find((x) => x.slot === n) : undefined; return c && c.shops > 0 && c.extracted >= c.shops ? n : null; };
  const sheets = list.filter((f) => isSheet(f.originalName));
  // "Shop + measurement" projects need width / height in the Excel; the check warns when it is missing.
  const needsMeasurement = project.requirementType === "SHOP_MEASUREMENT";

  return (
    <section aria-label={handover ? "Attachments from Client Servicing" : "Attachments from BD"} className="rounded-xl border border-border bg-surface shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-navy"><Paperclip className="size-4 text-royal" aria-hidden /> Attachments from {handover ? "Client Servicing" : "BD"} <span className="rounded-full bg-[#eef4ff] px-2 py-0.5 text-xs font-semibold text-royal">{list.length + fromCs.length}</span></h3>
        {canEdit && !readOnly && sheets.length > 0 && <p className="text-xs text-muted-foreground">Open a sheet, then press <strong>Extract shops</strong> to edit its rows here.</p>}
      </div>
      {files.isPending ? (
        <RowsSkeleton rows={2} className="p-4" />
      ) : files.isError ? (
        <ErrorState error={files.error} onRetry={() => files.refetch()} />
      ) : list.length === 0 && fromCs.length === 0 ? (
        <EmptyState title="BD has not attached any files" description="When BD attaches the client's shop list it appears here." />
      ) : (
        <ul className="divide-y divide-border">
          {list.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <FileTypeIcon kind={f.kind} name={f.originalName} />
              <button type="button" onClick={() => setPreview(f)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-medium text-foreground hover:underline">{f.originalName}</span>
                <span className="block text-xs text-muted-foreground">{formatBytes(f.size)} · {formatDateTime(f.createdAt)}</span>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="icon" variant="outline" aria-label={`View ${f.originalName}`} title="View" onClick={() => setPreview(f)}><Eye className="size-4" aria-hidden /></Button>
                <Button size="icon" variant="outline" aria-label={`Download ${f.originalName}`} title="Download" onClick={() => downloadFile(f.id).catch((e) => toast(errorMessage(e), "error"))}><Download className="size-4" aria-hidden /></Button>
                {canEdit && !readOnly && isSheet(f.originalName) && (
                  <Button size="sm" className="bg-finance hover:bg-finance/90" onClick={() => setExtract(f)}><Wand2 className="size-4" aria-hidden /> Extract shops</Button>
                )}
              </div>
              {needsMeasurement && isSheet(f.originalName) && <div className="w-full"><MeasurementCheck fileId={f.id} name={f.originalName} /></div>}
            </li>
          ))}
        </ul>
      )}
      {fromCs.length > 0 && (
        <div className="border-t border-border">
          <h4 className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Documents shared with the handover (Client Servicing) · {fromCs.length}</h4>
          <ul className="divide-y divide-border">
            {fromCs.map((f) => (
              <li key={f.fileId} className={"flex flex-wrap items-center gap-3 px-4 py-2.5" + (newSlot(f.source) ? " bg-[#FFF8F0] ring-2 ring-inset ring-[#FDBA74]" : "")}>
                <span className="min-w-0 flex-1"><AttachmentChip file={f} source={{ projectId: project._id }} /></span>
                {newSlot(f.source) && <span className="shrink-0 rounded-full bg-[#F97316] px-2 py-0.5 text-xs font-bold text-white">New</span>}
                {f.source && <span className="shrink-0 rounded-full bg-[#eef4ff] px-2 py-0.5 text-xs font-medium text-royal">{f.source}</span>}
                <FileActions file={f} source={{ projectId: project._id }} />
                {canEdit && !readOnly && isSheet(f.name ?? "") && (doneSlot(f.source) != null ? (
                  <span className="flex items-center gap-2">
                    <span className="flex items-center gap-1 rounded-full bg-finance/10 px-2.5 py-1 text-xs font-semibold text-finance"><CheckCircle2 className="size-3.5" aria-hidden /> Extracted</span>
                    <Button size="sm" variant="ghost" title="The shops of this slot are already in the project; extracting again only updates them" onClick={() => setExtract({ id: f.fileId, originalName: f.name ?? "shop-list.xlsx" } as StoredFile)}>Extract again</Button>
                  </span>
                ) : <Button size="sm" className="bg-finance hover:bg-finance/90" onClick={() => setExtract({ id: f.fileId, originalName: f.name ?? "shop-list.xlsx" } as StoredFile)}><Wand2 className="size-4" aria-hidden /> Extract shops</Button>)}
              {needsMeasurement && isSheet(f.name ?? "") && <div className="w-full"><MeasurementCheck fileId={f.fileId} name={f.name ?? "shop-list.xlsx"} source={{ projectId: project._id }} /></div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(handover?.slotCounts?.length ?? 0) > 1 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5 text-xs">
          <span className="font-semibold text-navy">Shop slots:</span>
          {handover!.slotCounts!.map((c) => (
            <span key={c.slot} className={`rounded-full px-2.5 py-0.5 font-medium ${c.extracted >= c.shops ? "bg-finance/10 text-finance" : "bg-warning/10 text-warning"}`}>
              Slot {c.slot}: {c.extracted} / {c.shops} extracted
            </span>
          ))}
        </div>
      )}
      {sheets.length === 0 && list.length > 0 && <p className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground"><FileSpreadsheet className="size-4" aria-hidden /> No Excel or CSV among these files, so add the shops by hand below.</p>}
      <FilePreviewDialog file={preview} onClose={() => setPreview(null)} />
      {extract && (
        <ImportWizard
          projectId={project._id}
          defaultScenario={project.requirement?.siteDataScenario ?? "MEASUREMENT_REQUIRED"}
          fromFile={{ id: extract.id, name: extract.originalName }}
          onClose={() => { setExtract(null); router.refresh(); }}
          onViewSites={() => setExtract(null)}
        />
      )}
    </section>
  );
}
