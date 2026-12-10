"use client";

import { useMemo, useState } from "react";
import { Building2, CheckCircle2, ChevronDown, Home, Lightbulb, Lock, RefreshCw, Search, Sparkles, UserRound, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useChoosePlan, useLegOptions, type PlanLeg } from "@/lib/api/costing";
import { useVendorWorkload, type PlanItem, type PlanVersionView, type StaffLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import type { PeoplePick } from "./inhouse-people";
import { StaffDetails, StaffStats } from "./staff-workload";
import { VendorDetails, VendorStats } from "./vendor-workload";

function DetailsToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="flex items-center gap-1 px-3 pb-2 text-xs font-semibold text-royal hover:underline">
      <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden /> {open ? "Hide details" : "Details: projects, shops, suspense"}
    </button>
  );
}

const rejectionOf = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.decision === "REJECTED");

/** Each rejected line of the latest version and who does it now (null = not changed yet). */
export function rejectedFixes(latest: PlanVersionView | undefined, legs: PlanLeg[], people: PeoplePick, nameOf: (id: string) => string) {
  return (latest?.items ?? []).filter((i) => i.status === "REJECTED").map((item) => {
    const leg = legs.find((l) => l.key === item.legKey);
    let now: string | null = null;
    if (leg?.channel === "VENDOR" && (item.kind === "IN_HOUSE" || leg.vendor !== item.vendor)) now = leg.vendorName ?? "Vendor";
    if (leg?.channel === "IN_HOUSE") {
      const rows = people[leg.key] ?? [];
      if (item.kind === "VENDOR" && rows[0]?.userId) now = rows.map((r) => nameOf(r.userId)).join(", ");
      if (item.kind === "IN_HOUSE" && rows.length && !rows.some((r) => r.userId === item.employee)) {
        const taken = rows.find((r) => r.siteIds.length ? r.siteIds.every((s) => item.siteIds.includes(s)) : true);
        now = taken ? nameOf(taken.userId) : null;
      }
    }
    return { item, leg, now };
  });
}

/**
 * Operations, after the Operation Head / CMD rejected some lines: give only those areas to another in-house person or vendor
 * from the recce engine's list, on this page. Approved and waiting areas stay locked. Then "Send for Approval" makes the next
 * version: approved lines keep their approval, the changed lines wait for the Head.
 */
export function ReassignPanel({ projectId, legs, latest, people, onPeople, staff }: {
  projectId: string; legs: PlanLeg[]; latest: PlanVersionView; people: PeoplePick; onPeople: (v: PeoplePick) => void; staff: StaffLoad[] | undefined;
}) {
  const [open, setOpen] = useState<PlanItem | null>(null);
  const nameOf = useMemo(() => { const m = new Map((staff ?? []).map((s) => [s.id, s.name])); return (id: string) => m.get(id) ?? "Person"; }, [staff]);
  const fixes = rejectedFixes(latest, legs, people, nameOf);
  const locked = latest.items.filter((i) => i.status !== "REJECTED");

  return (
    <section className="overflow-hidden rounded-xl border border-[#f5c2c2] bg-surface shadow-soft">
      <div className="flex items-start gap-2 border-b border-border bg-[#fdecec] px-4 py-3">
        <XCircle className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-loss">Rejected areas · V{latest.versionNo}</h3>
          <p className="text-xs text-foreground/80">Give each rejected area to another in-house person or vendor here (no need to go back). Approved and waiting areas stay as they are.</p>
        </div>
      </div>
      <div className="divide-y divide-border">
        {fixes.map(({ item, leg, now }) => {
          const r = rejectionOf(item);
          return (
            <div key={item.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {item.kind === "IN_HOUSE" ? <Home className="size-4 text-finance" aria-hidden /> : <Building2 className="size-4 text-vendor" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-navy">{item.legName ?? item.legKey} <span className="font-normal text-muted-foreground">· {item.shops} shops · was <span className="line-through">{item.employeeName ?? item.vendorName ?? "-"}</span></span></p>
                {r && <p className="text-xs text-loss">{r.stage === "CMD" ? "CMD" : "Operation Head"}: “{r.comment ?? "Rejected"}”{r.byName ? ` · ${r.byName}` : ""}</p>}
                {r?.suggestedVendorName && <p className="flex items-center gap-1 text-xs text-approval"><Lightbulb className="size-3.5" aria-hidden /> Head suggests <strong>{r.suggestedVendorName}</strong></p>}
              </div>
              {now ? <Badge tone="success"><CheckCircle2 className="size-3" aria-hidden />Now: {now}</Badge> : <Badge tone="danger">Not changed yet</Badge>}
              <Button size="sm" variant="outline" disabled={!leg} onClick={() => setOpen(item)}><RefreshCw className="size-3.5" aria-hidden /> {now ? "Change again" : "Reassign"}</Button>
            </div>
          );
        })}
      </div>
      {locked.length > 0 && (
        <p className="flex items-start gap-2 border-t border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>Locked (kept in the next version as they are): {locked.map((i) => `${i.legName ?? i.legKey} → ${i.employeeName ?? i.vendorName ?? "-"} (${i.status === "APPROVED" ? "approved" : "waiting"})`).join(" · ")}</span>
        </p>
      )}
      {open && <ReassignModal projectId={projectId} item={open} legs={legs} latest={latest} people={people} onPeople={onPeople} staff={staff} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ReassignModal({ projectId, item, legs, latest, people, onPeople, staff, onClose }: {
  projectId: string; item: PlanItem; legs: PlanLeg[]; latest: PlanVersionView; people: PeoplePick; onPeople: (v: PeoplePick) => void; staff: StaffLoad[] | undefined; onClose: () => void;
}) {
  const toast = useToast();
  const choose = useChoosePlan(projectId);
  const opts = useLegOptions(projectId, item.legKey);
  const vload = useVendorWorkload(projectId);
  const vloadOf = new Map((vload.data ?? []).map((v) => [v.id, v]));
  const [detail, setDetail] = useState<string | null>(null);
  const leg = legs.find((l) => l.key === item.legKey)!;
  const r = rejectionOf(item);
  // A split in-house area: the other people's lines stay, so only another person can take this share (a vendor needs the whole area).
  const shared = latest.items.some((i) => i.legKey === item.legKey && i.key !== item.key && i.status !== "REJECTED");
  const rec = opts.data?.recommended;
  const [tab, setTab] = useState<"IN_HOUSE" | "VENDOR">(shared ? "IN_HOUSE" : r?.suggestedVendor ? "VENDOR" : item.kind === "IN_HOUSE" ? "VENDOR" : "IN_HOUSE");
  const [pick, setPick] = useState<string>("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());

  // People already on this area (other shares) cannot take this share too.
  const onLeg = new Set((people[item.legKey] ?? []).map((p) => p.userId).filter((id) => id !== item.employee));
  const staffList = (staff ?? []).filter((s) => s.id !== item.employee && !onLeg.has(s.id) && match(`${s.name} ${s.employeeId ?? ""}`));
  const vendors = (opts.data?.vendors ?? [])
    .filter((v) => !(item.kind === "VENDOR" && v.vendorId === item.vendor) && match(`${v.name} ${v.place ?? ""}`))
    .sort((a, b) => Number(b.vendorId === r?.suggestedVendor) - Number(a.vendorId === r?.suggestedVendor));
  const inhouseAmount = item.kind === "IN_HOUSE" ? item.amount : opts.data?.inHouse.total;

  const save = async () => {
    if (!pick) return;
    setBusy(true);
    try {
      if (tab === "VENDOR") {
        await choose.mutateAsync({ areaKey: item.legKey, channel: "VENDOR", vendorId: pick });
        const next = { ...people };
        delete next[item.legKey];
        onPeople(next);
      } else {
        if (leg.channel !== "IN_HOUSE") await choose.mutateAsync({ areaKey: item.legKey, channel: "IN_HOUSE" });
        const rows = leg.channel === "IN_HOUSE" ? people[item.legKey] ?? [] : [];
        const swapped = rows.some((x) => x.userId === item.employee) ? rows.map((x) => (x.userId === item.employee ? { ...x, userId: pick } : x)) : [];
        onPeople({ ...people, [item.legKey]: swapped.length > 1 ? swapped : [{ userId: pick, siteIds: [] }] });
      }
      toast("Changed. Send for approval when every rejected area is done.");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} variant="drawer" className="sm:max-w-2xl" title={`Reassign: ${item.legName ?? item.legKey}`}
      description={`${item.shops} shops · rejected: ${item.employeeName ?? item.vendorName ?? "-"}. The list is the recce engine's for this area.`}
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button className="bg-royal hover:bg-royal/90" disabled={!pick} loading={busy} onClick={save}>Use this</Button></div>}>
      <div className="space-y-3">
        {r && (
          <div className="rounded-lg border border-[#f5c2c2] bg-[#fdecec] p-3 text-sm">
            <p className="text-loss"><strong>{r.stage === "CMD" ? "CMD" : "Operation Head"} rejected:</strong> “{r.comment ?? "-"}”</p>
            {r.suggestedVendorName && <p className="mt-1 flex items-center gap-1 text-xs text-approval"><Lightbulb className="size-3.5" aria-hidden /> Suggested vendor: <strong>{r.suggestedVendorName}</strong></p>}
          </div>
        )}
        {rec && <p className="flex items-center gap-1.5 text-xs text-royal"><Sparkles className="size-3.5" aria-hidden /> Recce engine pick for this area: <strong>{rec.channel === "IN_HOUSE" ? `In-house team (${inr(opts.data!.inHouse.total)})` : opts.data!.vendors.find((v) => v.vendorId === rec.vendorId)?.name ?? "Vendor"}</strong></p>}

        <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
          {(["IN_HOUSE", "VENDOR"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setPick(""); }}
              className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold", tab === t ? (t === "IN_HOUSE" ? "bg-finance text-white" : "bg-vendor text-white") : "text-muted-foreground hover:bg-surface")}>
              {t === "IN_HOUSE" ? <Home className="size-4" aria-hidden /> : <Building2 className="size-4" aria-hidden />}
              {t === "IN_HOUSE" ? `In-house person${inhouseAmount != null ? ` · ${inr(inhouseAmount)}` : ""}` : "Vendor"}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search" className="pl-8" placeholder={tab === "IN_HOUSE" ? "Search name or employee ID" : "Search vendor or place"} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {tab === "IN_HOUSE" ? (
          !staff ? <RowsSkeleton rows={4} />
            : !staffList.length ? <p className="py-6 text-center text-sm text-muted-foreground">No other in-house recce login to choose.</p>
            : (
              <ul className="space-y-2" role="radiogroup" aria-label="In-house person">
                {staffList.map((s) => (
                  <li key={s.id} className={cn("rounded-xl border transition-colors", pick === s.id ? "border-finance bg-[#e7f9ef]" : "border-border")}>
                    <button type="button" role="radio" aria-checked={pick === s.id} onClick={() => setPick(s.id)}
                      className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted/40">
                      <UserRound className="mt-0.5 size-4 shrink-0 text-finance" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-navy">{s.name}<span className="font-normal text-muted-foreground">{s.employeeId ? ` · ${s.employeeId}` : ""}</span></span>
                        <StaffStats s={s} className="mt-1" />
                      </span>
                    </button>
                    <DetailsToggle open={detail === s.id} onClick={() => setDetail(detail === s.id ? null : s.id)} />
                    {detail === s.id && <div className="border-t border-border px-3 py-2"><StaffDetails s={s} /></div>}
                  </li>
                ))}
              </ul>
            )
        ) : shared ? (
          <p className="rounded-lg bg-[#fff7ed] p-3 text-sm text-approval">This area is shared with other people whose lines are approved or waiting. A vendor must take the whole area, so choose another in-house person for this share.</p>
        ) : opts.isPending ? <RowsSkeleton rows={4} />
          : opts.isError ? <ErrorState error={opts.error} onRetry={() => opts.refetch()} title="Could not load the vendors" />
          : !vendors.length ? <p className="py-6 text-center text-sm text-muted-foreground">No other vendor with a price for this area.</p>
          : (
            <ul className="space-y-2" role="radiogroup" aria-label="Vendor">
              {vendors.map((v) => (
                <li key={v.vendorId} className={cn("rounded-xl border transition-colors", pick === v.vendorId ? "border-vendor bg-[#f5edfd]" : "border-border")}>
                  <button type="button" role="radio" aria-checked={pick === v.vendorId} onClick={() => setPick(v.vendorId)}
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 text-left hover:bg-muted/40">
                    <Building2 className="size-4 shrink-0 text-vendor" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-navy">{v.name}<span className="font-normal text-muted-foreground">{v.place ? ` · ${v.place}` : ""}{v.nearKm != null ? ` · ~${v.nearKm} km` : ""}</span></span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {v.vendorId === r?.suggestedVendor && <Badge tone="warning">Suggested by Head</Badge>}
                        {rec?.vendorId === v.vendorId && <Badge tone="info">Engine pick</Badge>}
                        {v.tags.map((t) => <Badge key={t} tone={t === "Busy" ? "danger" : "neutral"}>{t}</Badge>)}
                      </span>
                      {vloadOf.get(v.vendorId) && <VendorStats v={vloadOf.get(v.vendorId)!} className="mt-1" />}
                    </span>
                    <span className="text-right">
                      <span className="block font-bold tabular-nums text-navy">{inr(v.total)}</span>
                      <span className="block text-xs text-muted-foreground">{inr(v.perShopRate)} / shop</span>
                    </span>
                  </button>
                  {vloadOf.get(v.vendorId) && <DetailsToggle open={detail === v.vendorId} onClick={() => setDetail(detail === v.vendorId ? null : v.vendorId)} />}
                  {detail === v.vendorId && vloadOf.get(v.vendorId) && <div className="border-t border-border px-3 py-2"><VendorDetails v={vloadOf.get(v.vendorId)!} /></div>}
                </li>
              ))}
            </ul>
          )}
      </div>
    </Modal>
  );
}
