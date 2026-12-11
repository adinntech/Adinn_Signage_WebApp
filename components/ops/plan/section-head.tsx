import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type HeadTone = "royal" | "loss" | "recce" | "finance" | "vendor" | "approval";
const TONE: Record<HeadTone, string> = {
  royal: "bg-[#eef4ff] text-royal",
  loss: "bg-[#fdecec] text-loss",
  recce: "bg-[#dcf7f3] text-recce",
  finance: "bg-[#e7f9ef] text-finance",
  vendor: "bg-[#f1e6ff] text-vendor",
  approval: "bg-[#fff0e0] text-approval",
};

/** Section title used across the Allocate shops step: tinted icon box, title, one-line hint and optional right-side content. */
export function SectionHead({ icon: Icon, tone = "royal", title, sub, right, className }: { icon: LucideIcon; tone?: HeadTone; title: ReactNode; sub?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3 px-4 py-3.5", className)}>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", TONE[tone])}><Icon className="size-5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <h3 className={cn("text-[17px] font-bold leading-tight", tone === "loss" ? "text-loss" : "text-navy")}>{title}</h3>
        {sub && <p className="mt-0.5 text-[13px] text-muted-foreground">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
