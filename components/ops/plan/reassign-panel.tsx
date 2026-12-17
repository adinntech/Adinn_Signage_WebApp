"use client";

import { useMemo, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { AlertTriangle, ArrowLeftRight, Building2, Check, CheckCircle2, ChevronDown, Home, Lightbulb, Lock, RefreshCw, Search, Settings2, Store, UserRound, Users, X, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useChoosePlan, useLegOptions, useSplitToVendor, type LegOptionVendor, type PlanLeg } from "@/lib/api/costing";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useVendorWorkload, type PlanItem, type PlanVersionView, type StaffLoad } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { inr } from "./leg-card";
import type { PeoplePick } from "./inhouse-people";
import { StaffDetails, StaffStats } from "./staff-workload";
import { VendorDetails, VendorStats } from "./vendor-workload";
import { SectionHead } from "./section-head";

function DetailsToggle({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} className="flex items-center gap-1.5 px-4 pb-3 text-[13px] font-semibold text-royal hover:underline">
      <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden /> {label}
    </button>
  );
}

const rejectionOf = (i: PlanItem) => [...i.decisions].reverse().find((d) => d.decision === "REJECTED");

/** Each rejected line of the latest version and who does it now (null = not changed yet). */
export function rejectedFixes(latest: PlanVersionView | undefined, legs: PlanLeg[], people: PeoplePick, nameOf: (id: string) => string) {
  return (latest?.items ?? []).filter((i) => i.status === "REJECTED").map((item) => {
    const leg = legs.find((l) => l.key === item.legKey);
    let now: string | null = null;
    const split = legs.find((l) => l.splitFrom === item.key);
    if (split) return { item, leg, now: `${split.vendorName ?? "Vendor"} (${split.name})` };
    if (item.givenToName) return { item, leg, now: `${item.givenToName} (given by the Operation Head)` };
    const added = (people[item.legKey] ?? []).find((r) => r.fromKey === item.key);
    if (added) return { item, leg, now: `${nameOf(added.userId)} (added to their shops)` };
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
  const toast = useToast();
  const choose = useChoosePlan(projectId);
  const splitTo = useSplitToVendor(projectId);
  const [applying, setApplying] = useState<string | null>(null);
  // "Approve suggestion": give the whole area to the vendor the Head suggested, in one click (same as picking it in Reassign).
  // A shared area: only this person's shops become a new area for the vendor; the others keep their lines.
  const applySuggestion = async (item: PlanItem, vendorId: string, vendorName: string, shared: boolean) => {
    setApplying(item.key);
    try {
      const split = legs.find((l) => l.splitFrom === item.key);
      if (split) await choose.mutateAsync({ areaKey: split.key, channel: "VENDOR", vendorId });
      else if (shared) {
        await splitTo.mutateAsync({ lineKey: item.key, vendorId });
        onPeople({ ...people, [item.legKey]: (people[item.legKey] ?? []).filter((p) => p.userId !== item.employee) });
      } else {
        await choose.mutateAsync({ areaKey: item.legKey, channel: "VENDOR", vendorId });
        const next = { ...people };
        delete next[item.legKey];
        onPeople(next);
      }
      toast(`${item.legName ?? item.legKey} → ${vendorName}`);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setApplying(null);
    }
  };
  const open_ = fixes.filter((f) => !f.now).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-[#f5c2c2] bg-[#fffafa] shadow-soft">
      <SectionHead icon={AlertTriangle} tone="loss" className="pb-2"
        title={<span className="inline-flex flex-wrap items-center gap-2">Rejected Areas · V{latest.versionNo}{open_ > 0 && <span className="rounded-md border border-loss/30 bg-loss/10 px-2 py-0.5 text-[11px] font-semibold text-loss">Action Required</span>}</span>}
        sub="Give each rejected in-house share to another in-house person, and each rejected vendor area to another vendor (no need to go back). Approved and waiting areas stay as they are." />
      <div className="space-y-2.5 px-4 pb-3">
        {fixes.map(({ item, leg, now }) => {
          const r = rejectionOf(item);
          const sv = item.kind === "VENDOR" ? r?.suggestedVendor ?? null : null; // in-house -> in-house only (2026-12-15)
          const shared = latest.items.some((i) => i.legKey === item.legKey && i.key !== item.key && i.status !== "REJECTED");
          const splitLeg = legs.find((l) => l.splitFrom === item.key);
          const applied = !!sv && ((leg?.channel === "VENDOR" && leg.vendor === sv) || splitLeg?.vendor === sv);
          return (
            <div key={item.key} className={cn("overflow-hidden rounded-xl border text-[13px] shadow-soft", now ? "border-[#bbf0d3] bg-[#f3fcf7]" : "border-border bg-white")}>
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className={cn("grid size-10 shrink-0 place-items-center self-start rounded-xl", item.kind === "IN_HOUSE" ? "bg-[#e7f9ef] text-finance" : "bg-[#f1e6ff] text-vendor")}>{item.kind === "IN_HOUSE" ? <Home className="size-5" aria-hidden /> : <Building2 className="size-5" aria-hidden />}</span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-bold text-navy">{item.legName ?? item.legKey}</span>
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{item.shops} shops</span>
                    <span className="text-muted-foreground">·</span>
                    <span className="font-medium text-navy line-through decoration-red-700 decoration-2" title="Rejected">{item.employeeName ?? item.vendorName ?? "-"}</span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-loss/30 bg-loss/10 px-2 py-0.5 text-[11px] font-semibold text-loss"><X className="size-3" aria-hidden /> Rejected</span>
                  </p>
                  {r && (
                    <p className="text-xs text-muted-foreground">
                      {r.stage === "CMD" ? "CMD" : "Operation Head"}: <span className="text-navy">{r.byName ?? "-"}</span>
                      {r.at && <> · Rejected on <span className="text-navy">{formatDateTime(r.at)}</span></>}
                      {" "}· Reason: <span className="font-medium text-loss">{r.comment ?? "-"}</span>
                    </p>
                  )}
                  {item.kind === "IN_HOUSE" && r?.suggestedUserName && (
                    <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-approval/40 bg-[#fff7ed] px-3 py-1.5 text-xs text-approval">
                      <Lightbulb className="size-3.5" aria-hidden /> Head Suggestion: <strong>{r.suggestedUserName}</strong> · pick them in Reassign Area
                    </div>
                  )}
                  {sv && r?.suggestedVendorName && (
                    <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-approval/40 bg-[#fff7ed] px-3 py-1.5 text-xs text-approval">
                      <Lightbulb className="size-3.5" aria-hidden /> Head Suggestion: <strong>{r.suggestedVendorName}</strong>
                      {applied ? <span className="inline-flex items-center gap-1 rounded-md bg-finance/10 px-2 py-0.5 font-semibold text-finance"><Check className="size-3" aria-hidden /> Applied</span>
                        : leg && (
                          <button type="button" disabled={applying === item.key} onClick={() => applySuggestion(item, sv, r.suggestedVendorName!, shared)} title={shared ? `Only ${item.employeeName ?? "this person"}'s ${item.shops} shops become a new area for this vendor` : undefined} className="rounded-md border border-approval/50 bg-[#ffedd5] px-2 py-0.5 font-semibold text-[#9a3412] hover:bg-[#fed7aa] disabled:opacity-60">
                            {applying === item.key ? "Applying…" : "Approve Suggestion"}
                          </button>
                        )}
                    </div>
                  )}
                </div>
                {now ? <Badge tone="success" className="font-semibold"><CheckCircle2 className="size-3" aria-hidden />Now: {now}</Badge> : <Badge dot tone="danger" className="font-semibold">Not changed yet</Badge>}
                <Button size="sm" className="bg-royal px-4 text-white hover:bg-royal/90" disabled={!leg || !!item.givenTo} onClick={() => setOpen(item)}><RefreshCw className="size-3.5" aria-hidden /> {now ? "Change Again" : "Reassign Area"}</Button>
              </div>
              {sv && r?.suggestedVendorName && (
                <p className="border-t border-border bg-[#F8FAFC] px-4 py-2 text-xs text-muted-foreground">
                  Suggested Vendor: <strong className="text-navy">{r.suggestedVendorName}</strong> (Recommended by Head){shared ? ` · shared area: approving it moves only these ${item.shops} shops to a new area for the vendor; the others stay as they are` : ""}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {locked.length > 0 && (
        <p className="flex items-start gap-2.5 px-4 pb-4 pt-1 text-xs text-foreground/80">
          <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span><strong className="text-navy">Locked &amp; Kept (Approved/Waiting):</strong> {locked.map((i) => `${i.legName ?? i.legKey} → ${i.employeeName ?? i.vendorName ?? "-"} (${i.status === "APPROVED" ? "Approved" : "Waiting"})`).join(" • ")}</span>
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
  const splitTo = useSplitToVendor(projectId);
  const vload = useVendorWorkload(projectId);
  const vloadOf = new Map((vload.data ?? []).map((v) => [v.id, v]));
  const [detail, setDetail] = useState<string | null>(null);
  const leg = legs.find((l) => l.key === item.legKey)!;
  const r = rejectionOf(item);
  // A split in-house area: the other people's lines stay, so only another person can take this share (a vendor needs the whole area).
  const shared = latest.items.some((i) => i.legKey === item.legKey && i.key !== item.key && i.status !== "REJECTED");
  // Already split off to a vendor (a new area): changing the vendor changes that area.
  const splitLeg = legs.find((l) => l.splitFrom === item.key);
  // Vendor tab: the recce engine's list. A shared area is priced for this share's shops.
  const priceFor = shared || splitLeg ? { shops: item.shops } : {};
  const opts = useLegOptions(projectId, item.legKey, priceFor);
  const [confirmSplit, setConfirmSplit] = useState(false);
  const rec = opts.data?.recommended;
  // "Change again": what was already chosen for this rejected line (shown, ticked and listed first).
  const others = new Set(latest.items.filter((i) => i.legKey === item.legKey && i.key !== item.key && i.status !== "REJECTED").map((i) => i.employee));
  const curVendor = splitLeg?.vendor ?? (leg.channel === "VENDOR" && leg.vendor && !(item.kind === "VENDOR" && leg.vendor === item.vendor) ? leg.vendor : null);
  // 2026-12-15: the person this share was added to (they keep their own shops too), else the person who replaced the rejected one.
  const addedTo = (people[item.legKey] ?? []).find((p) => p.fromKey === item.key)?.userId ?? null;
  const curPerson = addedTo ?? (leg.channel === "IN_HOUSE" && !(people[item.legKey] ?? []).some((p) => p.userId === item.employee)
    ? (people[item.legKey] ?? []).find((p) => p.userId && !p.fromKey && !others.has(p.userId))?.userId ?? null : null);
  const current = curVendor ?? curPerson;
  const curName = curVendor ? (splitLeg ?? leg).vendorName ?? "Vendor" : curPerson ? staff?.find((s) => s.id === curPerson)?.name ?? "Person" : null;
  // 2026-12-15: in-house -> in-house, vendor -> vendor only.
  const [tab, setTab] = useState<"IN_HOUSE" | "VENDOR">(item.kind);
  const [pick, setPick] = useState<string>(current ?? "");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());

  // 2026-12-15: people already on this area can take this share too (added to their own shops), unless their own line is
  // rejected or they already took another rejected share here.
  const legRows = people[item.legKey] ?? [];
  const lineOf = (id: string) => latest.items.find((i) => i.kind === "IN_HOUSE" && i.legKey === item.legKey && i.employee === id && !i.addOnTo);
  const onLeg = new Set(legRows.filter((p) => !p.fromKey && p.userId !== item.employee).map((p) => p.userId));
  const blocked = (id: string) => onLeg.has(id) && (lineOf(id)?.status === "REJECTED" || legRows.some((p) => p.userId === id && p.fromKey && p.fromKey !== item.key));
  const staffList = (staff ?? []).filter((s) => s.id !== item.employee && !blocked(s.id) && match(`${s.name} ${s.employeeId ?? ""}`))
    .sort((a, b) => Number(b.id === curPerson) - Number(a.id === curPerson) || Number(b.id === r?.suggestedUser) - Number(a.id === r?.suggestedUser) || Number(onLeg.has(b.id)) - Number(onLeg.has(a.id)));
  const inAreaTag = (id: string) => {
    const l = lineOf(id);
    if (!onLeg.has(id) || !l) return null;
    const word = l.status === "APPROVED" ? "Approved" : l.status === "PENDING_CMD" ? "Waiting CMD" : "Waiting Head";
    return <Badge tone={l.status === "APPROVED" ? "success" : "warning"}>In this area · {word} · {l.shops} shops</Badge>;
  };
  const rank = (a: LegOptionVendor, b: LegOptionVendor) => Number(b.vendorId === curVendor) - Number(a.vendorId === curVendor) || Number(b.vendorId === r?.suggestedVendor) - Number(a.vendorId === r?.suggestedVendor);
  const notOld = (v: LegOptionVendor) => !(item.kind === "VENDOR" && v.vendorId === item.vendor);
  const vendors = (opts.data?.vendors ?? []).filter((v) => notOld(v) && match(`${v.name} ${v.place ?? ""}`)).sort(rank);
  const pickedVendor = opts.data?.vendors.find((v) => v.vendorId === pick);
  const inhouseAmount = item.kind === "IN_HOUSE" ? item.amount : opts.data?.inHouse.total;

  const save = async () => {
    if (!pick) return;
    // A shared area: the vendor gets only this share as a new area (asked first).
    if (tab === "VENDOR" && shared && !splitLeg && !confirmSplit) return setConfirmSplit(true);
    setBusy(true);
    try {
      if (tab === "VENDOR" && splitLeg) {
        await choose.mutateAsync({ areaKey: splitLeg.key, channel: "VENDOR", vendorId: pick });
      } else if (tab === "VENDOR" && shared) {
        await splitTo.mutateAsync({ lineKey: item.key, vendorId: pick });
        onPeople({ ...people, [item.legKey]: (people[item.legKey] ?? []).filter((p) => p.userId !== item.employee) });
      } else if (tab === "VENDOR") {
        await choose.mutateAsync({ areaKey: item.legKey, channel: "VENDOR", vendorId: pick });
        const next = { ...people };
        delete next[item.legKey];
        onPeople(next);
      } else {
        if (leg.channel !== "IN_HOUSE") await choose.mutateAsync({ areaKey: item.legKey, channel: "IN_HOUSE" });
        const rows = (leg.channel === "IN_HOUSE" ? people[item.legKey] ?? [] : []).filter((x) => x.fromKey !== item.key);
        const share = item.siteIds;
        let next: typeof rows;
        // A person already in the area: the share is added to their own shops (their line shows both parts / an add-on).
        if (rows.some((x) => x.userId === pick && !x.fromKey)) next = [...rows.filter((x) => x.userId !== item.employee), { userId: pick, siteIds: share, fromKey: item.key }];
        else if (rows.some((x) => x.userId === item.employee)) next = rows.map((x) => (x.userId === item.employee ? { ...x, userId: pick } : x));
        else next = rows.length ? [...rows, { userId: pick, siteIds: share }] : [];
        onPeople({ ...people, [item.legKey]: next.length > 1 ? next : [{ userId: pick, siteIds: [] }] });
      }
      toast("Changed. Send for approval when every rejected area is done.");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
      setConfirmSplit(false);
    }
  };

  const vendorList = (list: LegOptionVendor[]) => (
    <ul className="space-y-3" role="radiogroup" aria-label="Vendor">
      {list.map((v) => (
        <li key={v.vendorId} className={card(pick === v.vendorId)}>
          <button type="button" role="radio" aria-checked={pick === v.vendorId} onClick={() => setPick(v.vendorId)} className="flex w-full flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 text-left">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#f1e6ff] text-vendor"><Store className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1 basis-60">
              <span className="block text-[15px] font-bold text-navy">{v.name}<span className="text-[13px] font-normal text-muted-foreground">{v.place ? ` · ${v.place}` : ""}{v.nearKm != null ? ` · ~${v.nearKm} km` : ""}</span></span>
              <span className="mt-1 flex flex-wrap gap-1">
                {v.vendorId === r?.suggestedVendor && <Badge dot tone="warning">Suggested by Head</Badge>}
                {rec?.vendorId === v.vendorId && <Badge dot tone="info">Engine pick</Badge>}
                {v.tags.map((t) => <Badge key={t} tone={t === "Busy" ? "danger" : t.startsWith("Increase") ? "warning" : "neutral"}>{t.startsWith("Increase") ? `${t} · company rate used` : t}</Badge>)}
              </span>
              {vloadOf.get(v.vendorId) && <VendorStats v={vloadOf.get(v.vendorId)!} className="mt-1.5" />}
            </span>
            <span className="flex flex-col items-end gap-1 text-right">
              {v.vendorId === curVendor && currentTag}
              {pick === v.vendorId && selected}
              <span className="block text-[15px] font-bold tabular-nums text-navy">{inr(v.total)}</span>
              <span className="block text-xs text-muted-foreground">{inr(v.perShopRate)} / shop</span>
            </span>
          </button>
          {vloadOf.get(v.vendorId) && <DetailsToggle open={detail === v.vendorId} label="Projects and shops" onClick={() => setDetail(detail === v.vendorId ? null : v.vendorId)} />}
          {detail === v.vendorId && vloadOf.get(v.vendorId) && <div className="mx-3 mb-3 rounded-xl bg-surface p-3"><VendorDetails v={vloadOf.get(v.vendorId)!} /></div>}
        </li>
      ))}
    </ul>
  );

  const selected = <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#bbf0d3] bg-[#e7f9ef] px-2 py-0.5 text-xs font-semibold text-finance"><Check className="size-3.5" aria-hidden />Selected</span>;
  const currentTag = <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#eef4ff] px-2 py-0.5 text-xs font-semibold text-royal">Current choice</span>;
  const card = (on: boolean) => cn("overflow-hidden rounded-2xl border transition-colors", on ? "border-[#9dbcf5] bg-[#f3f7ff] shadow-soft" : "border-border bg-surface hover:border-[#cfe0ff]");
  const divided = "sm:[&>*+*]:border-l sm:[&>*+*]:border-border sm:[&>*+*]:pl-3";

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} variant="drawer" className="max-w-5xl" title={`Reassign: ${item.legName ?? item.legKey}`}
      titleClassName="text-lg font-bold text-navy"
      icon={<span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#eef4ff] text-royal"><Users className="size-5" aria-hidden /></span>}
      description={`${item.shops} shops • Rejected: ${item.employeeName ?? item.vendorName ?? "-"}. The list is from the recce engine for this area.`}
      footer={<div className="flex justify-end gap-3"><Button variant="outline" className="px-5" onClick={onClose}>Cancel</Button><Button className="border border-[#cfe0ff] bg-[#eef4ff] px-5 text-royal shadow-none hover:bg-[#dfe9ff]" disabled={!pick || pick === current} loading={busy} onClick={save}><ArrowLeftRight className="size-4" aria-hidden /> Use this</Button></div>}>
      <div className="space-y-4">
        {r && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#f5c2c2] bg-[#fdecec] px-3 py-2.5">
            <XCircle className="size-5 shrink-0 text-loss" aria-hidden />
            <div className="min-w-0">
              <p className="text-sm text-loss"><strong>{r.stage === "CMD" ? "CMD" : "Operation Head"} rejected:</strong> “{r.comment ?? "-"}”</p>
              {r.suggestedVendorName && <p className="mt-0.5 flex items-center gap-1 text-xs text-approval"><Lightbulb className="size-3.5" aria-hidden /> Suggested vendor: <strong>{r.suggestedVendorName}</strong></p>}
              {r.suggestedUserName && <p className="mt-0.5 flex items-center gap-1 text-xs text-approval"><Lightbulb className="size-3.5" aria-hidden /> Suggested person: <strong>{r.suggestedUserName}</strong></p>}
            </div>
          </div>
        )}
        {curName && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#bbf0d3] bg-[#e7f9ef] px-3 py-2.5 text-sm text-navy">
            <CheckCircle2 className="size-5 shrink-0 text-finance" aria-hidden />
            <p>Your current choice: <strong className="text-finance">{curVendor ? "Vendor" : "In-house person"} · {curName}</strong>. Pick another below to change it.</p>
          </div>
        )}
        {rec && <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-navy"><Settings2 className="size-4 text-royal" aria-hidden /> Recce engine pick for this area: <strong className="text-royal">{rec.channel === "IN_HOUSE" ? `In-house team (${inr(opts.data!.inHouse.total)})` : opts.data!.vendors.find((v) => v.vendorId === rec.vendorId)?.name ?? "Vendor"}</strong></p>}

        <div className="grid grid-cols-1 gap-1 rounded-xl border border-border bg-[#F4F7FC] p-1" role="tablist">
          {([item.kind] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setPick((t === "VENDOR" ? curVendor : curPerson) ?? ""); }}
              className={cn("flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors", tab === t ? "bg-white text-royal shadow-soft ring-1 ring-[#cfe0ff]" : "text-muted-foreground hover:bg-surface hover:text-navy")}>
              {t === "IN_HOUSE" ? <Home className="size-4" aria-hidden /> : <Building2 className="size-4" aria-hidden />}
              {t === "IN_HOUSE" ? `In-house person${inhouseAmount != null ? ` · ${inr(inhouseAmount)}` : ""}` : "Vendor"}
              {((t === "VENDOR" && curVendor) || (t === "IN_HOUSE" && curPerson)) && <span className="rounded-md bg-[#e7f9ef] px-1.5 py-0.5 text-[11px] font-semibold text-finance">Current</span>}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search" className="h-10 rounded-xl pl-9" placeholder={tab === "IN_HOUSE" ? "Search name or employee ID…" : "Search vendor or place…"} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {tab === "IN_HOUSE" && splitLeg && <p className="rounded-xl border border-[#e9d5ff] bg-[#faf5ff] p-3 text-[13px] text-navy">These shops are now a separate vendor area (<strong>{splitLeg.name}</strong> · {splitLeg.vendorName ?? "Vendor"}). Change its vendor in the Vendor tab.</p>}
        {tab === "IN_HOUSE" ? (
          !staff ? <RowsSkeleton rows={4} />
            : !staffList.length ? <p className="py-6 text-center text-sm text-muted-foreground">No other in-house recce login to choose.</p>
            : (
              <ul className="space-y-3" role="radiogroup" aria-label="In-house person">
                {staffList.map((s) => (
                  <li key={s.id} className={card(pick === s.id)}>
                    <button type="button" role="radio" aria-checked={pick === s.id} onClick={() => setPick(s.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#eef4ff] text-royal"><UserRound className="size-5" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold text-navy">{s.name}<span className="font-medium">{s.employeeId ? ` · ${s.employeeId}` : ""}</span></span>
                        <StaffStats s={s} className={cn("mt-1", divided)} />
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">{s.id === curPerson && currentTag}{s.id === r?.suggestedUser && <Badge dot tone="warning">Suggested by Head</Badge>}{inAreaTag(s.id)}{pick === s.id ? selected : null}</span>
                    </button>
                    <DetailsToggle open={detail === s.id} label="Suspense (All Projects)" onClick={() => setDetail(detail === s.id ? null : s.id)} />
                    {detail === s.id && <div className="mx-3 mb-3 rounded-xl bg-surface p-3"><StaffDetails s={s} bare /></div>}
                  </li>
                ))}
              </ul>
            )
        ) : (
          <div className="space-y-3">
            {(shared || splitLeg) && (
              <p className="rounded-xl border border-[#cfe0ff] bg-[#eef4ff] p-3 text-[13px] text-navy">
                {splitLeg ? <>This share is already a separate area (<strong>{splitLeg.name}</strong>). The vendor you pick takes it.</>
                  : <>This area is shared with other people whose lines are approved or waiting. The vendor you pick gets <strong>only these {item.shops} shops</strong> as a new area; the others stay as they are. Prices are for {item.shops} shops.</>}
              </p>
            )}
            {opts.isPending ? <RowsSkeleton rows={4} />
              : opts.isError ? <ErrorState error={opts.error} onRetry={() => opts.refetch()} title="Could not load the vendors" />
              : !vendors.length ? <p className="py-6 text-center text-sm text-muted-foreground">The recce engine has no other vendor with a cost for this area. Add vendor costs in Vendors → Vendors with cost.</p>
              : vendorList(vendors)}
          </div>
        )}
      </div>
      <ConfirmDialog open={confirmSplit} onOpenChange={(o) => !o && setConfirmSplit(false)} title={`Give ${item.shops} shops to ${pickedVendor?.name ?? "this vendor"}?`}
        description={`Only ${item.employeeName ?? "this person"}'s ${item.shops} shops of ${item.legName ?? item.legKey} become a new area for the vendor. The other people in this area keep their shops and approvals. The new area goes to the Head with the next version.`}
        confirmLabel="Yes, make a new area" loading={busy} onConfirm={save} />
    </Modal>
  );
}
