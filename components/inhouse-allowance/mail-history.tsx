"use client";

import { RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useInhouseMails, useResendInhouseMail, type InhouseMailSource } from "@/lib/api/inhouseAllowance";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

/** 2026-12-24 (CMD): the allowance mails to Accounts (CMD approval / overflow release), sent or failed; a failed one can be resent. */
export function InhouseMailHistory({ source, projectId, title }: { source: InhouseMailSource; projectId?: string; title?: string }) {
  const toast = useToast();
  const q = useInhouseMails(source, projectId);
  const resend = useResendInhouseMail();
  const body = q.isPending ? <RowsSkeleton rows={4} className="p-4" />
    : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the mail history" />
    : !q.data.length ? <EmptyState title="No mails yet" description={source === "CMD_APPROVAL" ? "The mail to Accounts after your approval of an in-house allocation shows here." : "The mail to Accounts after you release an overflow amount shows here."} />
    : (
      <div className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="sticky top-0 bg-[#f4f7fc] text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-3">Request ID</th>{!projectId && <th className="p-3">Project</th>}<th className="p-3">Person</th><th className="p-3 text-right">Amount</th><th className="p-3">To / Cc</th><th className="p-3">Status</th><th className="p-3">Time</th></tr>
          </thead>
          <tbody>
            {q.data.map((m) => (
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
      {body}
    </section>
  );
}
