"use client";

import { useState } from "react";
import { ChevronDown, FileSpreadsheet, FileText, Loader2, Presentation } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/toast";
import { downloadTrackingExport, type TrackExport } from "@/lib/api/projectTracking";
import { cn } from "@/lib/utils";

const BTN = "inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60";

/** Selected project's downloads: PDF (all shops), Excel and PPT (fully approved shops, Adinn / Lisha template). */
export function ExportBar({ projectId, code }: { projectId: string; code: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState<TrackExport | null>(null);
  const run = async (kind: TrackExport) => {
    if (busy) return;
    setBusy(kind);
    try {
      await downloadTrackingExport(projectId, kind, code);
      toast("Download ready");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not generate the file", "error");
    } finally {
      setBusy(null);
    }
  };
  const spin = (k: TrackExport | "ppt", Icon: typeof FileText) =>
    busy === k || (k === "ppt" && busy?.startsWith("ppt")) ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Icon className="size-4" aria-hidden />;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#EEF0F3] bg-white px-4 py-2.5 shadow-sm">
      <span className="mr-auto text-sm font-semibold text-[#111827]">Export <span className="font-normal text-[#6B7280]">· {code}</span></span>
      <button type="button" onClick={() => run("pdf")} disabled={!!busy} className={cn(BTN, "border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]")} title="All shops with boards, measurements, photos and approvals">
        {spin("pdf", FileText)}Download PDF
      </button>
      <button type="button" onClick={() => run("excel")} disabled={!!busy} className={cn(BTN, "border-[#BBF7D0] text-[#047857] hover:bg-[#F0FDF4]")} title="Fully approved shops only">
        {spin("excel", FileSpreadsheet)}Download Excel
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!!busy}>
          <button type="button" className={cn(BTN, "border-[#FED7AA] text-[#C2410C] hover:bg-[#FFF7ED]")} title="Fully approved shops only">
            {spin("ppt", Presentation)}Download PPT<ChevronDown className="size-3.5" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem onSelect={() => run("ppt-adinn")}><Presentation className="size-4 text-[#C2410C]" aria-hidden />Adinn Template</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run("ppt-lisha")}><Presentation className="size-4 text-[#C2410C]" aria-hidden />Lisha Template</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
