"use client";

import { useState } from "react";
import { Building2, ChevronDown, MapPin, Search, Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useVendorWorkload, type VendorLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";

/** A vendor's numbers in one line: projects, shops, completed on the phone, approved by Operations, pending. */
export function VendorStats({ v, className }: { v: VendorLoad; className?: string }) {
  return (
    <span className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      <span><strong className="text-navy">{v.activeProjects}</strong> active / {v.projects} projects</span>
      <span><strong className="text-navy">{v.shops}</strong> shops</span>
      <span><strong className="text-finance">{v.submitted ?? 0}</strong> completed</span>
      <span><strong className="text-royal">{v.approved}</strong> approved by Ops</span>
      <span><strong className={(v.pending ?? 0) > 20 ? "text-approval" : "text-navy"}>{v.pending ?? 0}</strong> pending</span>
    </span>
  );
}

/** Every project of the vendor with its shops and progress. */
export function VendorDetails({ v }: { v: VendorLoad }) {
  if (!v.list.length) return <p className="text-xs text-muted-foreground">No shops given to this vendor yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-xs">
        <thead className="text-left text-muted-foreground"><tr><th className="py-1">Project</th><th className="py-1">Status</th><th className="py-1">Districts</th><th className="py-1 text-right">Shops</th><th className="py-1 text-right">Completed</th><th className="py-1 text-right">Approved</th><th className="py-1 text-right">Pending</th></tr></thead>
        <tbody className="divide-y divide-border">
          {v.list.map((p) => (
            <tr key={p.projectId} className={p.thisProject ? "font-semibold text-royal" : undefined}>
              <td className="py-1">{p.code}{p.campaign ? ` · ${p.campaign}` : ""}{p.thisProject ? " (this project)" : ""}</td>
              <td className="py-1">{p.status.replace(/_/g, " ").toLowerCase()}</td>
              <td className="py-1">{p.districts.join(", ") || "-"}</td>
              <td className="py-1 text-right tabular-nums">{p.shops}</td>
              <td className="py-1 text-right tabular-nums">{p.submitted}</td>
              <td className="py-1 text-right tabular-nums">{p.approved}</td>
              <td className="py-1 text-right tabular-nums">{p.pending ?? Math.max(0, p.shops - p.submitted)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted-foreground">Completed = submitted from the recce mobile app. Approved = approved by Operations in Recce Review. Pending = given but not submitted yet.</p>
    </div>
  );
}

function VendorRow({ v, highlight }: { v: VendorLoad; highlight?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("rounded-xl border border-border", highlight && "border-royal bg-[#eef4ff]")}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left">
        <Store className="size-4 shrink-0 text-vendor" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-navy">{v.name}</span>
          <span className="block text-xs text-muted-foreground">{v.district ?? "-"}{v.ratePerShop ? ` · ${inr(v.ratePerShop)} / shop` : ""}{v.mobile ? ` · ${v.mobile}` : ""}</span>
        </span>
        {v.workingHere.length > 0 && <Badge tone="success"><MapPin className="size-3" aria-hidden />Working in {v.workingHere.join(", ")}</Badge>}
        {v.basedHere && !v.workingHere.length && <Badge tone="info">Based in this area</Badge>}
        <VendorStats v={v} className="w-full sm:w-auto" />
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2"><VendorDetails v={v} /></div>
      )}
    </li>
  );
}

/** Which vendors work near this project's areas now, their projects and progress: helps Operations and the Head choose a vendor. */
export function VendorWorkloadButton({ projectId, highlight, label = "Vendor workload" }: { projectId: string; highlight?: string | null; label?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const data = useVendorWorkload(projectId, open);
  const list = (data.data ?? []).filter((v) => !q.trim() || `${v.name} ${v.district ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Building2 className="size-3.5" aria-hidden /> {label}</Button>
      <Modal open={open} onOpenChange={setOpen} title="Vendor workload" description="Vendors working in or based near this project's areas, with their current projects and shops done." className="max-w-3xl">
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search vendors" className="pl-8" placeholder="Search vendor or district" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {data.isPending ? <RowsSkeleton rows={4} />
          : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} title="Could not load the vendors" />
          : !list.length ? <p className="py-6 text-center text-sm text-muted-foreground">No vendor works near these areas yet.</p>
          : <ul className="space-y-2">{list.map((v) => <VendorRow key={v.id} v={v} highlight={v.id === highlight} />)}</ul>}
      </Modal>
    </>
  );
}
