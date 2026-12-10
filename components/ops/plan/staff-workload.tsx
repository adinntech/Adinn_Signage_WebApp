"use client";

import { useState } from "react";
import { ChevronDown, MapPin, Search, UserRound, Users, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { formatDate } from "@/lib/format";
import { useInhouseWorkload, type StaffLoad, type Suspense } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";

/** One line of numbers for an in-house person: what they hold now, what they finished on the phone, and the cash they still hold. */
export function StaffStats({ s, className }: { s: StaffLoad; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      <span><strong className="text-navy">{s.activeProjects}</strong> active project{s.activeProjects === 1 ? "" : "s"}</span>
      <span><strong className={s.openShops > 20 ? "text-approval" : "text-navy"}>{s.openShops}</strong> pending shops</span>
      <span><strong className="text-finance">{s.completed}</strong> completed</span>
      <span><strong className="text-royal">{s.approved ?? 0}</strong> approved by Ops</span>
      {s.rework > 0 && <span><strong className="text-loss">{s.rework}</strong> rework</span>}
      {s.suspense && <span>Suspense balance <strong className={s.suspense.balance > 0 ? "text-approval" : "text-finance"}>{inr(s.suspense.balance)}</strong></span>}
      <span>Last submit {s.lastSubmitAt ? formatDate(s.lastSubmitAt) : "–"}</span>
      {s.workedHere.length > 0 && <Badge tone="success"><MapPin className="size-3" aria-hidden />Worked in {s.workedHere.join(", ")}</Badge>}
    </p>
  );
}

/** Issued / Settled / Returned / Balance in four boxes, with the rule written under them. */
export function SuspenseBox({ s }: { s: Suspense }) {
  const cells: [string, string, number, string][] = [
    ["Issued", "cash given", s.issued, "text-navy"],
    ["Settled", "bills accepted", s.settled, "text-finance"],
    ["Returned", "given back", s.returned, "text-royal"],
    ["Balance", "still with the person", s.balance, s.balance > 0 ? "text-approval" : "text-finance"],
  ];
  return (
    <div className="rounded-lg border border-border bg-[#F8FAFC] p-2.5">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-navy"><Wallet className="size-3.5" aria-hidden /> Suspense (all projects)</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([label, hint, v, tone], i) => (
          <div key={label} className={cn("rounded-md border border-border bg-surface px-2.5 py-1.5", i === 3 && (s.balance > 0 ? "border-[#fcd5a8] bg-[#fff7ed]" : "border-[#bbf0d3] bg-[#e7f9ef]"))}>
            <p className="text-[11px] text-muted-foreground">{label} <span className="hidden sm:inline">· {hint}</span></p>
            <p className={cn("text-sm font-bold tabular-nums", tone)}>{inr(v)}</p>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Balance = Issued − Settled − Returned. Orange: the person still holds cash; green: nothing pending.</p>
    </div>
  );
}

/** A person's full picture: suspense boxes, then every project with shops, phone progress and suspense. */
export function StaffDetails({ s }: { s: StaffLoad }) {
  return (
    <div className="space-y-2">
      {s.suspense && <SuspenseBox s={s.suspense} />}
      {!s.list.length ? <p className="text-xs text-muted-foreground">No shops or suspense for this person yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-1">Project</th><th className="py-1">Districts</th><th className="py-1 text-right">Shops</th><th className="py-1 text-right">Completed</th><th className="py-1 text-right">Approved</th><th className="py-1 text-right">Pending</th><th className="py-1 text-right">Rework</th><th className="py-1 text-right">Issued</th><th className="py-1 text-right">Settled</th><th className="py-1 text-right">Returned</th><th className="py-1 text-right">Balance</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {s.list.map((p) => (
                <tr key={p.projectId} className={p.thisProject ? "font-semibold text-royal" : undefined}>
                  <td className="py-1">{p.code}{p.campaign ? ` · ${p.campaign}` : ""}{p.thisProject ? " (this project)" : ""}<span className="block text-[11px] font-normal text-muted-foreground">{p.status.replace(/_/g, " ").toLowerCase()}</span></td>
                  <td className="py-1">{p.districts.join(", ") || "-"}</td>
                  <td className="py-1 text-right tabular-nums">{p.shops}</td>
                  <td className="py-1 text-right tabular-nums">{p.completed}</td>
                  <td className="py-1 text-right tabular-nums">{p.approved ?? 0}</td>
                  <td className="py-1 text-right tabular-nums">{p.open}</td>
                  <td className="py-1 text-right tabular-nums">{p.rework}</td>
                  <td className="py-1 text-right tabular-nums">{p.suspense ? inr(p.suspense.issued) : "-"}</td>
                  <td className="py-1 text-right tabular-nums">{p.suspense ? inr(p.suspense.settled) : "-"}</td>
                  <td className="py-1 text-right tabular-nums">{p.suspense ? inr(p.suspense.returned) : "-"}</td>
                  <td className={cn("py-1 text-right font-semibold tabular-nums", (p.suspense?.balance ?? 0) > 0 ? "text-approval" : "text-finance")}>{p.suspense ? inr(p.suspense.balance) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">Completed = submitted from the recce mobile app. Approved = approved by Operations in Recce Review. Pending = given but not submitted yet.</p>
    </div>
  );
}

function StaffRow({ s, highlight }: { s: StaffLoad; highlight?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("rounded-xl border border-border", highlight && "border-royal bg-[#eef4ff]")}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
        <UserRound className="mt-0.5 size-4 shrink-0 text-finance" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-navy">{s.name}<span className="font-normal text-muted-foreground">{s.employeeId ? ` · ${s.employeeId}` : ""}{s.phone ? ` · ${s.phone}` : ""}</span></span>
          <StaffStats s={s} className="mt-1" />
        </span>
        <ChevronDown className={cn("mt-0.5 size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && <div className="border-t border-border px-3 py-2"><StaffDetails s={s} /></div>}
    </li>
  );
}

/**
 * In-house recce staff and their work: projects in hand, pending shops, shops completed on the phone, approved by Operations,
 * rework, suspense, last submit and whether they worked in this project's districts. For Operations and the Head / CMD.
 */
export function StaffWorkloadButton({ projectId, highlight, label = "Staff workload" }: { projectId: string; highlight?: string[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const data = useInhouseWorkload(projectId, open);
  const list = (data.data ?? []).filter((s) => !q.trim() || `${s.name} ${s.employeeId ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Users className="size-3.5" aria-hidden /> {label}</Button>
      <Modal open={open} onOpenChange={setOpen} title="In-house staff workload" description="Click a person to see every project, shops and suspense. Completed = submitted from the recce mobile app; Pending = given but not submitted yet." className="max-w-4xl">
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search staff" className="pl-8" placeholder="Search name or employee ID" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {data.isPending ? <RowsSkeleton rows={4} />
          : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the staff" />
          : !list.length ? <p className="py-6 text-center text-sm text-muted-foreground">No in-house recce login found.</p>
          : <ul className="max-h-[60dvh] space-y-2 overflow-y-auto">{list.map((s) => <StaffRow key={s.id} s={s} highlight={highlight?.includes(s.id)} />)}</ul>}
      </Modal>
    </>
  );
}
