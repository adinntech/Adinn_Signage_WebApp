"use client";

import { useMemo, useState } from "react";
import { RotateCw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useInhouseMails, useResendInhouseMail, type InhouseMailSource } from "@/lib/api/inhouseAllowance";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** YYYY-MM-DD of a time in India (for the date filters). */
const istDay = (s: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(s));
const when = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

/** 2026-12-24 (CMD): the allowance mails to Accounts (CMD approval / overflow release), sent or failed; a failed one can be resent. */
export function InhouseMailHistory({ source, projectId, title, people }: { source: InhouseMailSource; projectId?: string; title?: string; /** 2026-12-25: given = the filter bar (search, dates, person). */ people?: { id: string; name: string }[] }) {
  const toast = useToast();
  const q = useInhouseMails(source, projectId);
  const resend = useResendInhouseMail();
  const [f, setF] = useState({ q: "", from: "", to: "", person: "" });
  const filtered = !!(f.q.trim() || f.from || f.to || f.person);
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
        if (t && ![m.id, ...m.people, ...m.to, ...m.cc, m.status, m.status === "SENT" ? "sent" : "failed"].some((x) => x.toLowerCase().includes(t))) return false;
        return true;
      });
  }, [q.data, f]);
  const bar = people && (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3">
      <label className="min-w-[14rem] flex-1 text-xs font-medium text-muted-foreground">Search
        <span className="relative mt-1 block"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Request ID, person, email, status" className="pl-8" aria-label="Search mails" /></span>
      </label>
      <label className="w-40 text-xs font-medium text-muted-foreground">From date<DateInput allowPast clearable value={f.from} max={f.to || undefined} onChange={(v) => setF({ ...f, from: v })} wrapperClassName="mt-1" aria-label="From date" /></label>
      <label className="w-40 text-xs font-medium text-muted-foreground">To date<DateInput allowPast clearable value={f.to} min={f.from || undefined} onChange={(v) => setF({ ...f, to: v })} wrapperClassName="mt-1" aria-label="To date" /></label>
      <label className="w-48 text-xs font-medium text-muted-foreground">In-house person
        <Select className="mt-1" value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })} aria-label="In-house person">
          <option value="">All persons</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>
      <Button variant="outline" disabled={!filtered} onClick={() => setF({ q: "", from: "", to: "", person: "" })}><X className="mr-1 size-4" aria-hidden />Clear filters</Button>
    </div>
  );
  const body = q.isPending ? <RowsSkeleton rows={4} className="p-4" />
    : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the mail history" />
    : filtered && !rows.length ? <EmptyState title="No mail matches these filters" description="Change or clear the filters." />
    : !q.data.length ? <EmptyState title="No mails yet" description={source === "CMD_APPROVAL" ? "The mail to Accounts after your approval of an in-house allocation shows here." : "The mail to Accounts after you release an overflow amount shows here."} />
    : (
      <div className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="sticky top-0 bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Request ID</th>{!projectId && <th className="p-3">Project</th>}<th className="p-3">Person</th><th className="p-3 text-right">Amount</th><th className="p-3">To / Cc</th><th className="p-3">Status</th><th className="p-3">Time</th></tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t border-border align-top">
                <td className="p-3 font-mono text-xs">{m.id}</td>
                {!projectId && <td className="p-3">{m.projectCode ?? "-"}<div className="text-xs text-muted-foreground">{m.projectName}</div></td>}
                <td className="p-3">{m.people.join(", ") || "-"}</td>
                <td className="p-3 text-right font-semibold tabular-nums">{inr(m.amount)}</td>
                <td className="max-w-[16rem] p-3 text-xs"><div className="break-words">{m.to.join(", ") || "-"}</div>{m.cc.length > 0 && <div className="break-words text-muted-foreground">Cc: {m.cc.join(", ")}</div>}</td>
                <td className="max-w-[16rem] p-3">
                  {m.status === "SENT" ? <Badge tone="success">Sent{m.resentAt ? " (resent)" : ""}</Badge> : <Badge tone="danger">Failed</Badge>}
                  {m.status === "FAILED" && m.error && <div className="mt-1 break-words text-xs text-loss">{m.error}</div>}
                  {m.status === "FAILED" && m.canResend && (
                    <Button size="sm" variant="outline" className="mt-2" loading={resend.isPending && resend.variables === m.id} disabled={resend.isPending}
                      onClick={() => resend.mutate(m.id, { onSuccess: () => toast(`Mail ${m.id} sent`), onError: (e) => toast(errorMessage(e), "error") })}>
                      <RotateCw className="mr-1 size-3.5" aria-hidden />Resend
                    </Button>
                  )}
                </td>
                <td className="p-3 text-xs">{when(m.sentAt ?? m.createdAt)}{m.attempts > 1 && <div className="text-muted-foreground">{m.attempts} tries</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <section className="space-y-2">
      {title && <h2 className="font-semibold text-navy">{title}</h2>}
      {bar}
      {people && !q.isPending && !q.isError && <p className="text-xs text-muted-foreground">{filtered ? `${rows.length} of ${q.data.length}` : q.data.length} mail{(filtered ? rows.length : q.data.length) === 1 ? "" : "s"}</p>}
      {body}
    </section>
  );
}
