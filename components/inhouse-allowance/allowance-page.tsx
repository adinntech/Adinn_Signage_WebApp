"use client";

import { useState } from "react";
import { ArrowLeft, FileText, Landmark, Mail, Paperclip, Plus, Send, SplitSquareHorizontal, Trash2, UploadCloud, UserRound, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MailCompose, type MailValues } from "@/components/mail/mail-compose";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateInput, isPastDate } from "@/components/ui/date-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SearchSelect, type SearchOption } from "@/components/ui/search-select";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { useBalanceReleases, useReleaseBalance, type BalanceRelease } from "@/lib/api/inhouseAllowance";
import { useAllowanceRequests, useInhousePeople, useAllowanceMailDraft, useSaveInhouseBank, useSendAllowance, type AllowanceLine, type AllowanceMailDraft, type InhouseBank, type InhousePerson } from "@/lib/api/inhouseAllowance";
import { useProjects } from "@/lib/api/projects";
import { showMobile } from "@/lib/input-format";
import { MAIL_ATTACH_ACCEPT, MAIL_ATTACH_MAX_MB, MAIL_ATTACH_TYPES_TEXT, mailAttachmentProblem } from "@/lib/mail-attachments";
import { isMobile, normalizeMobile } from "@/lib/validation";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const when = (s?: string) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");
const EMPTY_BANK: InhouseBank = { name: "", mobile: "", accountHolderName: "", accountNumber: "", ifsc: "", bankName: "" };
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const newKey = () => `ia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const emptyLine = (): AllowanceLine & { id: number } => ({ id: Math.random(), fromDate: "", toDate: "", description: "", days: 1, perDay: 0 });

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
  const tabs = [["send", "New request", Send], ["people", "Account details", Landmark], ["sent", "Sent requests", Mail], ["balance", "Balance releases", SplitSquareHorizontal]] as const;
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold text-[#0f172a]">In-house Allowance</h1>
        <p className="mt-1 text-sm text-[#1e40af]">Save the account details of each in-house recce login, then mail the Labour Food Allowance &amp; Transport Expenses request to Accounts. This mail is separate from every other request mail.</p>
      </header>
      <div className="flex gap-2 border-b border-border">
        {tabs.map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-royal text-royal" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            <Icon className="size-4" aria-hidden />{label}
          </button>
        ))}
      </div>
      {tab === "send" && <SendForm onSent={() => setTab("sent")} goPeople={() => setTab("people")} />}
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

function SendForm({ onSent, goPeople }: { onSent: () => void; goPeople: () => void }) {
  const toast = useToast();
  const people = useInhousePeople();
  const send = useSendAllowance();
  const draftMail = useAllowanceMailDraft();
  const [composing, setComposing] = useState<AllowanceMailDraft | null>(null);
  const [pq, setPq] = useState("");
  const [project, setProject] = useState<SearchOption | null>(null);
  const projects = useProjects({ q: pq, limit: 10 });
  const [userId, setUserId] = useState("");
  const [lines, setLines] = useState([emptyLine()]);
  const [other, setOther] = useState(false);
  const [bank, setBank] = useState<InhouseBank>(EMPTY_BANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState(newKey);
  const [files, setFiles] = useState<File[]>([]);

  const person = people.data?.find((p) => p.id === userId);
  const total = lines.reduce((n, l) => n + Math.round(l.days * l.perDay * 100) / 100, 0);
  const patch = (id: number, p: Partial<AllowanceLine>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const needsBank = other || !person?.bank;

  function submit() {
    const e: Record<string, string> = {};
    if (!project) e.project = "Choose the project";
    if (!userId) e.user = "Choose the in-house person";
    lines.forEach((l, i) => {
      if (!l.fromDate) e[`from${i}`] = "From date";
      else if (isPastDate(l.fromDate)) e[`from${i}`] = ""; // the date box shows the message itself
      if (!l.toDate || l.toDate < l.fromDate) e[`to${i}`] = "To date";
      else if (isPastDate(l.toDate)) e[`to${i}`] = "";
      if (l.description.trim().length < 2) e[`desc${i}`] = "Enter what it is for";
      if (!(l.days >= 1)) e[`days${i}`] = "Days";
    });
    if (needsBank && userId) Object.assign(e, checkBank(bank, "b-"));
    setErrors(e);
    if (Object.keys(e).length) return;
    draftMail.mutate({ projectId: project!.value, userId, rows: payloadLines(), ...(needsBank ? { account: bank } : {}) }, {
      onSuccess: (d) => { setComposing(d); setErrors({}); },
      onError: (err) => { const fe = fieldErrorsOf(err); if (Object.keys(fe).length) setErrors(fe); else toast(errorMessage(err), "error"); },
    });
  }
  const payloadLines = () => lines.map((l) => ({ fromDate: l.fromDate, toDate: l.toDate, description: l.description, days: l.days, perDay: l.perDay }));
  const draftKey = `inhouse-allowance-draft:${project?.value}:${userId}`;
  const saveDraft = async (m: MailValues) => { localStorage.setItem(draftKey, JSON.stringify(m)); };
  const sendMail = async (m: MailValues) => {
    try {
      const r = await send.mutateAsync({ projectId: project!.value, userId, rows: payloadLines(), ...(needsBank ? { account: bank } : {}), to: m.to, cc: m.cc, bcc: m.bcc, ...(m.from ? { from: m.from } : {}), subject: m.subject, body: m.body, requestKey: key, files });
      localStorage.removeItem(draftKey);
      toast(`Mail sent to Accounts (${r.requestId})`);
      setKey(newKey()); setLines([emptyLine()]); setFiles([]); setComposing(null); onSent();
    } catch (err) { toast(errorMessage(err), "error"); }
  };

  if (composing) {
    let saved: MailValues | null = null;
    try { saved = JSON.parse(localStorage.getItem(draftKey) ?? "null"); } catch { saved = null; }
    return (
      <div className="space-y-3">
        <Button variant="ghost" onClick={() => setComposing(null)}><ArrowLeft className="mr-1 size-4" />Back to the allowance details</Button>
        <MailCompose
          key={draftKey}
          initial={saved ?? { to: composing.to, cc: composing.cc, bcc: composing.bcc, subject: composing.subject, body: composing.body }}
          identities={composing.mail.identities}
          mailEnabled={composing.mail.enabled}
          variables={composing.variables}
          attachments={<AttachmentPanel files={files} onChange={setFiles} />}
          footerNote="The allowance table and the account details are added to the mail below your message."
          busy={send.isPending}
          sendLabel="Send Mail"
          onSend={sendMail}
          onSaveDraft={saveDraft}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="mb-3 flex items-center gap-2 font-semibold"><UserRound className="size-4 text-royal" aria-hidden />Project and person</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project" htmlFor="ia-project" required error={errors.project}>
            <SearchSelect id="ia-project" value={project} query={pq} onQueryChange={setPq} loading={projects.isFetching} placeholder="Search project code or name"
              options={(projects.data?.data ?? []).map((p) => ({ value: p._id, label: `${p.code} - ${p.name}` }))} onSelect={(o) => { setProject(o); setPq(""); }} onClear={() => setProject(null)} />
          </Field>
          <Field label="In-house recce person" htmlFor="ia-user" required error={errors.user}>
            <Select id="ia-user" value={userId} onChange={(e) => { setUserId(e.target.value); setOther(false); }} aria-invalid={!!errors.user}>
              <option value="">Choose a person</option>
              {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.employeeId ? ` (${p.employeeId})` : ""}</option>)}
            </Select>
          </Field>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="mb-3 font-semibold">Labour Food Allowance &amp; Transport Expenses</h2>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={l.id} className="grid items-start gap-2 rounded-lg bg-[#f4f7fc] p-3 lg:grid-cols-[10rem_10rem_minmax(12rem,1fr)_5rem_7rem_6rem_auto]">
              <Field label="From" htmlFor={`f${l.id}`} error={errors[`from${i}`]}><DateInput id={`f${l.id}`} value={l.fromDate} onChange={(v) => patch(l.id, { fromDate: v, toDate: l.toDate && l.toDate >= v ? l.toDate : v })} /></Field>
              <Field label="To" htmlFor={`t${l.id}`} error={errors[`to${i}`]}><DateInput id={`t${l.id}`} value={l.toDate} min={l.fromDate} onChange={(v) => patch(l.id, { toDate: v })} /></Field>
              <Field label="Labour / description" htmlFor={`d${l.id}`} error={errors[`desc${i}`]}><Input id={`d${l.id}`} value={l.description} maxLength={200} placeholder="Karuppasami Food / Bus fare Madurai to Perambalur" onChange={(e) => patch(l.id, { description: e.target.value })} /></Field>
              <Field label="Days" htmlFor={`n${l.id}`} error={errors[`days${i}`]}><Input id={`n${l.id}`} format="digits" value={String(l.days || "")} onChange={(e) => patch(l.id, { days: Number(e.target.value.replace(/\D/g, "").slice(0, 2)) })} /></Field>
              <Field label="Per day (₹)" htmlFor={`p${l.id}`}><Input id={`p${l.id}`} format="digits" value={String(l.perDay || "")} onChange={(e) => patch(l.id, { perDay: Number(e.target.value.replace(/\D/g, "").slice(0, 6)) })} /></Field>
              <div className="pt-7 text-sm font-semibold">{rupees(l.days * l.perDay)}</div>
              <Button variant="ghost" aria-label="Remove line" className="mt-6" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}><Trash2 className="size-4" /></Button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <Button variant="outline" onClick={() => setLines((ls) => [...ls, emptyLine()])} disabled={lines.length >= 20}><Plus className="mr-1 size-4" />Add line</Button>
          <div className="text-right text-sm text-muted-foreground">Total amount <span className="ml-2 text-lg font-bold text-[#0f172a]">{rupees(total)}</span></div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="mb-3 flex items-center gap-2 font-semibold"><Landmark className="size-4 text-royal" aria-hidden />Account details</h2>
        {!userId ? <p className="text-sm text-muted-foreground">Choose the person first.</p> : person?.bank && !other ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div><div className="font-medium">{person.bank.name} · {showMobile(person.bank.mobile)}</div><div className="text-muted-foreground">{person.bank.accountHolderName} · {person.bank.accountNumber} · {person.bank.ifsc} · {person.bank.bankName}</div></div>
            <Button variant="outline" onClick={() => { setOther(true); setBank({ ...EMPTY_BANK }); }}>Pay to different account</Button>
          </div>
        ) : (
          <div className="space-y-3">
            {!person?.bank && <p className="text-sm text-[#b45309]">No saved details for {person?.name}. Type them below for this request, or <button type="button" className="underline" onClick={goPeople}>save them once</button> in Account details.</p>}
            <BankFields value={bank} onChange={setBank} errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith("b-")).map(([k, v]) => [k.slice(2), v]))} idp="rb-" />
            {other && person?.bank && <Button variant="ghost" onClick={() => setOther(false)}>Use the saved details</Button>}
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <Button className="px-6" loading={draftMail.isPending} onClick={submit}><Mail className="mr-2 size-4" />Next: write the mail</Button>
      </div>
    </div>
  );
}


/** The documents (bills, tickets) that go with the mail; picked here and sent with it. */
function AttachmentPanel({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const toast = useToast();
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const problem = mailAttachmentProblem(picked, files.length, files.reduce((n, f) => n + f.size, 0));
    if (problem) return toast(problem, "error");
    onChange([...files, ...picked]);
  };
  return (
    <aside className="flex flex-col rounded-xl border border-border bg-background" aria-label="Attachments">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold">Attachments ({files.length})</h3>
        <p className="text-xs text-muted-foreground">Bills, tickets or any document. {MAIL_ATTACH_TYPES_TEXT}, up to {MAIL_ATTACH_MAX_MB} MB each.</p>
      </div>
      <div className="space-y-2 p-3">
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-danger/40 px-3 py-3 text-sm font-medium text-royal hover:bg-muted">
          <UploadCloud className="size-4" aria-hidden />Upload
          <input type="file" hidden multiple accept={MAIL_ATTACH_ACCEPT} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
        {files.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-xs">
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
            <span className="text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} KB</span>
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X className="size-4" /></button>
          </div>
        ))}
        {!files.length && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Paperclip className="size-3" aria-hidden />Nothing attached.</p>}
      </div>
    </aside>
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
