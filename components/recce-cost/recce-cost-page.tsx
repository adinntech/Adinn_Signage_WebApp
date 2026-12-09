"use client";

import { useState } from "react";
import { Building2, Check, Info, Store, Plus, ReceiptIndianRupee, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { useProjects } from "@/lib/api/projects";
import { useVendors } from "@/lib/api/vendors";
import { STATUS_LABEL, label, useApplyVendorCost, useReport, useReviewTrip, useSaveVendorRate, useTrips, useVendorCosts, useVendorRates, type Trip, type TripStatus } from "@/lib/api/recce-cost";
import { RateSettings } from "./rate-settings";
import { TripEditor } from "./trip-editor";

const inr = (n: number) => `₹${(Math.round(n * 100) / 100).toLocaleString("en-IN")}`;
const TONE: Record<TripStatus, "neutral" | "warning" | "success" | "danger"> = { DRAFT: "neutral", SUBMITTED: "warning", UNDER_REVIEW: "warning", APPROVED: "success", REJECTED: "danger", SETTLED: "success" };
const D = (v: string) => v.replace(/[^\d.]/g, "").slice(0, 9);

function TripTable({ rows, onOpen, reviewer, onReview }: { rows: Trip[]; onOpen: (t: Trip) => void; reviewer?: boolean; onReview?: (t: Trip) => void }) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-surface shadow-soft">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground"><tr><th className="p-3">Trip date</th><th>Project</th>{reviewer && <th>Employee</th>}<th>Transport</th><th className="text-right">Claim</th><th>Status</th><th>Created / updated</th><th /></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t._id} className="border-t border-border hover:bg-muted/50">
              <td className="p-3 whitespace-nowrap">{formatDate(t.startAt)}</td>
              <td>{t.projectCode} <span className="text-muted-foreground">{t.clientCode}</span></td>
              {reviewer && <td>{t.employeeName}</td>}
              <td>{t.transportType === "PRIVATE" ? `Own vehicle${t.calc.distanceKm ? ` · ${t.calc.distanceKm} km` : ""}` : "Public"}</td>
              <td className="text-right tabular-nums">{inr(t.approved?.total ?? t.calc.total)}{t.flags.length > 0 && <span title={t.flags.join(", ")} className="ml-1 text-approval">⚑</span>}</td>
              <td><Badge tone={TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge></td>
              <td className="text-xs text-muted-foreground whitespace-nowrap">{t.createdAt ? formatDate(t.createdAt) : "–"}<br />{t.updatedAt ? `updated ${formatDate(t.updatedAt)}` : ""}</td>
              <td className="pr-3 text-right whitespace-nowrap">
                <Button size="sm" variant="outline" onClick={() => onOpen(t)}>Open</Button>
                {reviewer && onReview && t.status !== "DRAFT" && t.status !== "SETTLED" && <Button size="sm" className="ml-2" onClick={() => onReview(t)}>Review</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewModal({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const review = useReviewTrip();
  const [remark, setRemark] = useState("");
  const [a, setA] = useState({ transport: String(trip.calc.transport), food: String(trip.calc.food.claimed), stay: String(trip.calc.stay.claimed), misc: String(trip.calc.misc) });
  const [exc, setExc] = useState("");
  const decider = user?.role === "FINANCE" || user?.role === "SUPER_ADMIN";
  const run = (action: "START_REVIEW" | "APPROVE" | "REJECT" | "SETTLE") =>
    review.mutate(
      { id: trip._id, action, remark: remark || undefined, approved: action === "APPROVE" ? { transport: Number(a.transport), food: Number(a.food), stay: Number(a.stay), misc: Number(a.misc) } : undefined, stayException: exc ? { reason: exc } : undefined },
      { onSuccess: () => { toast("Updated"); onClose(); }, onError: (e) => toast(Object.values(fieldErrorsOf(e))[0] ?? errorMessage(e), "error") },
    );
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} persistent title={`Review · ${trip.projectCode} · ${trip.employeeName}`} description={`Claimed ${inr(trip.calc.total)} · ${STATUS_LABEL[trip.status]}`}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Close</Button>
        {trip.status === "SUBMITTED" && <Button variant="outline" onClick={() => run("START_REVIEW")}>Take for review</Button>}
        {decider && (trip.status === "SUBMITTED" || trip.status === "UNDER_REVIEW") && <><Button variant="outline" onClick={() => run("REJECT")}><X className="size-4" /> Reject</Button><Button onClick={() => run("APPROVE")}><Check className="size-4" /> Approve</Button></>}
        {decider && trip.status === "APPROVED" && <Button onClick={() => run("SETTLE")}>Mark settled</Button>}
      </div>}>
      <div className="space-y-3 text-sm">
        {trip.flags.length > 0 && <p className="rounded-lg bg-[#fff4e5] p-2 text-approval">Flags: {trip.flags.map(label).join(", ")}</p>}
        {trip.calc.stay.claimed > 0 && !trip.calc.stay.eligible && <Field label="Stay exception reason (Admin)" htmlFor="rv-exc"><Input id="rv-exc" value={exc} onChange={(e) => setExc(e.target.value)} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          {(["transport", "food", "stay", "misc"] as const).map((k) => <Field key={k} label={`${label(k)} approved (₹)`} htmlFor={`rv-${k}`}><Input id={`rv-${k}`} inputMode="decimal" value={a[k]} onChange={(e) => setA({ ...a, [k]: D(e.target.value) })} /></Field>)}
        </div>
        <Field label="Remark" htmlFor="rv-rem" hint="Required to reject, or when you change an amount"><Input id="rv-rem" maxLength={500} value={remark} onChange={(e) => setRemark(e.target.value)} /></Field>
        <ol className="max-h-40 space-y-1 overflow-auto border-t border-border pt-2 text-xs text-muted-foreground">{trip.history.map((h, i) => <li key={i}>{formatDate(h.at)} · {h.byName ?? "System"} · {h.action}{h.to ? ` → ${h.to}` : ""}{h.remark ? ` · ${h.remark}` : ""}</li>)}</ol>
      </div>
    </Modal>
  );
}

function VendorTab({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const rates = useVendorRates(true);
  const costs = useVendorCosts(true);
  const vendors = useVendors({ limit: 100 });
  const projects = useProjects({ limit: 100 });
  const save = useSaveVendorRate();
  const apply = useApplyVendorCost();
  const [f, setF] = useState<Record<string, string>>({ effectiveFrom: new Date().toISOString().slice(0, 10) });
  const [ap, setAp] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }));
  const NUM = ["ratePerShop", "ratePerDay", "ratePerLocation", "fixedProjectRate", "travelCharges", "stayCharges", "otherCharges"];
  const err = (e: unknown) => { const fe = fieldErrorsOf(e); setErrors(fe); toast(Object.values(fe)[0] ?? errorMessage(e), "error"); };
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="space-y-2.5 overflow-hidden rounded-xl border border-border bg-surface pb-3 shadow-soft [&>*:not(header)]:mx-3">
          <header className="!mx-0 flex items-center gap-2.5 bg-gradient-to-r from-[#6d28d9] to-[#9333ea] px-3 py-2 text-white"><Store className="size-5" /><div><p className="font-semibold">New vendor rate plan</p><p className="text-xs opacity-90">One plan per vendor and recce type. Dates cannot overlap.</p></div></header>
          <div className="grid gap-2.5 sm:grid-cols-4">
            <Field label="Vendor" htmlFor="vr-v" error={errors.vendorId}><Select id="vr-v" value={f.vendorId ?? ""} onChange={(e) => set("vendorId", e.target.value)}><option value="">Choose…</option>{(vendors.data?.data ?? []).map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}</Select></Field>
            <Field label="Recce type" htmlFor="vr-t" error={errors.recceType}><Input id="vr-t" maxLength={60} value={f.recceType ?? ""} onChange={(e) => set("recceType", e.target.value)} /></Field>
            <Field label="Effective from" htmlFor="vr-f"><Input id="vr-f" type="date" value={f.effectiveFrom} onChange={(e) => set("effectiveFrom", e.target.value)} /></Field>
            <Field label="Effective to" htmlFor="vr-to" error={errors.effectiveTo}><Input id="vr-to" type="date" value={f.effectiveTo ?? ""} onChange={(e) => set("effectiveTo", e.target.value)} /></Field>
            {NUM.map((k) => <Field key={k} label={`${label(k.replace(/([A-Z])/g, "_$1"))} (₹)`} htmlFor={`vr-${k}`} error={errors[k]}><Input id={`vr-${k}`} inputMode="decimal" value={f[k] ?? ""} onChange={(e) => set(k, D(e.target.value))} /></Field>)}
          </div>
          <Button disabled={save.isPending} onClick={() => save.mutate({ body: { ...f, ...Object.fromEntries(NUM.map((k) => [k, Number(f[k] || 0)])), effectiveTo: f.effectiveTo || undefined } }, { onSuccess: () => { toast("Rate plan saved"); setErrors({}); }, onError: err })}>Save rate plan</Button>
        </div>
      )}
      <div className="max-h-[40vh] overflow-auto rounded-xl border border-border bg-surface shadow-soft">
        <table className="w-full text-sm"><thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground"><tr><th className="p-3">Vendor</th><th>Type</th><th>/Shop</th><th>/Day</th><th>/Location</th><th>Fixed</th><th>Extras</th><th>From</th><th>To</th></tr></thead>
          <tbody>{(rates.data ?? []).map((r) => <tr key={r._id} className="border-t border-border"><td className="p-3">{r.vendor?.name}</td><td>{r.recceType}</td><td>{inr(r.ratePerShop)}</td><td>{inr(r.ratePerDay)}</td><td>{inr(r.ratePerLocation)}</td><td>{inr(r.fixedProjectRate)}</td><td>{inr(r.travelCharges + r.stayCharges + r.otherCharges)}</td><td>{formatDate(r.effectiveFrom)}</td><td>{r.effectiveTo ? formatDate(r.effectiveTo) : "open"}</td></tr>)}</tbody></table>
        {rates.data?.length === 0 && <EmptyState title="No vendor rate plans yet" />}
      </div>
      <div className="space-y-2.5 overflow-hidden rounded-xl border border-border bg-surface pb-3 shadow-soft [&>*:not(header)]:mx-3">
        <header className="!mx-0 flex items-center gap-2.5 bg-gradient-to-r from-[#0f766e] to-[#0d9488] px-3 py-2 text-white"><Building2 className="size-5" /><div><p className="font-semibold">Apply a vendor rate to a project</p><p className="text-xs opacity-90">The rate in force today is stored with the project as a snapshot.</p></div></header>
        <div className="grid gap-3 sm:grid-cols-6">
          <Select aria-label="Project" className="sm:col-span-2" value={ap.projectId ?? ""} onChange={(e) => setAp({ ...ap, projectId: e.target.value })}><option value="">Project…</option>{(projects.data?.data ?? []).map((p) => <option key={p._id} value={p._id}>{p.code} · {p.campaign ?? p.name}</option>)}</Select>
          <Select aria-label="Vendor" value={ap.vendorId ?? ""} onChange={(e) => setAp({ ...ap, vendorId: e.target.value })}><option value="">Vendor…</option>{(vendors.data?.data ?? []).map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}</Select>
          <Input aria-label="Recce type" placeholder="Recce type" value={ap.recceType ?? ""} onChange={(e) => setAp({ ...ap, recceType: e.target.value })} />
          <Input aria-label="Shops" placeholder="Shops" inputMode="numeric" value={ap.shops ?? ""} onChange={(e) => setAp({ ...ap, shops: e.target.value.replace(/\D/g, "").slice(0, 6) })} />
          <Button disabled={apply.isPending || !ap.projectId} onClick={() => apply.mutate({ projectId: ap.projectId!, body: { vendorId: ap.vendorId, recceType: ap.recceType, shops: Number(ap.shops || 0) } }, { onSuccess: () => toast("Vendor cost applied"), onError: err })}>Apply</Button>
        </div>
        <ul className="divide-y divide-border text-sm">{(costs.data ?? []).map((c) => <li key={c._id} className="flex justify-between py-2"><span>{c.projectCode} · {c.vendor?.name} · {c.recceType} · {c.shops} shops</span><b className="tabular-nums">{inr(c.total)}</b></li>)}</ul>
      </div>
    </div>
  );
}

function Block({ title, rows }: { title: string; rows: { key: string; total: number }[] }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-soft"><p className="mb-2 border-b border-border pb-1.5 font-semibold text-navy">{title}</p>
      <ul className="max-h-60 space-y-1 overflow-auto text-sm">{rows.map((r) => <li key={r.key} className="flex justify-between"><span>{r.key}</span><b className="tabular-nums">{inr(r.total)}</b></li>)}{rows.length === 0 && <li className="text-muted-foreground">No data yet</li>}</ul></div>
  );
}

function ReportTab() {
  const q = useReport(true);
  if (q.isPending) return <RowsSkeleton rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the report" />;
  const d = q.data;
  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-[#eef4ff] p-3 text-sm text-navy">Internal cost only. These amounts are never added to client invoices, quotations or receivables.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([["Total internal cost", d.totals.total], ["In-house recce", d.totals.inHouse], ["Vendor recce", d.totals.vendor], ["Waiting for approval", d.totals.pendingApproval]] as const).map(([l, v]) => <div key={l} className="rounded-xl border border-border bg-surface p-3 shadow-soft"><p className="text-xs text-muted-foreground">{l}</p><p className="text-xl font-bold tabular-nums text-navy">{inr(v)}</p></div>)}
      </div>
      <div className="flex flex-wrap gap-2">{Object.entries(d.categories).map(([k, v]) => <span key={k} className="rounded-full bg-[#eef4ff] px-3 py-1 text-xs font-medium text-navy">{label(k)} {inr(v)}</span>)}</div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><Block title="Client-wise" rows={d.byClient} /><Block title="Project-wise" rows={d.byProject} /><Block title="Employee-wise" rows={d.byEmployee} /><Block title="Vendor-wise" rows={d.byVendor} /><Block title="Date-wise" rows={d.byDate} /></div>
    </div>
  );
}

/** What each tab is for, in plain words, shown under the tabs. */
const TAB_HELP: Record<string, { what: string; how: string }> = {
  mine: { what: "Your own travel claims for recce trips.", how: "After a trip press New claim, add transport, food, stay and bills, save it as a draft, then Submit. Finance reviews it. You can edit a claim only while it is a draft or rejected." },
  review: { what: "Claims that employees have submitted and that wait for a decision.", how: "Press Review, take the claim for review, then Approve or Reject (Finance / Admin only). Changing an amount or rejecting needs a remark. Claims above the Admin limit need an Admin." },
  vendor: { what: "Rates agreed with outside vendors (per shop, per day, per location or a fixed project rate).", how: "Add a rate plan for a vendor and recce type, then use Apply a vendor rate to a project to record that vendor's cost for the project." },
  report: { what: "Total recce cost of approved claims and vendor costs, by client, project, employee, vendor and date.", how: "Read-only. It is internal cost only and never reaches client invoices." },
  rates: { what: "Company rates for recce cost (km rate, food, stay, bus fares, bills).", how: "Admin / Finance change values, give a reason and an effective date, check the impact preview and save. Each save is a new version; claims already submitted keep their old rates." },
};

export function RecceCostPage() {
  const { can } = useAuth();
  const canSubmit = can("recce-cost:submit");
  const canReview = can("recce-cost:review");
  const isAdminish = can("finance:manage");
  const mine = useTrips({ mine: true });
  const all = useTrips({});
  const mineCount = mine.data?.length;
  const reviewCount = all.data?.filter((t) => t.status === "SUBMITTED" || t.status === "UNDER_REVIEW").length;
  const tabs = [
    ...(canSubmit ? [{ key: "mine", label: "My claims", count: mineCount }] : []),
    ...(canReview ? [{ key: "review", label: "Review", count: reviewCount }] : []),
    ...(canReview || isAdminish ? [{ key: "vendor", label: "Vendor rates" }, { key: "report", label: "Cost report" }] : []),
    ...(isAdminish ? [{ key: "rates", label: "Rate settings" }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.key ?? "mine");
  const [editing, setEditing] = useState<Trip | null | undefined>(undefined);
  const [reviewing, setReviewing] = useState<Trip | null>(null);
  const list = tab === "review" ? all : mine;

  return (
    <div className="space-y-2.5 p-3">
      <PageHeader icon={ReceiptIndianRupee} title="Recce price management" subtitle="Travel, food, stay and small expenses for recce trips. Internal cost tracking: not billed to clients."
        actions={tab === "mine" && canSubmit ? <Button onClick={() => setEditing(null)}><Plus className="size-4" /> New claim</Button> : undefined} />
      <Tabs label="Recce cost sections" value={tab} onChange={setTab} tabs={tabs} />
      {TAB_HELP[tab] && (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-navy" role="note">
          <Info className="mt-0.5 size-4 shrink-0 text-royal" aria-hidden />
          <p><b>{TAB_HELP[tab].what}</b> <span className="text-muted-foreground">{TAB_HELP[tab].how}</span></p>
        </div>
      )}
      {(tab === "mine" || tab === "review") && (
        list.isPending ? <RowsSkeleton rows={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load claims" /> :
        list.data.length === 0 ? <EmptyState title={tab === "mine" ? "You have no claims yet" : "Nothing to review"} description={tab === "mine" ? "After a recce trip, press New claim to add your travel, food, stay and bills." : "Claims that employees submit will appear here for review."} action={tab === "mine" && canSubmit ? <Button onClick={() => setEditing(null)}><Plus className="size-4" /> New claim</Button> : undefined} /> :
        <TripTable rows={tab === "review" ? list.data.filter((t) => t.status !== "DRAFT") : list.data} reviewer={tab === "review"} onOpen={(t) => setEditing(t)} onReview={setReviewing} />
      )}
      {tab === "vendor" && <VendorTab canEdit={isAdminish} />}
      {tab === "report" && <ReportTab />}
      {tab === "rates" && <RateSettings />}
      {editing !== undefined && <TripEditor trip={editing} onClose={() => setEditing(undefined)} />}
      {reviewing && <ReviewModal trip={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}
