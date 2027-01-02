"use client";

import { useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, Eye, MailSearch, RotateCw, Search, X, XCircle } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useCheckInhouseReplies, useInhouseMailDetail, useInhouseMails, useMarkInhousePayment, useResendInhouseMail, type InhouseMail, type InhouseMailSource, type MailPayment, type PaymentReply, type PaymentStatus } from "@/lib/api/inhouseAllowance";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** YYYY-MM-DD of a time in India (for the date filters). */
const istDay = (s: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(s));
const when = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "-");
const PAGE = 10;
const SOURCE_LABEL: Record<InhouseMailSource, string> = { CMD_APPROVAL: "CMD approval · 1st release", BALANCE_RELEASE: "Balance release", OVERFLOW_RELEASE: "Overflow release", EXCESS_RETURN: "Excess return" };
/** 2026-12-28: Accounts' answer on the mail (from their reply in the thread, or marked by hand). */
const PAY: Record<PaymentStatus, { label: string; tone: Tone }> = {
  AWAITING: { label: "Awaiting accounts", tone: "neutral" }, PAID: { label: "Paid", tone: "success" }, REJECTED: { label: "Rejected", tone: "danger" },
  REVIEW: { label: "Review needed", tone: "warning" }, MIXED: { label: "Partly answered", tone: "warning" },
};
const payOpen = (p?: MailPayment | null) => !!p && (p.status === "AWAITING" || p.status === "REVIEW" || p.status === "MIXED");
function ReplyLine({ r }: { r: PaymentReply }) {
  return (
    <div className="mt-1 max-w-[16rem] text-xs text-muted-foreground">
      {r.manual ? "Marked by hand" : r.from ?? "Reply"} · {when(r.receivedAt ?? r.at)}
      {r.snippet && <div className="line-clamp-2 break-words text-[#374151]" title={r.snippet}>“{r.snippet}”</div>}
      {r.reason && <div className="break-words" title={r.reason}>{r.reason}</div>}
    </div>
  );
}

/** 2026-12-24 (CMD): the allowance mails to Accounts (CMD approval / overflow release), sent or failed; a failed one can be resent. */
export function InhouseMailHistory({ source, projectId, userId, allowResend = true, title, people, full, listing }: { source: InhouseMailSource | "ALL"; projectId?: string; /** 2026-12-28: one person's lines only. */ userId?: string; /** Resend is CMD only; Operations (2026-12-28) only the balance release mails. */ allowResend?: boolean | InhouseMailSource[]; title?: string; /** 2026-12-25: given = the filter bar (search, dates, person). */ people?: { id: string; name: string }[]; /** 2026-12-26: S.No, subject, version, status filter, pages and View email. */ full?: boolean; /** 2026-12-31 (CMD Approvals > Mail history): compact filters, S.No and pages on the compact table. */ listing?: boolean }) {
  const toast = useToast();
  const q = useInhouseMails(source, projectId, userId);
  const resend = useResendInhouseMail();
  const mark = useMarkInhousePayment();
  const check = useCheckInhouseReplies();
  const [marking, setMarking] = useState<{ m: InhouseMail; status: "PAID" | "REJECTED" } | null>(null);
  const [note, setNote] = useState("");
  const [f, setFState] = useState({ q: "", from: "", to: "", person: "", status: "", pay: "", pname: "" });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [viewing, setViewing] = useState<string | null>(null);
  const setF = (v: typeof f) => { setFState(v); setPage(1); };
  const filtered = !!(f.q.trim() || f.from || f.to || f.person || f.status || f.pay || f.pname);
  // Listing: the in-house persons of the loaded mails (one mail may carry several persons).
  const personNames = useMemo(() => (listing ? [...new Set((q.data ?? []).flatMap((m) => m.people))].sort((a, b) => a.localeCompare(b)) : []), [listing, q.data]);
  // Newest first (the server sends them so; sorted again to be sure). Dates: the time the mail went (or was tried, if it failed).
  const rows = useMemo(() => {
    const t = f.q.trim().toLowerCase();
    return [...(q.data ?? [])]
      .sort((a, b) => new Date(b.sentAt ?? b.createdAt ?? 0).getTime() - new Date(a.sentAt ?? a.createdAt ?? 0).getTime())
      .filter((m) => {
        const at = m.sentAt ?? m.createdAt;
        if ((f.from || f.to) && !at) return false;
        if (f.from && istDay(at!) < f.from) return false;
        if (f.to && istDay(at!) > f.to) return false;
        if (f.person && !(m.userIds ?? []).includes(f.person)) return false;
        if (f.status && m.status !== f.status) return false;
        if (f.pay && m.payment?.status !== f.pay) return false;
        if (f.pname && !m.people.includes(f.pname)) return false;
        if (listing) return !t || [m.id, m.projectCode ?? "", m.projectName ?? "", m.client ?? "", m.orderNo ?? "", ...m.people, ...m.to, ...m.cc].some((x) => x.toLowerCase().includes(t));
        if (t && ![m.id, ...m.people, ...m.to, ...m.cc, m.subject ?? "", m.status, m.status === "SENT" ? "sent" : "failed"].some((x) => x.toLowerCase().includes(t))) return false;
        return true;
      });
  }, [q.data, f, listing]);
  const listBar = listing && (
    <div className="grid gap-2 rounded-xl border border-border bg-surface p-3 sm:grid-cols-[1fr_10rem_13rem_auto]">
      <span className="relative block"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Request ID, project code, client, order no, person, email" className="pl-8" aria-label="Search mails" /></span>
      <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Mail status">
        <option value="">All mail status</option><option value="SENT">Sent</option><option value="FAILED">Failed</option>
      </Select>
      <Select value={f.pname} onChange={(e) => setF({ ...f, pname: e.target.value })} aria-label="In-house person">
        <option value="">All persons</option>
        {personNames.map((n) => <option key={n} value={n}>{n}</option>)}
      </Select>
      <Button variant="outline" disabled={!filtered} onClick={() => setF({ q: "", from: "", to: "", person: "", status: "", pay: "", pname: "" })}><X className="mr-1 size-4" aria-hidden />Clear filters</Button>
    </div>
  );
  const bar = people && (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3">
      <label className="min-w-[14rem] flex-1 text-xs font-medium text-muted-foreground">Search
        <span className="relative mt-1 block"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder={full ? "Person, email, subject, status" : "Request ID, person, email, status"} className="pl-8" aria-label="Search mails" /></span>
      </label>
      <label className="w-40 text-xs font-medium text-muted-foreground">From date<DateInput allowPast clearable value={f.from} max={f.to || undefined} onChange={(v) => setF({ ...f, from: v })} wrapperClassName="mt-1" aria-label="From date" /></label>
      <label className="w-40 text-xs font-medium text-muted-foreground">To date<DateInput allowPast clearable value={f.to} min={f.from || undefined} onChange={(v) => setF({ ...f, to: v })} wrapperClassName="mt-1" aria-label="To date" /></label>
      <label className="w-48 text-xs font-medium text-muted-foreground">In-house person
        <Select className="mt-1" value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })} aria-label="In-house person">
          <option value="">All persons</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>
      {full && (
        <label className="w-36 text-xs font-medium text-muted-foreground">Status
          <Select className="mt-1" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Mail status">
            <option value="">All</option><option value="SENT">Sent</option><option value="FAILED">Failed</option>
          </Select>
        </label>
      )}
      <label className="w-44 text-xs font-medium text-muted-foreground">Accounts payment
        <Select className="mt-1" value={f.pay} onChange={(e) => setF({ ...f, pay: e.target.value })} aria-label="Accounts payment">
          <option value="">All</option>
          {(["AWAITING", "PAID", "REJECTED", "REVIEW", "MIXED"] as const).map((k) => <option key={k} value={k}>{PAY[k].label}</option>)}
        </Select>
      </label>
      <Button variant="outline" disabled={!filtered} onClick={() => setF({ q: "", from: "", to: "", person: "", status: "", pay: "" })}><X className="mr-1 size-4" aria-hidden />{full ? "Reset filters" : "Clear filters"}</Button>
    </div>
  );
  const statusCell = (m: InhouseMail) => (
    <>
      {m.status === "SENT" ? <Badge tone="success">Sent{m.resentAt ? " (resent)" : ""}</Badge> : <Badge tone="danger">Failed</Badge>}
      {m.status === "FAILED" && m.error && <div className="mt-1 break-words text-xs text-loss">{m.error}</div>}
      {m.status === "FAILED" && m.canResend && (allowResend === true || (Array.isArray(allowResend) && !!m.source && allowResend.includes(m.source))) && (
        <Button size="sm" variant="outline" className="mt-2" loading={resend.isPending && resend.variables === m.id} disabled={resend.isPending}
          onClick={() => resend.mutate(m.id, { onSuccess: () => toast(`Mail ${m.id} sent`), onError: (e) => toast(errorMessage(e), "error") })}>
          <RotateCw className="mr-1 size-3.5" aria-hidden />Resend
        </Button>
      )}
    </>
  );
  const payCell = (m: InhouseMail) => !m.payment ? <span className="text-xs text-muted-foreground">-</span> : (
    <>
      <Badge tone={PAY[m.payment.status].tone} dot>{PAY[m.payment.status].label}</Badge>
      {m.payment.reply && <ReplyLine r={m.payment.reply} />}
      {payOpen(m.payment) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" className="border-[#BBF7D0] text-[#15803D]" onClick={() => { setNote(""); setMarking({ m, status: "PAID" }); }}><CheckCircle2 className="mr-1 size-3.5" aria-hidden />Mark paid</Button>
          <Button size="sm" variant="outline" className="border-[#FECACA] text-loss" onClick={() => { setNote(""); setMarking({ m, status: "REJECTED" }); }}><XCircle className="mr-1 size-3.5" aria-hidden />Mark rejected</Button>
        </div>
      )}
    </>
  );
  // Mails still waiting for Accounts (at most 20 per read): the reply mailbox is read now for them.
  const waiting = (q.data ?? []).filter((m) => m.status === "SENT" && payOpen(m.payment)).map((m) => m.id).slice(0, 20);
  const doCheck = () => check.mutate(waiting, {
    onSuccess: (r) => { const n = (r.outcomes.saved ?? 0) + (r.outcomes.confirmed ?? 0); toast(n ? `${n} new reply(s) from Accounts read` : "No new reply from Accounts yet"); },
    onError: (e) => toast(errorMessage(e), "error"),
  });
  const pages = Math.max(1, Math.ceil(rows.length / (listing ? limit : PAGE)));
  const cur = Math.min(page, pages);
  const fullTable = (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="max-h-[36rem] overflow-auto">
        <table className="w-full min-w-[76rem] text-sm">
          <thead className="sticky top-0 bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground">
            <tr><th className="w-14 p-3 text-right">S.No</th><th className="p-3">In-house person / Vendor</th><th className="p-3">Recipient email</th><th className="p-3">Email subject</th><th className="p-3">Version</th><th className="p-3">Sent</th><th className="p-3">Status</th><th className="p-3">Accounts payment</th><th className="p-3">Action</th></tr>
          </thead>
          <tbody>
            {rows.slice((cur - 1) * PAGE, cur * PAGE).map((m, i) => (
              <tr key={m.id} className="border-t border-border align-top">
                <td className="p-3 text-right tabular-nums text-muted-foreground">{(cur - 1) * PAGE + i + 1}</td>
                <td className="p-3 font-medium text-navy">{m.people.join(", ") || "-"}{source === "ALL" && m.source && <div className="text-xs font-normal text-muted-foreground">{SOURCE_LABEL[m.source]} · {inr(m.amount)}</div>}<div className="font-mono text-[11px] font-normal text-muted-foreground">{m.id}</div></td>
                <td className="max-w-[16rem] p-3 text-xs"><div className="break-words">{m.to.join(", ") || "-"}</div>{m.cc.length > 0 && <div className="break-words text-muted-foreground">Cc: {m.cc.join(", ")}</div>}</td>
                <td className="max-w-[18rem] p-3 text-xs">{m.subject ?? "-"}</td>
                <td className="p-3 text-xs">{m.versions?.length ? m.versions.map((v) => `V${v}`).join(", ") : "-"}</td>
                <td className="p-3 text-xs">{when(m.sentAt ?? m.createdAt)}{m.attempts > 1 && <div className="text-muted-foreground">{m.attempts} tries</div>}</td>
                <td className="max-w-[14rem] p-3">{statusCell(m)}</td>
                <td className="p-3">{payCell(m)}</td>
                <td className="p-3"><Button size="sm" variant="outline" onClick={() => setViewing(m.id)}><Eye className="mr-1 size-3.5" aria-hidden />View email</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination meta={{ page: cur, limit: PAGE, total: rows.length, totalPages: pages }} onPage={setPage} noun="mails" />
    </div>
  );
  const body = q.isPending ? <RowsSkeleton rows={4} className="p-4" />
    : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the mail history" />
    : filtered && !rows.length ? <EmptyState title="No mail matches these filters" description="Change or clear the filters." />
    : !q.data.length ? <EmptyState title="No mails yet" description={source === "CMD_APPROVAL" ? "The mail to Accounts after your approval of an in-house allocation shows here." : source === "OVERFLOW_RELEASE" ? "The mail to Accounts after you release an overflow amount shows here." : "The allowance mails to Accounts (CMD approval, balance and overflow release) show here with Accounts' answer."} />
    : full ? fullTable
    : (
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full min-w-[68rem] text-sm">
          <thead className="sticky top-0 bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground">
            <tr>{listing && <th className="w-14 p-3 text-right">S.No</th>}<th className="p-3">Request ID</th>{!projectId && <th className="p-3">Project</th>}<th className="p-3">Person</th><th className="p-3 text-right">Amount</th><th className="p-3">To / Cc</th><th className="p-3">Status</th><th className="p-3">Accounts payment</th><th className="p-3">Time</th></tr>
          </thead>
          <tbody>
            {(listing ? rows.slice((cur - 1) * limit, cur * limit) : rows).map((m, i) => (
              <tr key={m.id} className="border-t border-border align-top">
                {listing && <td className="p-3 text-right tabular-nums text-muted-foreground">{(cur - 1) * limit + i + 1}</td>}
                <td className="p-3 font-mono text-xs">{m.id}</td>
                {!projectId && <td className="p-3">{m.projectCode ?? "-"}<div className="text-xs text-muted-foreground">{m.projectName}</div>{listing && (m.client || m.orderNo) && <div className="text-[11px] text-muted-foreground">{[m.client, m.orderNo].filter(Boolean).join(" · ")}</div>}</td>}
                <td className="p-3">{m.people.join(", ") || "-"}</td>
                <td className="p-3 text-right font-semibold tabular-nums">{inr(m.amount)}</td>
                <td className="max-w-[16rem] p-3 text-xs"><div className="break-words">{m.to.join(", ") || "-"}</div>{m.cc.length > 0 && <div className="break-words text-muted-foreground">Cc: {m.cc.join(", ")}</div>}</td>
                <td className="max-w-[16rem] p-3">{statusCell(m)}</td>
                <td className="p-3">{payCell(m)}</td>
                <td className="p-3 text-xs">{when(m.sentAt ?? m.createdAt)}{m.attempts > 1 && <div className="text-muted-foreground">{m.attempts} tries</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        {listing && <Pagination meta={{ page: cur, limit, total: rows.length, totalPages: pages }} onPage={setPage} onLimit={(l) => { setLimit(l); setPage(1); }} sizes={[10, 25, 50]} numbers noun="records" />}
      </div>
    );
  return (
    <section className="space-y-2">
      {title && <h2 className="font-semibold text-navy">{title}</h2>}
      {bar}
      {listBar}
      {!q.isPending && !q.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{people || listing ? <>{filtered ? `${rows.length} of ${q.data.length}` : q.data.length} mail{(filtered ? rows.length : q.data.length) === 1 ? "" : "s"}</> : null}</p>
          {/* 2026-12-28: Accounts' replies are read by themselves every few minutes; this reads them now. */}
          {waiting.length > 0 && <Button size="sm" variant="outline" loading={check.isPending} onClick={doCheck}><MailSearch className="mr-1 size-3.5" aria-hidden />Check accounts reply ({waiting.length})</Button>}
        </div>
      )}
      {body}
      {viewing && <MailView id={viewing} onClose={() => setViewing(null)} />}
      {marking && (
        <ConfirmDialog open onOpenChange={(o) => !o && setMarking(null)} title={marking.status === "PAID" ? "Mark as paid" : "Mark as rejected"} destructive={marking.status === "REJECTED"}
          description={`${marking.m.people.join(", ") || marking.m.id} · ${inr(marking.m.amount)}. Only the status changes; no amount is moved.`}
          confirmLabel={marking.status === "PAID" ? "Mark paid" : "Mark rejected"} loading={mark.isPending}
          onConfirm={() => mark.mutate({ id: marking.m.id, status: marking.status, ...(note.trim() ? { note: note.trim() } : {}), ...(userId ? { userId } : {}) }, {
            onSuccess: () => { toast(marking.status === "PAID" ? "Marked paid" : "Marked rejected"); setMarking(null); },
            onError: (e) => toast(errorMessage(e), "error"),
          })}>
          <label className="block text-sm font-medium text-[#374151]">Note (optional)
            <Textarea className="mt-1" rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={marking.status === "PAID" ? "e.g. Paid thro axis bank, UTR 1234" : "e.g. Wrong account number"} />
          </label>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** 2026-12-26: one mail as saved (read only; opening it never sends anything). */
function MailView({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useInhouseMailDetail(id);
  const d = q.data;
  const line = (k: string, v: ReactNode) => <div className="grid grid-cols-[6rem_1fr] gap-2 py-1 text-sm"><span className="text-muted-foreground">{k}</span><span className="min-w-0 break-words">{v}</span></div>;
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={d?.subject ?? "Email"} description={id} className="max-w-3xl" footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      {q.isPending ? <RowsSkeleton rows={4} className="p-2" />
        : q.isError || !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the mail" />
        : (
          <div className="space-y-4">
            <div className="divide-y divide-border rounded-xl border border-border px-3">
              {line("To", d.to.join(", ") || "-")}
              {line("Cc", d.cc.join(", ") || "-")}
              {d.bcc.length > 0 && line("Bcc", d.bcc.join(", "))}
              {line("Subject", d.subject ?? "-")}
              {line("Status", <>{d.status === "SENT" ? <Badge tone="success">Sent{d.resentAt ? " (resent)" : ""}</Badge> : <Badge tone="danger">Failed</Badge>}{d.error && <span className="ml-2 text-xs text-loss">{d.error}</span>}</>)}
              {line(d.status === "SENT" ? "Sent at" : "Tried at", `${when(d.sentAt ?? d.createdAt)}${d.attempts > 1 ? ` · ${d.attempts} tries` : ""}`)}
              {d.versions.length > 0 && line("Version", d.versions.map((v) => `V${v}`).join(", "))}
              {line("Attachments", d.attachments.length ? d.attachments.join(", ") : "None")}
              {d.payment && line("Accounts", <><Badge tone={PAY[d.payment.status].tone} dot>{PAY[d.payment.status].label}</Badge>{d.payment.reply && <ReplyLine r={d.payment.reply} />}</>)}
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Message</p>
              {/* The saved message, shown in a sandbox (no scripts). The allowance table below it is drawn by the mail template. */}
              <iframe title="Email message" sandbox="" srcDoc={`<body style="font-family:system-ui,sans-serif;font-size:14px;color:#111827;margin:12px">${d.body}</body>`} className="h-40 w-full rounded-xl border border-border bg-white" />
            </div>
            {d.people.map((p, i) => (
              <div key={i} className="overflow-x-auto rounded-xl border border-border">
                <div className="flex flex-wrap justify-between gap-2 bg-[#f4f7fc] px-3 py-2 text-sm"><b className="text-navy">{p.name ?? "Person"}{p.employeeId ? ` · ${p.employeeId}` : ""}{p.version ? ` · V${p.version}` : ""}</b><span className="flex items-center gap-2">{p.payment && <Badge tone={PAY[p.payment.status].tone} dot>{PAY[p.payment.status].label}</Badge>}<span className="font-semibold tabular-nums">{inr(p.total)}</span></span></div>
                {!!p.history?.length && (
                  <div className="border-b border-border px-3 py-2">
                    <p className="text-[11px] font-semibold uppercase text-muted-foreground">Accounts replies</p>
                    {p.history.map((h, k) => <div key={k} className="flex flex-wrap items-start gap-2 py-1">{h.status && h.status in PAY && <Badge tone={PAY[h.status as PaymentStatus].tone}>{PAY[h.status as PaymentStatus].label}</Badge>}<ReplyLine r={h} /></div>)}
                  </div>
                )}
                <table className="w-full min-w-[36rem] text-xs">
                  <thead className="text-left text-muted-foreground"><tr><th className="px-3 py-1.5">From</th><th className="px-3 py-1.5">To</th><th className="px-3 py-1.5">Description</th><th className="px-3 py-1.5 text-right">Days</th><th className="px-3 py-1.5 text-right">Per day</th><th className="px-3 py-1.5 text-right">Amount</th></tr></thead>
                  <tbody>{p.rows.map((r, j) => <tr key={j} className="border-t border-border"><td className="px-3 py-1.5">{r.fromDate}</td><td className="px-3 py-1.5">{r.toDate}</td><td className="px-3 py-1.5">{r.description}</td><td className="px-3 py-1.5 text-right tabular-nums">{r.days}</td><td className="px-3 py-1.5 text-right tabular-nums">{inr(r.perDay)}</td><td className="px-3 py-1.5 text-right tabular-nums">{inr(r.amount)}</td></tr>)}</tbody>
                </table>
              </div>
            ))}
          </div>
        )}
    </Modal>
  );
}
