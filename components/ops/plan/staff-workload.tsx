"use client";

import { useState } from "react";
import { BadgeCheck, CheckCircle2, ChevronDown, Clock, Coins, FileCheck2, FileText, Info, Layers, MapPin, Scale, Search, Undo2, UserRound, Users, Wallet } from "lucide-react";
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
      <span className="inline-flex items-center gap-1"><Layers className="size-3.5 text-navy" aria-hidden /><strong className="text-navy">{s.activeProjects}</strong> Active project{s.activeProjects === 1 ? "" : "s"}</span>
      <span className="inline-flex items-center gap-1"><Clock className="size-3.5 text-navy" aria-hidden /><strong className={s.openShops > 20 ? "text-approval" : "text-navy"}>{s.openShops}</strong> Pending shops</span>
      <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3.5 fill-finance text-white" aria-hidden /><strong className="text-navy">{s.completed}</strong> Completed</span>
      <span className="inline-flex items-center gap-1"><BadgeCheck className="size-3.5 text-royal" aria-hidden /><strong className="text-navy">{s.approved ?? 0}</strong> Approved by Ops</span>
      {s.rework > 0 && <span><strong className="text-loss">{s.rework}</strong> Rework</span>}
      {s.suspense && <span className="inline-flex items-center gap-1"><Coins className="size-3.5 text-navy" aria-hidden />Suspense balance <strong className={s.suspense.balance > 0 ? "text-approval" : "text-finance"}>{inr(s.suspense.balance)}</strong></span>}
      <span>Last submit {s.lastSubmitAt ? formatDate(s.lastSubmitAt) : "–"}</span>
      {s.workedHere.length > 0 && <Badge tone="success"><MapPin className="size-3" aria-hidden />Worked in {s.workedHere.join(", ")}</Badge>}
    </p>
  );
}

/** Issued / Settled / Returned / Balance in four boxes, with the rule written under them. */
export function SuspenseBox({ s, bare, pendingBills }: { s: Suspense; /** Hide the box title (the caller shows its own header). */ bare?: boolean; /** Bills the person sent that Operations has not approved yet (adds a box when given). */ pendingBills?: number }) {
  const owes = s.balance > 0;
  const cells: [string, number, typeof Wallet, string, string][] = [
    ["Issued – Cash given", s.issued, Wallet, "border-[#cfe0ff] bg-[#f3f7ff]", "bg-[#dfe9ff] text-royal"],
    ["Settled – Bills accepted", s.settled, FileCheck2, "border-[#bbf0d3] bg-[#f1fbf5]", "bg-[#d5f5e3] text-finance"],
    ["Returned – Given back", s.returned, Undo2, "border-[#e3d3fb] bg-[#f8f3ff]", "bg-[#ecdffd] text-vendor"],
    ["Balance – Still with person", s.balance, Scale, owes ? "border-[#fcd5a8] bg-[#fff7ed]" : "border-[#bbf0d3] bg-[#f1fbf5]", owes ? "bg-[#ffe7cc] text-approval" : "bg-[#d5f5e3] text-finance"],
  ];
  if (pendingBills != null) cells.splice(1, 0, ["Bills submitted – Waiting Ops approval", pendingBills, FileText, "border-[#fde68a] bg-[#fffbeb]", "bg-[#fef3c7] text-approval"]);
  return (
    <div className="space-y-2">
      {!bare && <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-navy"><Wallet className="size-3.5" aria-hidden /> Suspense (all projects)</p>}
      <div className={cn("grid grid-cols-2 gap-2", cells.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {cells.map(([label, v, Icon, box, chip], i) => (
          <div key={label} className={cn("flex items-center gap-2.5 rounded-xl border px-3 py-2.5", box)}>
            <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", chip)}><Icon className="size-4" aria-hidden /></span>
            <span className="min-w-0">
              <span className="block truncate text-xs text-foreground/80">{label}</span>
              <span className={cn("block text-base font-bold tabular-nums", i === cells.length - 1 ? (owes ? "text-approval" : "text-finance") : "text-navy")}>{inr(v)}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="flex items-center gap-2 rounded-lg border border-border bg-[#F8FAFC] px-3 py-1.5 text-xs text-muted-foreground"><Info className="size-3.5 shrink-0 text-royal" aria-hidden />Balance = Issued − Settled − Returned. Orange: the person still holds cash; green: nothing pending.</p>
    </div>
  );
}

/** A person's full picture: suspense boxes, then every project with shops, phone progress and suspense. */
export function StaffDetails({ s, bare, clients, pendingBills }: { s: StaffLoad; bare?: boolean; pendingBills?: number; /** projectId → client name, shown before the project code when known. */ clients?: Record<string, string | null> }) {
  const note = "Completed = submitted from the recce mobile app. Approved = approved by Operations in Recce Review. Pending = given but not submitted yet.";
  return (
    <div className="space-y-2.5">
      {s.suspense && <SuspenseBox s={s.suspense} bare={bare} pendingBills={pendingBills} />}
      {!s.list.length ? (
        <p className="flex items-start gap-2.5 rounded-xl bg-[#f3f7ff] px-3 py-2.5 text-xs text-muted-foreground"><FileText className="size-4 shrink-0 text-navy" aria-hidden /><span><strong className="block text-sm text-navy">No shops or suspense for this person yet.</strong>{note}</span></p>
      ) : (
        <div className="overflow-x-auto rounded-xl">
          <table className="w-full min-w-[760px] text-xs [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-2">
            <thead className="bg-[#dfe9ff] text-left font-semibold text-navy">
              <tr><th className="py-1">Project</th><th className="py-1">Districts</th><th className="py-1 text-right">Shops</th><th className="py-1 text-right">Completed</th><th className="py-1 text-right">Approved</th><th className="py-1 text-right">Pending</th><th className="py-1 text-right">Rework</th><th className="py-1 text-right">Issued</th><th className="py-1 text-right">Settled</th><th className="py-1 text-right">Returned</th><th className="py-1 text-right">Balance</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {s.list.map((p) => (
                <tr key={p.projectId} className={p.thisProject ? "font-semibold text-royal" : undefined}>
                  <td className="py-1">{(clients?.[p.projectId] ?? p.client) ? <span className="block font-semibold text-navy">{clients?.[p.projectId] ?? p.client}</span> : null}{p.code}{p.campaign ? ` · ${p.campaign}` : ""}{p.thisProject ? " (this project)" : ""}<span className="block text-[11px] font-normal text-muted-foreground">{p.status.replace(/_/g, " ").toLowerCase()}</span></td>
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
      {s.list.length > 0 && <p className="text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

// 2026-12-17: one person open at a time (the list keeps which one).
function StaffRow({ s, highlight, open, onToggle }: { s: StaffLoad; highlight?: boolean; open: boolean; onToggle: () => void }) {
  return (
    <li className={cn("rounded-xl border border-border", highlight && "border-royal bg-[#eef4ff]")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-3 py-2.5 text-left">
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
  const [openId, setOpenId] = useState<string | null>(null);
  const data = useInhouseWorkload(projectId, open);
  const list = (data.data ?? []).filter((s) => !q.trim() || `${s.name} ${s.employeeId ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Users className="size-3.5" aria-hidden /> {label}</Button>
      <Modal open={open} onOpenChange={setOpen} title="In-house staff workload" description="Click a person to see every project, shops and suspense. Completed = submitted from the recce mobile app; Pending = given but not submitted yet." variant="drawer" className="max-w-5xl">
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search staff" className="pl-8" placeholder="Search name or employee ID" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {data.isPending ? <RowsSkeleton rows={4} />
          : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the staff" />
          : !list.length ? <p className="py-6 text-center text-sm text-muted-foreground">No in-house recce login found.</p>
          : <ul className="max-h-[60dvh] space-y-2 overflow-y-auto">{list.map((s) => <StaffRow key={s.id} s={s} highlight={highlight?.includes(s.id)} open={openId === s.id} onToggle={() => setOpenId(openId === s.id ? null : s.id)} />)}</ul>}
      </Modal>
    </>
  );
}
