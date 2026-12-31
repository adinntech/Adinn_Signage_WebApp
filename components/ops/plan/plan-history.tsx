"use client";

import { ArrowRight, Layers, MapPin, TrendingDown, TrendingUp } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { usePlanHistory, type PlanHistoryRow } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Who changed what in the recce plan. One card per save (who, role, date and time, what kind), the changes grouped by area, the old value as a
 * struck-through red badge and the new one as a green badge. Used by the planning drawer, the admin journey view and each route card.
 */

type Change = PlanHistoryRow["changes"][number];
interface Line { label: string; old: string | null; now: string | null; suggestion: boolean; delta: number | null }

const ACTIONS: Record<string, { label: string; tone: string }> = {
  COST_SUGGEST_APPLY: { label: "Plan saved", tone: "bg-blue-100 text-blue-800" },
  PLAN_CHOOSE: { label: "Vendor changed", tone: "bg-violet-100 text-violet-800" },
  PLAN_VENDOR_RATE: { label: "Vendor rate changed", tone: "bg-fuchsia-100 text-fuchsia-800" },
  PLAN_TRIP_EDIT: { label: "Trip, travel & stay", tone: "bg-amber-100 text-amber-800" },
  PLAN_FAR_PRICE: { label: "Travelling cost", tone: "bg-teal-100 text-teal-800" },
  PLAN_SHOPS_EDIT: { label: "Shops edited", tone: "bg-indigo-100 text-indigo-800" },
  PLAN_SPLIT_TO_VENDOR: { label: "Share moved to vendor", tone: "bg-violet-100 text-violet-800" },
  COST_ASSIGN: { label: "Assigned", tone: "bg-emerald-100 text-emerald-800" },
  COST_ASSIGN_LOGIN: { label: "Given to recce logins", tone: "bg-emerald-100 text-emerald-800" },
  COST_APPROVAL_REQUEST: { label: "Sent for approval", tone: "bg-orange-100 text-orange-800" },
  COST_APPROVAL: { label: "Approval", tone: "bg-orange-100 text-orange-800" },
  PLAN_HEAD_DECISION: { label: "Head decision", tone: "bg-orange-100 text-orange-800" },
  PLAN_CMD_DECISION: { label: "CMD decision", tone: "bg-orange-100 text-orange-800" },
  CLIENT_COST_DECISION: { label: "Client decision", tone: "bg-orange-100 text-orange-800" },
  COST_SYNC: { label: "Areas read from shops", tone: "bg-slate-100 text-slate-700" },
};

const LABELS: Record<string, string> = { added: "Shops added", removed: "Shops removed", clientDecision: "Client decision" };
const SUGGESTION = " (engine suggestion)";
/** Fields that are money the project pays: a lower new value is shown as a saving. */
const MONEY = /(plan cost|vendor cost ₹|price per shop ₹|price per shop)$/i;

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const readable = (s: string) => (/^[A-Z]+(_[A-Z]+)*$/.test(s) && s.length > 2 && s !== "CMD" ? sentence(s.toLowerCase().replace(/_/g, " ")) : s);
const amount = (v: unknown) => {
  const n = typeof v === "number" ? v : /^₹[\d,.]+/.test(String(v)) ? Number(String(v).replace(/^₹([\d,.]+).*$/, "$1").replace(/,/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const show = (field: string, v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  return typeof v === "number" && field.endsWith("₹") ? `₹${v.toLocaleString("en-IN")}` : readable(String(v));
};

/** Changes as area -> lines; "" is the whole plan. Older saves listed a field twice (saved change and suggestion): the saved one is kept. */
function byArea(changes: Change[]) {
  const saved = new Set(changes.filter((c) => !String(c.oldValue ?? "").endsWith(SUGGESTION)).map((c) => `${c.field.toLowerCase()}|${String(c.newValue)}`));
  const areas = new Map<string, Line[]>();
  for (const c of changes) {
    const suggestion = String(c.oldValue ?? "").endsWith(SUGGESTION);
    if (suggestion && saved.has(`${c.field.toLowerCase()}|${String(c.newValue)}`)) continue;
    const at = c.field.indexOf(": ");
    const area = at > 0 ? c.field.slice(0, at) : "";
    const raw = at > 0 ? c.field.slice(at + 2) : c.field;
    const was = MONEY.test(c.field) ? amount(c.oldValue) : null;
    const is = MONEY.test(c.field) ? amount(c.newValue) : null;
    const line: Line = {
      label: LABELS[raw] ?? sentence(raw.replace(/ ₹$/, "")),
      old: show(c.field, suggestion ? String(c.oldValue).slice(0, -SUGGESTION.length) : c.oldValue),
      now: show(c.field, c.newValue),
      suggestion,
      delta: was !== null && is !== null && was !== is ? is - was : null,
    };
    areas.set(area, [...(areas.get(area) ?? []), line]);
  }
  return [...areas.entries()].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : 0));
}

const CHIP = "max-w-full break-words rounded-md px-2 py-0.5 ring-1 ring-inset";

function ChangeLine({ line }: { line: Line }) {
  const waiting = !!line.now?.includes("(waiting for approval)");
  return (
    <li>
      <p className="text-xs text-muted-foreground">{line.label}</p>
      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
        {line.suggestion ? (
          <span className={cn(CHIP, "bg-slate-50 text-slate-600 ring-slate-200")}>Engine suggested {line.old}</span>
        ) : (
          line.old && <span className={cn(CHIP, "bg-rose-50 text-rose-700 line-through decoration-rose-400 ring-rose-200")}><span className="sr-only">Old value: </span>{line.old}</span>
        )}
        {line.old && line.now && <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        {line.now && <span className={cn(CHIP, "font-semibold", waiting ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-emerald-50 text-emerald-800 ring-emerald-200")}><span className="sr-only">New value: </span>{line.now}</span>}
        {line.delta !== null && (
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold", line.delta < 0 ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800")}>
            {line.delta < 0 ? <TrendingDown className="size-3" aria-hidden /> : <TrendingUp className="size-3" aria-hidden />}
            ₹{Math.abs(line.delta).toLocaleString("en-IN", { maximumFractionDigits: 2 })} {line.delta < 0 ? "less" : "more"}
          </span>
        )}
      </p>
    </li>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "U";

/** The whole planning history of a project, newest first (as the server sends it). */
export function PlanHistory({ projectId, className }: { projectId: string; className?: string }) {
  const h = usePlanHistory(projectId);
  if (h.isPending) return <p className="p-4 text-sm text-muted-foreground">Loading history…</p>;
  if (h.isError) return <ErrorState error={h.error} onRetry={() => h.refetch()} />;
  if (!h.data.length) return <EmptyState title="No planning changes yet" description="Suggestions, shop changes and vendor choices are listed here." />;
  return (
    <div className={className}>
      <p className="mb-3 flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
        {h.data.length} change{h.data.length === 1 ? "" : "s"}, newest first
        <span className="ml-auto flex items-center gap-1.5">
          <span className={cn(CHIP, "bg-rose-50 text-rose-700 line-through ring-rose-200")}>Old</span>
          <ArrowRight className="size-3.5" aria-hidden />
          <span className={cn(CHIP, "bg-emerald-50 font-semibold text-emerald-800 ring-emerald-200")}>New</span>
        </span>
      </p>
      <ol>
        {h.data.map((r, i) => {
          const action = ACTIONS[r.action] ?? { label: "Plan updated", tone: "bg-slate-100 text-slate-700" };
          const name = r.user?.name ?? "User";
          return (
            <li key={r._id} className="relative flex gap-3 pb-4 last:pb-0">
              {i < h.data.length - 1 && <span className="absolute bottom-0 left-4 top-9 w-px bg-border" aria-hidden />}
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy text-[11px] font-bold text-white" aria-hidden>{initials(name)}</span>
              <article className="min-w-0 flex-1 overflow-hidden rounded-lg border border-border bg-surface">
                <header className="space-y-1 border-b border-border bg-muted/40 px-3 py-2">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-navy">{name}</span>
                    {r.user?.role && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-navy">{r.user.role.replace(/_/g, " ")}</span>}
                    <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold", action.tone)}>{action.label}</span>
                  </p>
                  <time dateTime={r.at} className="block text-xs text-muted-foreground">{formatDateTime(r.at)}</time>
                </header>
                <div className="space-y-2.5 px-3 py-2.5">
                  {r.reason && <p className="text-sm text-muted-foreground">{r.reason}</p>}
                  {byArea(r.changes).map(([area, lines]) => (
                    <section key={area || "plan"} className="rounded-md border border-border">
                      <h4 className="flex items-center gap-1.5 border-b border-border px-2.5 py-1.5 text-xs font-semibold text-navy">
                        {area ? <MapPin className="size-3.5 shrink-0 text-royal" aria-hidden /> : <Layers className="size-3.5 shrink-0 text-royal" aria-hidden />}
                        <span className="break-words">{area || "Whole plan"}</span>
                      </h4>
                      <ul className="space-y-2 px-2.5 py-2">{lines.map((line, j) => <ChangeLine key={j} line={line} />)}</ul>
                    </section>
                  ))}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The changes of one area, inside its route card. */
export function RouteChanges({ rows, area }: { rows: PlanHistoryRow[]; area: string }) {
  return (
    <ol className="max-h-64 divide-y divide-border overflow-y-auto text-xs">
      {rows.map((r) => (
        <li key={r._id} className="space-y-1.5 px-3 py-2">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-navy">{r.user?.name ?? "User"}</span>
            <span className="text-muted-foreground">{formatDateTime(r.at)}</span>
            <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold", (ACTIONS[r.action] ?? ACTIONS.COST_SYNC!).tone)}>{ACTIONS[r.action]?.label ?? "Plan updated"}</span>
          </p>
          {r.reason && <p className="text-muted-foreground">{r.reason}</p>}
          <ul className="space-y-1.5">{byArea(r.changes.filter((c) => c.field.startsWith(`${area}: `))).flatMap(([, lines]) => lines).map((line, i) => <ChangeLine key={i} line={line} />)}</ul>
        </li>
      ))}
    </ol>
  );
}
