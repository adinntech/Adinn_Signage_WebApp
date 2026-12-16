"use client";

import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { DateInput } from "@/components/ui/date-input";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { apiBlob, errorMessage, fieldErrorsOf, saveBlob } from "@/lib/api";
import { BUS_CATEGORIES, label, lookupBusFare, useBusFareHistory, useBusFares, useImportBusFares, useSaveBusFare, type BusFare, type FareImportResult, type FareLookup } from "@/lib/api/recce-cost";

/** City-to-city bus fare master. A route with no active fare is shown as "Fare not configured"; no fare is ever guessed. */
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const stamp = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const nowIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);
const CITY = (v: string) => v.replace(/[^\p{L}\p{N} .'()-]/gu, "").slice(0, 80);
const MONEY = (v: string) => v.replace(/[^\d.]/g, "").slice(0, 8);
const blank = { fromCity: "", toCity: "", category: "ORDINARY", oneWayFare: "", effectiveFrom: nowIst(), source: "", lastVerifiedOn: nowIst().slice(0, 10), active: true, reason: "" };
type Form = typeof blank;

export function BusFareTab() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const list = useBusFares({ q, category });
  const save = useSaveBusFare();
  const importer = useImportBusFares();
  const file = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<{ f: Form; revise: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [histKey, setHistKey] = useState<string | null>(null);
  const hist = useBusFareHistory(histKey);
  const [result, setResult] = useState<FareImportResult | null>(null);
  const [chk, setChk] = useState({ from: "", to: "", category: "ORDINARY" });
  const [found, setFound] = useState<FareLookup | null>(null);

  const open = (r?: BusFare) => { setErrors({}); setForm(r ? { revise: true, f: { fromCity: r.fromCity, toCity: r.toCity, category: r.category, oneWayFare: String(r.oneWayFare), effectiveFrom: nowIst(), source: r.source, lastVerifiedOn: nowIst().slice(0, 10), active: r.active, reason: "" } } : { revise: false, f: { ...blank, effectiveFrom: nowIst(), lastVerifiedOn: nowIst().slice(0, 10) } }); };
  const set = (k: keyof Form, v: string | boolean) => setForm((s) => s && { ...s, f: { ...s.f, [k]: v } });
  const fail = (e: unknown) => { const fe = fieldErrorsOf(e); setErrors(fe); toast(Object.values(fe)[0] ?? errorMessage(e), "error"); };

  function submit() {
    if (!form) return;
    const { f } = form;
    save.mutate(
      { ...f, oneWayFare: f.oneWayFare === "" ? undefined : Number(f.oneWayFare), effectiveFrom: `${f.effectiveFrom}:00+05:30`, lastVerifiedOn: `${f.lastVerifiedOn}T00:00:00+05:30`, reason: f.reason.trim() || undefined },
      { onSuccess: () => { toast(form.revise ? "Fare revised" : "Fare saved"); setForm(null); }, onError: fail },
    );
  }
  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    importer.mutate(f, { onSuccess: (r) => { setResult(r); toast(`${r.created} new, ${r.revised} revised, ${r.skipped.length} skipped`); }, onError: (er) => toast(errorMessage(er), "error") });
  }
  async function sample() {
    try { const { blob, fileName } = await apiBlob("/recce-cost/bus-fares/sample"); saveBlob(blob, fileName ?? "bus-fares-sample.xlsx"); } catch (e) { toast(errorMessage(e), "error"); }
  }
  async function check() {
    try { setFound(await lookupBusFare(chk.from, chk.to, chk.category)); } catch (e) { toast(errorMessage(e), "error"); }
  }

  const rows = list.data ?? [];
  return (
    <div className="space-y-2.5">
      <p role="note" className="rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground"><b className="font-semibold text-navy">Not used in trip cost now.</b> A bus trip is priced per km (Transport tab: Public transport charges) with no ticket fare, so these fares do not change any plan. They are kept for reference.</p>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3 shadow-soft">
        <Field label="Search city" htmlFor="bf-q" className="w-52"><Input id="bf-q" maxLength={80} placeholder="From or to city" value={q} onChange={(e) => setQ(CITY(e.target.value))} /></Field>
        <Field label="Category" htmlFor="bf-c" className="w-40"><Select id="bf-c" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{BUS_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={sample}><Download className="size-4" /> Sample sheet</Button>
          <Button variant="outline" disabled={importer.isPending} onClick={() => file.current?.click()}><FileSpreadsheet className="size-4" /> {importer.isPending ? "Importing…" : "Import Excel"}</Button>
          <input ref={file} type="file" accept=".xlsx,.csv" className="hidden" onChange={onFile} aria-label="Import bus fares" />
          <Button onClick={() => open()}><Plus className="size-4" /> Add fare</Button>
        </div>
      </div>

      {result && (
        <div className="rounded-xl border border-border bg-surface p-3 text-sm shadow-soft">
          <p><b>Import finished:</b> {result.created} new · {result.revised} revised · {result.skipped.length} skipped <button type="button" className="ml-2 text-xs text-royal underline" onClick={() => setResult(null)}>Dismiss</button></p>
          {result.skipped.length > 0 && <ul className="mt-1 max-h-32 overflow-auto text-xs text-muted-foreground">{result.skipped.map((s) => <li key={s.row}>Row {s.row}: {s.reason}</li>)}</ul>}
        </div>
      )}

      {list.isPending ? <RowsSkeleton rows={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} title="Could not load the bus fares" /> :
        rows.length === 0 ? <EmptyState title="No bus fares configured" description="Add fares by hand or import an Excel sheet. Fares are never guessed: a missing route shows “Fare not configured”." /> : (
          <div className="max-h-[52vh] overflow-auto rounded-xl border border-border bg-surface shadow-soft">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground"><tr><th className="p-2.5">From</th><th>To</th><th>Category</th><th className="text-right">One-way fare</th><th>Effective from</th><th>Source</th><th>Last verified</th><th>Status</th><th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-2.5">{r.fromCity}</td><td>{r.toCity}</td><td>{label(r.category)}</td>
                  <td className="text-right tabular-nums">{r.active ? inr(r.oneWayFare) : <span className="text-muted-foreground">Fare not configured</span>}</td>
                  <td className="whitespace-nowrap">{day(r.effectiveFrom)}</td><td className="max-w-48 truncate" title={r.source}>{r.source}</td><td className="whitespace-nowrap">{day(r.lastVerifiedOn)}</td>
                  <td><Badge tone={!r.active ? "neutral" : r.state === "SCHEDULED" ? "warning" : "success"}>{!r.active ? "Inactive" : r.state === "SCHEDULED" ? "Scheduled" : "Active"}</Badge></td>
                  <td className="whitespace-nowrap pr-2.5 text-right"><Button size="sm" variant="outline" onClick={() => open(r)}>Revise</Button> <Button size="sm" variant="outline" onClick={() => setHistKey(r.routeKey)}>History</Button></td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}

      <section className="rounded-xl border border-border bg-surface p-3 shadow-soft">
        <p className="mb-2 flex items-center gap-2 font-semibold text-navy"><Search className="size-4" /> Check a fare</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="From" htmlFor="bf-lf" className="w-44"><Input id="bf-lf" value={chk.from} onChange={(e) => setChk({ ...chk, from: CITY(e.target.value) })} /></Field>
          <Field label="To" htmlFor="bf-lt" className="w-44"><Input id="bf-lt" value={chk.to} onChange={(e) => setChk({ ...chk, to: CITY(e.target.value) })} /></Field>
          <Field label="Category" htmlFor="bf-lc" className="w-36"><Select id="bf-lc" value={chk.category} onChange={(e) => setChk({ ...chk, category: e.target.value })}>{BUS_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
          <Button variant="outline" disabled={!chk.from || !chk.to} onClick={check}>Check</Button>
          {found && <p className="pb-2 text-sm" role="status">{found.configured ? <>One-way <b>{inr(found.oneWayFare)}</b> · {found.source} · verified {day(found.lastVerifiedOn)}</> : <b className="text-approval">{found.message}</b>}</p>}
        </div>
      </section>

      {form && (
        <Modal open onOpenChange={(o) => !o && setForm(null)} persistent locked={save.isPending} title={form.revise ? "Revise bus fare" : "Add bus fare"} description="Saving adds a dated version; older fares stay in the history."
          footer={<div className="flex justify-end gap-2"><Button variant="outline" disabled={save.isPending} onClick={() => setForm(null)}>Cancel</Button><Button onClick={submit} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save fare"}</Button></div>}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label="From city *" htmlFor="bf-from" error={errors.fromCity}><Input id="bf-from" readOnly={form.revise} value={form.f.fromCity} onChange={(e) => set("fromCity", CITY(e.target.value))} /></Field>
            <Field label="To city *" htmlFor="bf-to" error={errors.toCity}><Input id="bf-to" readOnly={form.revise} value={form.f.toCity} onChange={(e) => set("toCity", CITY(e.target.value))} /></Field>
            <Field label="Bus / service category *" htmlFor="bf-cat" error={errors.category}><Select id="bf-cat" disabled={form.revise} value={form.f.category} onChange={(e) => set("category", e.target.value)}>{BUS_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
            <Field label="One-way fare (₹) *" htmlFor="bf-fare" error={errors.oneWayFare}><Input id="bf-fare" inputMode="decimal" value={form.f.oneWayFare} onChange={(e) => set("oneWayFare", MONEY(e.target.value))} /></Field>
            <Field label="Effective from (India time) *" htmlFor="bf-eff" error={errors.effectiveFrom}><DateTimeInput id="bf-eff" value={form.f.effectiveFrom} onChange={(v) => set("effectiveFrom", v)} /></Field>
            <Field label="Last verified on *" htmlFor="bf-ver" error={errors.lastVerifiedOn}><DateInput id="bf-ver" allowPast value={form.f.lastVerifiedOn} onChange={(v) => set("lastVerifiedOn", v)} /></Field>
            <Field label="Fare source *" htmlFor="bf-src" className="sm:col-span-2" error={errors.source} hint="Where this number came from, e.g. depot counter, official notice"><Input id="bf-src" maxLength={200} value={form.f.source} onChange={(e) => set("source", e.target.value)} /></Field>
            {form.revise && <Field label="Reason for revision *" htmlFor="bf-reason" className="sm:col-span-2" error={errors.reason}><Input id="bf-reason" maxLength={300} value={form.f.reason} onChange={(e) => set("reason", e.target.value)} /></Field>}
            <div className="flex items-center gap-3 sm:col-span-2"><Switch checked={form.f.active} onChange={(on) => set("active", on)} label="Fare is active" /><span className="text-sm">{form.f.active ? "Active" : "Inactive: this route will show “Fare not configured”"}</span></div>
          </div>
        </Modal>
      )}

      {histKey && (
        <Modal open onOpenChange={(o) => !o && setHistKey(null)} title="Fare revision history" description="Newest first. Entries are never edited or deleted."
          footer={<div className="flex justify-end"><Button variant="outline" onClick={() => setHistKey(null)}>Close</Button></div>}>
          {hist.isPending ? <RowsSkeleton rows={3} /> : (
            <ol className="max-h-[50vh] space-y-2 overflow-auto text-sm">
              {(hist.data ?? []).map((h) => (
                <li key={h.id} className="rounded-lg border border-border px-3 py-2">
                  <div className="flex items-center justify-between"><b>{h.active ? inr(h.oneWayFare) : "Inactive"}{h.previousFare !== null && <span className="ml-1 text-xs font-normal text-muted-foreground">(was {inr(h.previousFare)})</span>}</b><Badge tone={h.state === "CURRENT" ? "success" : h.state === "SCHEDULED" ? "warning" : "neutral"}>{label(h.state)}</Badge></div>
                  <p className="text-xs text-muted-foreground">Effective {stamp(h.effectiveFrom)} · saved {stamp(h.createdAt)} by {h.createdBy ?? "system"}</p>
                  <p className="text-xs">Source: {h.source} · verified {day(h.lastVerifiedOn)}{h.reason ? ` · ${h.reason}` : ""}</p>
                </li>))}
            </ol>
          )}
        </Modal>
      )}
    </div>
  );
}
