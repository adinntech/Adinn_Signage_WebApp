"use client";

import { useState } from "react";
import { Check, History, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { OldNew } from "@/components/ui/old-new";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useAddVendorSkill, useCompanyRates, useCostHistory, useSetZohoPrice, useVendorSkills } from "@/lib/api/vendors";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const money = (n: number | null) => (n == null ? "–" : `₹${n}`);

export interface CostVendor {
  zohoContactId: string;
  vendorNo?: string | null;
  name: string;
  price: { ratePerShop: number | null; farRatePerShop: number | null; skills?: string[] };
}
type SaveCost = ReturnType<typeof useSetZohoPrice>;

/** Who changed this vendor's cost and when, newest first, old against new. */
function CostChanges({ contactId }: { contactId: string }) {
  const h = useCostHistory(contactId);
  const rows = (h.data?.changes ?? [])
    .map((c) => ({ ...c, parts: ([["Price per shop", c.ratePerShop], ["Travelling cost", c.farRatePerShop]] as const).filter((p) => !!p[1] && p[1].from !== p[1].to) }))
    .filter((c) => c.parts.length > 0)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <section className="mt-4 rounded-lg border border-border" aria-label="Cost history">
      <h3 className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-sm font-semibold text-navy"><History className="size-4" aria-hidden /> Cost history</h3>
      {h.isPending ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Loading…</p>
      ) : h.isError ? (
        <p role="alert" className="px-3 py-2 text-xs text-danger">{errorMessage(h.error)}</p>
      ) : rows.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">No earlier change of the cost.</p>
      ) : (
        <ol className="max-h-48 divide-y divide-border overflow-y-auto">
          {rows.map((c, i) => (
            <li key={`${c.at}-${i}`} className="space-y-1 px-3 py-2 text-xs">
              <p><span className="font-semibold text-navy">{c.by}</span> <span className="text-muted-foreground">{formatDateTime(c.at)}</span></p>
              {c.parts.map(([label, v]) => (
                <p key={label} className="flex flex-wrap items-center gap-2"><span className="w-28 text-muted-foreground">{label}</span><OldNew old={v!.from == null ? null : money(v!.from)} now={money(v!.to)} /></p>
              ))}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * Add or change the cost of one vendor: price per shop, travelling cost, skills (pick from the list or add a new one), with who changed the cost
 * before and when. Used by Vendor master and by the route card of the recce plan (which passes its own `save`, so the change is also written to
 * the project's planning history).
 */
export function VendorCostDialog({ vendor, onClose, save: custom, note }: { vendor: CostVendor; onClose: () => void; save?: SaveCost; note?: string }) {
  const toast = useToast();
  const own = useSetZohoPrice();
  const save = custom ?? own;
  const skills = useVendorSkills();
  const addSkill = useAddVendorSkill();
  const company = useCompanyRates().data;
  // Untouched boxes show the vendor's own cost, else the company rate set by the Super Admin.
  const [typedRate, setRate] = useState<string | null>(vendor.price.ratePerShop != null ? String(vendor.price.ratePerShop) : null);
  const [typedFar, setFar] = useState<string | null>(vendor.price.farRatePerShop != null ? String(vendor.price.farRatePerShop) : null);
  const rate = typedRate ?? (company ? String(company.ratePerShop) : "");
  const far = typedFar ?? (company && vendor.price.ratePerShop == null ? String(company.farRatePerShop) : "");
  const over = !!company && ((rate.trim() !== "" && Number(rate) > company.ratePerShop) || (far.trim() !== "" && Number(far) > company.farRatePerShop));
  const [picked, setPicked] = useState<string[]>(vendor.price.skills ?? []);
  const [newSkill, setNewSkill] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit() {
    const e: Record<string, string> = {};
    const r = rate.trim() === "" ? null : Number(rate);
    const f = far.trim() === "" ? null : Number(far);
    if (r == null) e.rate = "Enter the price per shop";
    else if (!(r >= 0)) e.rate = "Enter an amount";
    if (f != null && !(f >= 0)) e.far = "Enter an amount";
    else if (r != null && f != null && f < r) e.far = "Travelling cost cannot be lower than the price per shop";
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({ contactId: vendor.zohoContactId, ratePerShop: r, farRatePerShop: f, skills: picked }, { onSuccess: (p) => { toast(p.pending ? `${vendor.name}: ${money(p.pending.ratePerShop)} is above the company rate ${money(p.pending.limitRate)}. Sent for approval; the current cost stays until the reply.` : `${vendor.name}: cost saved`); onClose(); }, onError: (err) => toast(errorMessage(err), "error") });
  }
  function createSkill() {
    const name = newSkill.trim();
    if (name.length < 2) return setErrors((x) => ({ ...x, skill: "Enter the skill name" }));
    addSkill.mutate(name, {
      onSuccess: (s) => { setPicked((p) => (p.includes(s.name) ? p : [...p, s.name])); setNewSkill(""); setErrors((x) => ({ ...x, skill: "" })); },
      onError: (err) => setErrors((x) => ({ ...x, skill: errorMessage(err) })),
    });
  }
  const toggle = (name: string) => setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));
  const all = skills.data ?? [];

  return (
    <Modal
      persistent
      locked={save.isPending}
      open
      onOpenChange={(o) => !o && onClose()}
      title={vendor.price.ratePerShop != null ? "Edit cost" : "Add cost"}
      description={`${vendor.vendorNo ? `${vendor.vendorNo} · ` : ""}${vendor.name}`}
      className="max-w-xl"
      footer={<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button><Button className="bg-vendor hover:bg-vendor/90" loading={save.isPending} onClick={submit}>{over ? "Send for approval" : "Save cost"}</Button></div>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {note && <p className="rounded-lg bg-[#eef4ff] px-3 py-2 text-sm text-navy">{note}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Price per shop (₹)" htmlFor="c-rate" required error={errors.rate} hint={company ? `Company rate ₹${company.ratePerShop}` : undefined}><Input id="c-rate" format="decimal" maxLength={7} value={rate} onChange={(e) => { setRate(e.target.value); setErrors((x) => ({ ...x, rate: "" })); }} aria-invalid={!!errors.rate} autoFocus /></Field>
          <Field label="Travelling cost (₹)" htmlFor="c-far" error={errors.far} hint={company ? `Company rate ₹${company.farRatePerShop}. Optional, not lower than the price per shop` : "Optional. Not lower than the price per shop"}><Input id="c-far" format="decimal" maxLength={7} value={far} onChange={(e) => { setFar(e.target.value); setErrors((x) => ({ ...x, far: "" })); }} aria-invalid={!!errors.far} /></Field>
        </div>
        {over && company && (
          <p role="status" className="rounded-lg border border-[#fbd9b5] bg-[#fff4e6] px-3 py-2 text-sm text-[#9a3412]">
            This is above the company rate (₹{company.ratePerShop} / travelling cost ₹{company.farRatePerShop}). Saving sends an approval email. The current cost stays until the approver replies: APPROVED applies this amount, NOT APPROVED applies the company rate.
          </p>
        )}
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-navy">Skills</legend>
          {all.length === 0 ? (
            <p className="text-xs text-muted-foreground">No skills yet. Add the first one below.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {all.map((s) => {
                const on = picked.includes(s.name);
                return <button key={s._id} type="button" aria-pressed={on} onClick={() => toggle(s.name)} className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", on ? "border-vendor bg-vendor text-white" : "border-border hover:border-vendor/50 hover:bg-[#f6f0ff]")}>{on && <Check className="mr-1 inline size-3" aria-hidden />}{s.name}</button>;
              })}
            </div>
          )}
          <div className="mt-3 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="c-skill" className="sr-only">New skill</label>
              <Input id="c-skill" maxLength={60} value={newSkill} onChange={(e) => { setNewSkill(e.target.value); setErrors((x) => ({ ...x, skill: "" })); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createSkill(); } }} placeholder="New skill, e.g. Flex printing" aria-invalid={!!errors.skill} />
              {errors.skill && <p role="alert" className="mt-1 text-xs text-loss">{errors.skill}</p>}
            </div>
            <Button type="button" variant="outline" loading={addSkill.isPending} disabled={newSkill.trim().length < 2} onClick={createSkill}><Plus className="size-4" aria-hidden /> Add skill</Button>
          </div>
        </fieldset>
        <button type="submit" className="sr-only" tabIndex={-1}>Save</button>
      </form>
      <CostChanges contactId={vendor.zohoContactId} />
    </Modal>
  );
}
