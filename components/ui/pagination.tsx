import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import type { PageMeta } from "@/lib/api";
import { formatNumber } from "@/lib/format";

/** Page numbers to show: first, last and two around the current page; 0 marks a gap. */
function pageList(page: number, total: number): number[] {
  const keep = [...new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total))].sort((a, b) => a - b);
  return keep.flatMap((p, i) => (i > 0 && p - keep[i - 1]! > 1 ? [0, p] : [p]));
}

/** Page sizes offered by lists that let the user choose how many rows to see. */
export const PAGE_SIZES = [10, 40, 50, 100] as const;

/** Pass `onLimit` to add the "rows per page" choice (10, 40, 50, 100); the caller resets to page 1 and refetches. */
export function Pagination({ meta, onPage, onLimit, sizes = PAGE_SIZES, numbers, noun }: { meta?: PageMeta; onPage: (p: number) => void; onLimit?: (limit: number) => void; sizes?: readonly number[]; /** 2026-12-22 (opt-in): page number buttons. */ numbers?: boolean; /** 2026-12-22 (opt-in): "Showing 1-10 of 45 <noun>". */ noun?: string }) {
  if (!meta) return null;
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.page * meta.limit, meta.total);
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-muted-foreground" aria-live="polite">
          {noun ? "Showing " : ""}{formatNumber(from)}-{formatNumber(to)} of {formatNumber(meta.total)}{noun ? ` ${noun}` : ""}
        </p>
        {onLimit && (
          <label className="flex items-center gap-1.5 text-muted-foreground">
            Rows per page
            <Select aria-label="Rows per page" value={meta.limit} onChange={(e) => onLimit(Number(e.target.value))} wrapperClassName="w-20" className="h-8 rounded-md">
              {sizes.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> Prev
        </Button>
        {numbers ? (
          pageList(meta.page, meta.totalPages).map((p, i) => p === 0
            ? <span key={`gap-${i}`} className="px-1 text-muted-foreground">…</span>
            : <Button key={p} variant={p === meta.page ? "default" : "outline"} size="sm" className="min-w-8 px-2" aria-current={p === meta.page ? "page" : undefined} onClick={() => p !== meta.page && onPage(p)}>{p}</Button>)
        ) : (
          <span className="px-2 text-muted-foreground">
            Page {meta.page} / {meta.totalPages}
          </span>
        )}
        <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
          Next <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
