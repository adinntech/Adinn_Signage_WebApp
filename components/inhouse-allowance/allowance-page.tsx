"use client";

import { useState } from "react";
import { Landmark, Mail, Send, SplitSquareHorizontal } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmailTagInput } from "@/components/mail/email-tag-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { useBalanceReleases, useReleaseBalance, type BalanceRelease } from "@/lib/api/inhouseAllowance";
import { useAllowanceRecipients, useAllowanceRequests, useInhousePeople, useSaveAllowanceRecipients, useSaveInhouseBank, type InhouseBank, type InhousePerson } from "@/lib/api/inhouseAllowance";
import { showMobile } from "@/lib/input-format";
import { isMobile, normalizeMobile } from "@/lib/validation";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const when = (s?: string) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");
const EMPTY_BANK: InhouseBank = { name: "", mobile: "", accountHolderName: "", accountNumber: "", ifsc: "", bankName: "" };
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Client-side check; the server repeats it. Returns field -> message. */
function checkBank(b: InhouseBank, prefix = ""): Record<string, string> {
  const e: Record<string, string> = {};
  if (b.name.trim().length < 2) e[`${prefix}name`] = "Enter the name";
  if (!isMobile(b.mobile)) e[`${prefix}mobile`] = "Enter a 10 digit mobile number";
  if (b.accountHolderName.trim().length < 2) e[`${prefix}accountHolderName`] = "Enter the account holder name";
  if (!/^\d{9,18}$/.test(b.accountNumber)) e[`${prefix}accountNumber`] = "Account number must be 9 to 18 digits";
  if (!IFSC.test(b.ifsc)) e[`${prefix}ifsc`] = "Enter a valid IFSC code (for example ICIC0006122)";
  if (b.bankName.trim().length < 2) e[`${prefix}bankName`] = "Enter the bank name";
  return e;
}

/** The six account fields, used both in the saved details of a person and in a one-off request. */
function BankFields({ value, onChange, errors, idp }: { value: InhouseBank; onChange: (b: InhouseBank) => void; errors: Record<string, string>; idp: string }) {
  const set = (k: keyof InhouseBank) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Name" htmlFor={`${idp}name`} required error={errors.name}><Input id={`${idp}name`} value={value.name} maxLength={80} onChange={(e) => set("name")(e.target.value)} /></Field>
      <Field label="Mobile number" htmlFor={`${idp}mobile`} required error={errors.mobile}><Input id={`${idp}mobile`} format="phone" value={value.mobile} onChange={(e) => set("mobile")(normalizeMobile(e.target.value))} /></Field>
      <Field label="Account holder name" htmlFor={`${idp}holder`} required error={errors.accountHolderName}><Input id={`${idp}holder`} value={value.accountHolderName} maxLength={80} onChange={(e) => set("accountHolderName")(e.target.value)} /></Field>
      <Field label="Account number" htmlFor={`${idp}acc`} required error={errors.accountNumber}><Input id={`${idp}acc`} format="account" value={value.accountNumber} onChange={(e) => set("accountNumber")(e.target.value)} /></Field>
      <Field label="IFSC code" htmlFor={`${idp}ifsc`} required error={errors.ifsc}><Input id={`${idp}ifsc`} format="ifsc" value={value.ifsc} onChange={(e) => set("ifsc")(e.target.value)} /></Field>
      <Field label="Bank name" htmlFor={`${idp}bank`} required error={errors.bankName}><Input id={`${idp}bank`} value={value.bankName} maxLength={80} onChange={(e) => set("bankName")(e.target.value)} /></Field>
    </div>
  );
}

/** Recce Operations: the account details of each in-house login, and the Labour Food Allowance & Transport request mailed to Accounts. */
export function InhouseAllowancePage() {
  const [tab, setTab] = useState<"send" | "people" | "sent" | "balance">("send");
  const tabs = [["send", "Mail recipients", Send], ["people", "Account details", Landmark], ["sent", "Sent requests", Mail], ["balance", "Balance releases", SplitSquareHorizontal]] as const;
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold text-[#0f172a]">In-house Allowance</h1>
        <p className="mt-1 text-sm text-[#1e40af]">Save the account details of each in-house recce login, and set who gets the allowance mails. The mails go to Accounts by themselves when CMD approves the allocation and when CMD releases the overflow.</p>
      </header>
      <div className="flex gap-2 border-b border-border">
        {tabs.map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            <Icon className="size-4" aria-hidden />{label}
          </button>
        ))}
      </div>
      {tab === "send" && <RecipientsTab />}
      {tab === "people" && <PeopleTab />}
      {tab === "sent" && <SentTab />}
      {tab === "balance" && <BalanceTab />}
    </div>
  );
}

function PeopleTab() {
  const toast = useToast();
  const q = useInhousePeople();
  const save = useSaveInhouseBank();
  const [editing, setEditing] = useState<InhousePerson | null>(null);
  const [bank, setBank] = useState<InhouseBank>(EMPTY_BANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (q.isPending) return <RowsSkeleton rows={6} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the in-house logins" />;
  if (!q.data.length) return <EmptyState title="No in-house recce logins yet" description="Create a Recce Executive login in Users & Roles first." />;

  function open(p: InhousePerson) {
    setEditing(p);
    setBank(p.bank ? { ...EMPTY_BANK, ...p.bank, mobile: p.bank.mobile ?? "" } : { ...EMPTY_BANK, name: p.name, accountHolderName: p.name, mobile: p.phone ?? "" });
    setErrors({});
  }
  function submit() {
    const e = checkBank(bank);
    setErrors(e);
    if (Object.keys(e).length || !editing) return;
    save.mutate({ userId: editing.id, bank }, {
      onSuccess: () => { toast("Account details saved"); setEditing(null); },
      onError: (err) => { const fe = fieldErrorsOf(err); if (Object.keys(fe).length) setErrors(fe); else toast(errorMessage(err), "error"); },
    });
  }
  return (
    <>
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Employee</th><th className="p-3">Email</th><th className="p-3">Account</th><th className="p-3" /></tr></thead>
          <tbody>
            {q.data.map((p) => (
              <tr key={p.id} className="border-t border-border">
                <td className="p-3"><div className="font-medium">{p.name}</div><div className="text-xs text-muted-foreground">{p.employeeId ?? "No employee ID"}{p.phone ? ` · ${showMobile(p.phone)}` : ""}</div></td>
                <td className="p-3">{p.email ?? "-"}</td>
                <td className="p-3">{p.bank ? <span>{p.bank.bankName} · ••••{p.bank.accountNumber.slice(-4)}</span> : <Badge tone="warning">Not saved</Badge>}</td>
                <td className="p-3 text-right"><Button variant="outline" onClick={() => open(p)}>{p.bank ? "Edit" : "Add details"}</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={`Account details - ${editing?.name ?? ""}`} description="Used in the Labour Food Allowance & Transport request mail."
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save details</Button></>}>
        <BankFields value={bank} onChange={setBank} errors={errors} idp="pb-" />
      </Modal>
    </>
  );
}

/** 2026-12-24: who gets the CMD approval and the overflow release mails (no manual mail any more). */
function RecipientsTab() {
  const toast = useToast();
  const q = useAllowanceRecipients();
  const save = useSaveAllowanceRecipients();
  const [v, setV] = useState<{ to: string[]; cc: string[]; bcc: string[] } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (q.isPending) return <RowsSkeleton rows={3} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the recipients" />;
  const cur = v ?? { to: q.data.to, cc: q.data.cc, bcc: q.data.bcc };
  const dirty = !!v && JSON.stringify(v) !== JSON.stringify({ to: q.data.to, cc: q.data.cc, bcc: q.data.bcc });
  function submit() {
    if (!cur.to.length) return setErrors({ to: "Enter at least one recipient" });
    setErrors({});
    save.mutate(cur, {
      onSuccess: () => { toast("Recipients saved"); setV(null); },
      onError: (err) => { const fe = fieldErrorsOf(err); if (Object.keys(fe).length) setErrors(fe); else toast(errorMessage(err), "error"); },
    });
  }
  return (
    <section className="max-w-3xl rounded-xl border border-border bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold"><Mail className="size-4 text-royal" aria-hidden />Mail recipients</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">These addresses get the allowance mail when CMD approves the in-house allocation, and the overflow mail when CMD releases the overflow amount. The mails go by themselves.</p>
      {q.data.isDefault && !v && <p className="mb-3 rounded-lg bg-[#fff7ed] px-3 py-2 text-sm text-[#b45309]">Not saved yet: the default recipients are shown. Save them once.</p>}
      <div className="space-y-3">
        <Field label="To" htmlFor="ia-to" required error={errors.to}><EmailTagInput id="ia-to" value={cur.to} onChange={(to) => setV({ ...cur, to })} placeholder="Type an email and press Enter" max={20} invalid={!!errors.to} /></Field>
        <Field label="Cc" htmlFor="ia-cc" error={errors.cc}><EmailTagInput id="ia-cc" value={cur.cc} onChange={(cc) => setV({ ...cur, cc })} placeholder="Optional" max={20} invalid={!!errors.cc} /></Field>
        <Field label="Bcc" htmlFor="ia-bcc" error={errors.bcc}><EmailTagInput id="ia-bcc" value={cur.bcc} onChange={(bcc) => setV({ ...cur, bcc })} placeholder="Optional, hidden from the others" max={20} invalid={!!errors.bcc} /></Field>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {dirty && <Button variant="outline" onClick={() => { setV(null); setErrors({}); }}>Cancel</Button>}
        <Button loading={save.isPending} disabled={!dirty && !q.data.isDefault} onClick={submit}>Save</Button>
      </div>
    </section>
  );
}

function SentTab() {
  const q = useAllowanceRequests();
  if (q.isPending) return <RowsSkeleton rows={5} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the sent requests" />;
  if (!q.data.length) return <EmptyState title="Nothing sent yet" description="Requests you mail to Accounts appear here." />;
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Request ID</th><th className="p-3">Project</th><th className="p-3">Person</th><th className="p-3 text-right">Amount</th><th className="p-3">Sent</th><th className="p-3">Status</th></tr></thead>
        <tbody>
          {q.data.map((r) => (
            <tr key={r._id} className="border-t border-border">
              <td className="p-3 font-mono text-xs">{r.requestId}</td>
              <td className="p-3">{r.projectCode}<div className="text-xs text-muted-foreground">{r.projectName}</div></td>
              <td className="p-3">{r.userName}<div className="text-xs text-muted-foreground">{r.employeeId ?? ""}</div></td>
              <td className="p-3 text-right font-semibold">{rupees(r.totalAmount)}</td>
              <td className="p-3">{when(r.sentAt ?? r.createdAt)}</td>
              <td className="p-3">{r.status === "SENT" ? <Badge tone="success">Sent</Badge> : <Badge tone="danger" title={r.error}>Failed</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 2026-12-15: in-house suspense given in two parts. The first release went with the CMD approval; once approved bills (and
 * returns) cover it, "Release balance" gives the rest and mails Accounts for the balance only.
 */
function BalanceTab() {
  const q = useBalanceReleases();
  const release = useReleaseBalance();
  const toast = useToast();
  const [ask, setAsk] = useState<BalanceRelease | null>(null);
  const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  if (q.isPending) return <RowsSkeleton rows={5} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the balance releases" />;
  if (!q.data.length) return <EmptyState icon={SplitSquareHorizontal} title="No balance waiting" description="People given only a first release show here until their balance is released." />;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">Release balance opens once the approved bills and returns cover the first release.</p>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-[#EEF3FB] text-left text-xs font-semibold uppercase text-navy"><tr>
            <th className="px-3 py-2.5">Person</th><th className="px-3 py-2.5">Project · area</th><th className="px-3 py-2.5 text-right">Approved</th><th className="px-3 py-2.5 text-right">1st release</th><th className="px-3 py-2.5 text-right">Bills + returns</th><th className="px-3 py-2.5 text-right">Balance</th><th className="px-3 py-2.5">Action</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {q.data.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2.5 font-semibold text-navy">{r.name ?? "-"}{r.employeeId ? <span className="font-normal text-muted-foreground"> · {r.employeeId}</span> : null}</td>
                <td className="px-3 py-2.5">{r.projectCode ?? "-"}{r.projectName ? ` · ${r.projectName}` : ""}<span className="block text-xs text-muted-foreground">{r.area} · {r.shops} shops</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{rs(r.approved)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{rs(r.released)}</td>
                <td className={`px-3 py-2.5 text-right tabular-nums ${r.cleared ? "text-finance" : "text-approval"}`}>{rs(r.used)}<span className="block text-[11px]">{r.cleared ? "cleared" : `${rs(Math.max(0, r.released - r.used))} to clear`}</span></td>
                <td className="px-3 py-2.5 text-right font-bold tabular-nums text-navy">{rs(r.balance)}</td>
                <td className="px-3 py-2.5"><Button size="sm" disabled={!r.cleared} title={r.cleared ? undefined : "Approved bills must cover the first release first"} onClick={() => setAsk(r)}>Release balance</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={!!ask}
        onOpenChange={(o) => !o && setAsk(null)}
        title="Release the balance"
        description={ask ? `${ask.name ?? "This person"} gets the balance ${rs(ask.balance)} (approved ${rs(ask.approved)}, 1st release ${rs(ask.released)} cleared). Accounts gets a mail for the balance only.` : ""}
        confirmLabel="Release balance"
        loading={release.isPending}
        onConfirm={() => ask && release.mutate(ask.id, {
          onSuccess: (d) => { toast(d.mail.error ? `Balance released; the mail failed: ${d.mail.error}` : `Balance ${rs(d.released)} released; mail sent to Accounts`, d.mail.error ? "error" : undefined); setAsk(null); },
          onError: (e) => toast(errorMessage(e), "error"),
        })}
      />
    </div>
  );
}
