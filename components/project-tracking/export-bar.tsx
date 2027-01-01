"use client";

import { useState } from "react";
import { BadgeCheck, ChevronDown, FileSpreadsheet, FileText, Loader2, Presentation, Users } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/toast";
import { useApprovalView } from "./approval-view";
import { downloadTrackingExport, type ExportScope, type TrackExport } from "@/lib/api/projectTracking";
import { cn } from "@/lib/utils";

const BTN = "inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60";
const SCOPES: { scope: ExportScope; label: string; icon: typeof Users }[] = [
  { scope: "team", label: "Team approved (Operations / CS)", icon: Users },
  { scope: "client", label: "Client approved", icon: BadgeCheck },
];
/** 2026-12-31: PPT only: client approved + cancelled boards, each slide with its tag. */
const TAGGED: (typeof SCOPES)[number] = { scope: "decided", label: "Client approved / cancelled (with tags)", icon: BadgeCheck };

/** Selected project's downloads: Excel estimate and PPT (Adinn / Lisha template), for team-approved boards or client-approved boards. */
export function ExportBar({ projectId, code, client }: { projectId: string; code: string; client?: string | null }) {
  const toast = useToast();
  // 2026-12-22: Approval view: Operations approved -> team files only, Client approved -> client files only, All -> both.
  const view = useApprovalView();
  const scopes = SCOPES.filter((s) => !view || view === "all" || s.scope === view);
  const pptScopes = !view || view === "all" || view === "client" ? [...scopes, TAGGED] : scopes;
  const [busy, setBusy] = useState<TrackExport | null>(null);
  const run = async (kind: TrackExport, scope: ExportScope) => {
    if (busy) return;
    setBusy(kind);
    try {
      await downloadTrackingExport(projectId, kind, code, scope, client);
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
      {/* Download PDF hidden (2026-12-08); the PDF export still exists on the server. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!!busy}>
          <button type="button" className={cn(BTN, "border-[#BBF7D0] text-[#047857] hover:bg-[#F0FDF4]")}>
            {spin("excel", FileSpreadsheet)}Download Excel<ChevronDown className="size-3.5" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-64">
          {scopes.map(({ scope, label, icon: Icon }) => (
            <DropdownMenuItem key={scope} onSelect={() => run("excel", scope)}><Icon className="size-4 text-[#047857]" aria-hidden />{label}</DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={!!busy}>
          <button type="button" className={cn(BTN, "border-[#FED7AA] text-[#C2410C] hover:bg-[#FFF7ED]")}>
            {spin("ppt", Presentation)}Download PPT<ChevronDown className="size-3.5" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        {/* 2026-12-31: three sections now: a fixed height that scrolls, never taller than the room on screen. */}
        <DropdownMenuContent align="end" className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height,20rem))] min-w-64 overflow-y-auto overscroll-contain">
          {pptScopes.map(({ scope, label }, i) => (
            <div key={scope}>
              {i > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{label}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => run("ppt-adinn", scope)}><Presentation className="size-4 text-[#C2410C]" aria-hidden />Adinn Template</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run("ppt-lisha", scope)}><Presentation className="size-4 text-[#C2410C]" aria-hidden />Lisha Template</DropdownMenuItem>
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
