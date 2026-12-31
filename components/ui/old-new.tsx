import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** An old value against its new one, the same everywhere: old struck through in red, new in green (amber while it waits for approval). */
export const OLD_CHIP = "max-w-full break-words rounded-md bg-rose-50 px-2 py-0.5 text-rose-700 line-through decoration-rose-400 ring-1 ring-inset ring-rose-200";
export const NEW_CHIP = "max-w-full break-words rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200";
const WAITING_CHIP = "max-w-full break-words rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-200";

export function OldNew({ old, now, className }: { old?: string | null; now?: string | null; className?: string }) {
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-1.5", className)}>
      {old && <span className={OLD_CHIP}><span className="sr-only">Old value: </span>{old}</span>}
      {old && now && <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
      {now && <span className={now.includes("(waiting for approval)") ? WAITING_CHIP : NEW_CHIP}><span className="sr-only">New value: </span>{now}</span>}
    </span>
  );
}
