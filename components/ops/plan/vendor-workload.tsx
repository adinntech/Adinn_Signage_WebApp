"use client";

import { useState } from "react";
import { BadgeCheck, Building2, CheckCircle2, CircleCheckBig, ChevronDown, Clock, Info, Layers, MapPin, Search, ShoppingBag, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useVendorWorkload, type VendorLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";

/** A vendor's numbers in one line: projects, shops, completed on the phone, approved by Operations, pending. */
export function VendorStats({ v, className }: { v: VendorLoad; className?: string }) {
  const pending = v.pending ?? 0;
  return (
    <span className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      <span><strong className="text-sm text-navy">{v.activeProjects}</strong> Active / {v.projects} Projects</span>
      <span className="inline-flex items-center gap-1"><ShoppingBag className="size-4 text-navy" aria-hidden /><strong className="text-sm text-navy">{v.shops}</strong> Shops</span>
      <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-4 fill-finance text-white" aria-hidden /><strong className="text-sm text-navy">{v.submitted ?? 0}</strong> Completed</span>
      <span className="inline-flex items-center gap-1"><BadgeCheck className="size-4 text-royal" aria-hidden /><strong className="text-sm text-navy">{v.approved}</strong> Approved</span>
      <span className="inline-flex items-center gap-1"><Clock className="size-4 text-approval" aria-hidden /><strong className={cn("text-sm", pending > 20 ? "text-approval" : "text-navy")}>{pending}</strong> Pending</span>
    </span>
  );
}

const title = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Every project of the vendor with its shops and progress. */
export function VendorDetails({ v }: { v: VendorLoad }) {
  if (!v.list.length) return <p className="text-xs text-muted-foreground">No shops given to this vendor yet.</p>;
  const th = "px-3 py-2.5 font-semibold";
  return (
    <div className="space-y-2.5">
      <div className="overflow-x-auto rounded-xl">
        <table className="w-full min-w-[620px] text-[13px]">
          <thead className="bg-[#dfe9ff] text-left text-navy"><tr><th className={th}>Project</th><th className={th}>Status</th><th className={th}>Districts</th><th className={cn(th, "text-right")}>Shops</th><th className={cn(th, "text-right")}>Completed</th><th className={cn(th, "text-right")}>Approved</th><th className={cn(th, "text-right")}>Pending</th></tr></thead>
          <tbody className="divide-y divide-border">
            {v.list.map((p) => (
              <tr key={p.projectId} className={p.thisProject ? "font-bold text-royal" : "text-foreground"}>
                <td className="px-3 py-2">{p.client && <span className="block font-semibold text-navy">{p.client}</span>}{p.code}{p.campaign ? ` · ${p.campaign}` : ""}{p.thisProject ? " (this project)" : ""}</td>
                <td className="px-3 py-2"><span className="inline-block whitespace-nowrap rounded-md bg-[#eef4ff] px-2 py-0.5 text-xs font-semibold text-royal">{title(p.status)}</span></td>
                <td className="px-3 py-2">{p.districts.join(", ") || "-"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.shops}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.submitted}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.approved}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.pending ?? Math.max(0, p.shops - p.submitted)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex items-start gap-2 rounded-xl border border-[#cfe0ff] bg-[#f3f7ff] px-3 py-2 text-xs text-foreground/80">
        <Info className="size-4 shrink-0 text-royal" aria-hidden />
        <span><strong>Completed</strong> – submitted from the recce mobile app. <strong>Approved</strong> – approved by Operations in Recce Review. <strong>Pending</strong> – given but not submitted yet.</span>
      </p>
    </div>
  );
}

// Each vendor gets its own icon colour so the list is easy to scan.
const ICON_TONES = ["bg-[#eef4ff] text-royal", "bg-[#dcf7f3] text-recce", "bg-[#f1e6ff] text-vendor", "bg-[#ffe9ee] text-[#e11d48]", "bg-[#fff0e0] text-approval"];

// 2026-12-17: one vendor open at a time (the list keeps which one).
function VendorRow({ v, highlight, index, open, onToggle }: { v: VendorLoad; highlight?: boolean; index: number; open: boolean; onToggle: () => void }) {
  const meta = [v.district, v.ratePerShop ? `${inr(v.ratePerShop)} / shop` : null, v.mobile].filter(Boolean).join("  |  ");
  const here = v.list.find((p) => p.thisProject);
  return (
    <li className={cn("overflow-hidden rounded-2xl border bg-surface shadow-soft transition-colors", open ? "border-[#9dbcf5] bg-[#f3f7ff]" : highlight || here ? "border-royal" : "border-border", here && "ring-1 ring-royal/20")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left">
        <span className={cn("grid size-12 shrink-0 place-items-center rounded-xl", open ? "bg-royal text-white" : ICON_TONES[index % ICON_TONES.length])}><Store className="size-6" aria-hidden /></span>
        <span className="min-w-0 flex-1 basis-48">
          <span className="block text-[17px] font-bold leading-tight text-navy">{v.name}</span>
          {meta && <span className="mt-0.5 block text-[13px] text-muted-foreground">{meta}</span>}
          {here && <span className="mt-1 block text-xs font-semibold text-royal">This project: {here.shops} shop{here.shops === 1 ? "" : "s"}{here.districts.length ? ` · ${here.districts.join(", ")}` : ""} · {here.submitted} completed · {here.pending ?? Math.max(0, here.shops - here.submitted)} pending</span>}
        </span>
        {here && <span className="inline-flex items-center gap-1 rounded-md bg-royal px-2.5 py-1 text-xs font-semibold text-white"><CircleCheckBig className="size-3.5" aria-hidden />Assigned to this project</span>}
        {v.workingHere.length > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-[#e7f9ef] px-2.5 py-1 text-xs font-semibold text-finance"><MapPin className="size-3.5" aria-hidden />Working in {v.workingHere.join(", ")}</span>}
        {v.basedHere && !v.workingHere.length && <span className="inline-flex items-center gap-1 rounded-md bg-[#eef4ff] px-2.5 py-1 text-xs font-semibold text-royal"><MapPin className="size-3.5" aria-hidden />Based in this area</span>}
        <VendorStats v={v} className="w-full border-border sm:w-auto sm:border-l sm:pl-4" />
        <ChevronDown className={cn("size-5 shrink-0 text-navy transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && <div className="px-4 pb-4"><VendorDetails v={v} /></div>}
    </li>
  );
}

function Pill({ icon: Icon, n, label }: { icon: typeof Store; n: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 text-sm text-muted-foreground shadow-soft">
      <Icon className="size-4 text-navy" aria-hidden /><strong className="text-base text-navy">{n}</strong>{label}
    </span>
  );
}

/** Which vendors work near this project's areas now, their projects and progress: helps Operations and the Head choose a vendor. */
export function VendorWorkloadButton({ projectId, highlight, label = "Vendor workload" }: { projectId: string; highlight?: string | null; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const data = useVendorWorkload(projectId, open);
  const list = (data.data ?? []).filter((v) => !q.trim() || `${v.name} ${v.district ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const shops = list.reduce((a, v) => a + v.shops, 0);
  const projects = new Set(list.flatMap((v) => v.list.map((p) => p.projectId))).size;
  // Vendors already given shops of this project come first, in their own section.
  const assigned = list.filter((v) => v.list.some((p) => p.thisProject));
  const others = list.filter((v) => !v.list.some((p) => p.thisProject));
  const section = (head: string, rows: VendorLoad[], offset: number) => rows.length > 0 && (
    <section className="space-y-3">
      <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{head} ({rows.length})</h3>
      <ul className="space-y-3">{rows.map((v, i) => <VendorRow key={v.id} v={v} index={offset + i} highlight={v.id === highlight} open={openId === v.id} onToggle={() => setOpenId(openId === v.id ? null : v.id)} />)}</ul>
    </section>
  );
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Building2 className="size-3.5" aria-hidden /> {label}</Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        variant="drawer"
        title="Vendor Workload"
        description="Vendors working in or based near this project's areas, with their current projects and shops done."
        icon={<span className="grid size-12 place-items-center rounded-xl bg-royal text-white shadow-soft"><Store className="size-6" aria-hidden /></span>}
        titleClassName="text-2xl font-bold text-navy"
        className="max-w-6xl"
      >
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search vendors" className="h-10 rounded-xl pl-9" placeholder="Search vendor or district…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {data.data && <>
            <Pill icon={CircleCheckBig} n={assigned.length} label="Assigned here" />
            <Pill icon={Building2} n={list.length} label="Vendors" />
            <Pill icon={Store} n={shops} label="Shops" />
            <Pill icon={Layers} n={projects} label="Active Projects" />
          </>}
        </div>
        {data.isPending ? <RowsSkeleton rows={4} />
          : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the vendors" />
          : !list.length ? <p className="py-6 text-center text-sm text-muted-foreground">No vendor works near these areas yet.</p>
          : <div className="space-y-6">{section("Assigned to this project", assigned, 0)}{section("Other vendors near these areas", others, assigned.length)}</div>}
      </Modal>
    </>
  );
}
