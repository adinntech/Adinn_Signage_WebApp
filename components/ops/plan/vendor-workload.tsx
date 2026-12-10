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
        <span className="text-xs tabular-nums text-muted-foreground"><strong className="text-navy">{v.activeProjects}</strong> active / {v.projects} projects · {v.approved} / {v.shops} shops done</span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2">
          {!v.list.length ? <p className="text-xs text-muted-foreground">No shops given to this vendor yet.</p> : (
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Project</th><th className="py-1">Status</th><th className="py-1">Districts</th><th className="py-1 text-right">Shops</th><th className="py-1 text-right">Submitted</th><th className="py-1 text-right">Approved</th></tr></thead>
              <tbody className="divide-y divide-border">
                {v.list.map((p) => (
                  <tr key={p.projectId} className={p.thisProject ? "font-semibold text-royal" : undefined}>
                    <td className="py-1">{p.code}{p.campaign ? ` · ${p.campaign}` : ""}{p.thisProject ? " (this project)" : ""}</td>
                    <td className="py-1">{p.status.replace(/_/g, " ").toLowerCase()}</td>
                    <td className="py-1">{p.districts.join(", ") || "-"}</td>
                    <td className="py-1 text-right tabular-nums">{p.shops}</td>
                    <td className="py-1 text-right tabular-nums">{p.submitted}</td>
                    <td className="py-1 text-right tabular-nums">{p.approved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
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
