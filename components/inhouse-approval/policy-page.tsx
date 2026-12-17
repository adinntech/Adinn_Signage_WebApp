"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { MODE_LABEL, RELEASE_BY_LABEL, useApprovalPolicy, usePolicyHistory, useSaveApprovalPolicy, type ApprovalMode, type ReleaseBy } from "@/lib/api/inhouseApproval";
import { useAuth } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/nav";
import { cn } from "@/lib/utils";

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

// 2026-12-10: no amount limit any more; the mode alone decides who approves. Old limit changes still show in the history.
const MODES: { key: ApprovalMode; text: string }[] = [
  { key: "HEAD_ONLY", text: "Operation Head approves or rejects every in-house and vendor allocation. Head approval is final." },
  { key: "HEAD_CMD", text: "Every in-house and vendor allocation needs two approvals: Operation Head first, then CMD." },
];

const RELEASES: { key: ReleaseBy; text: string }[] = [
  { key: "OPERATIONS", text: "Operations sets the first release of each in-house person when sending the plan (optional). Head and CMD see it." },
  { key: "HEAD", text: "Operations only assigns the shops (in-house and vendor). The Operation Head must type the first release of each in-house person while approving; CMD sees it." },
];

const show = (field: string, v: unknown) => (v == null ? "-" : field === "limit" ? rupees(Number(v)) : field === "releaseBy" ? RELEASE_BY_LABEL[v as ReleaseBy] ?? String(v) : MODE_LABEL[v as ApprovalMode] ?? String(v));

/** Admin: the approval mode for recce allocations (in-house and vendor). */
export function InhouseApprovalPolicyPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can("inhouse:policy");
  const q = useApprovalPolicy();
  const history = usePolicyHistory(canEdit);
  const save = useSaveApprovalPolicy();
  const [mode, setMode] = useState<ApprovalMode | null>(null);
  const [rel, setRel] = useState<ReleaseBy | null>(null);

  if (q.isPending) return <RowsSkeleton rows={6} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the approval policy" />;
  const p = q.data;
  const modeNow = mode ?? p.mode;
  const relNow = rel ?? p.releaseBy ?? "OPERATIONS";
  const dirty = modeNow !== p.mode || relNow !== (p.releaseBy ?? "OPERATIONS");

  function submit() {
    save.mutate({ mode: modeNow, releaseBy: relNow }, {
      onSuccess: () => { toast("Approval policy saved. New approval requests use it."); setMode(null); setRel(null); },
      onError: (err) => toast(errorMessage(err), "error"),
    });
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold text-[#0f172a]">In-house Amount Approval</h1>
        <p className="mt-1 text-sm text-[#1e40af]">Choose who approves the recce allocations (in-house staff and vendors) before the shops go to the mobile app.</p>
      </header>

      <div>
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dbe5fb] bg-[#eaf1fd] px-4 py-3"><h2 className="text-sm font-semibold text-navy">Approval mode</h2><span className="text-xs text-muted-foreground">Last changed: {when(p.updatedAt)}</span></div>
          <div role="radiogroup" aria-label="Approval mode" className="grid gap-3 p-4 sm:grid-cols-2">
            {MODES.map((m) => {
              const on = modeNow === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!canEdit}
                  onClick={() => setMode(m.key)}
                  className={cn("flex flex-col gap-1.5 rounded-xl border-2 p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed", on ? "border-[#818cf8] bg-[#eef0ff] shadow-soft" : "border-border bg-surface hover:border-[#c7d2fe]")}
                >
                  <span className={cn("flex items-center gap-2 text-sm font-bold", on ? "text-[#4338ca]" : "text-[#0f172a]")}>{MODE_LABEL[m.key]}</span>
                  <span className={cn("text-xs leading-5", on ? "text-[#4338ca]/80" : "text-muted-foreground")}>{m.text}</span>
                </button>
              );
            })}
          </div>
        </section>
        <section className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <div className="border-b border-[#dbe5fb] bg-[#eaf1fd] px-4 py-3">
            <h2 className="text-sm font-semibold text-navy">First release amount set by</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">In-house only. The first release must be less than the total (e.g. total ₹2,000: release ₹1,000 / ₹1,500 / ₹1,700). The balance is released after the bills are approved.</p>
          </div>
          <div role="radiogroup" aria-label="First release amount set by" className="grid gap-3 p-4 sm:grid-cols-2">
            {RELEASES.map((m) => {
              const on = relNow === m.key;
              return (
                <button key={m.key} type="button" role="radio" aria-checked={on} disabled={!canEdit} onClick={() => setRel(m.key)}
                  className={cn("flex flex-col gap-1.5 rounded-xl border-2 p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed", on ? "border-[#818cf8] bg-[#eef0ff] shadow-soft" : "border-border bg-surface hover:border-[#c7d2fe]")}>
                  <span className={cn("flex items-center gap-2 text-sm font-bold", on ? "text-[#4338ca]" : "text-[#0f172a]")}>{RELEASE_BY_LABEL[m.key]}</span>
                  <span className={cn("text-xs leading-5", on ? "text-[#4338ca]/80" : "text-muted-foreground")}>{m.text}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {canEdit ? (
        <div className="sticky bottom-3 flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5 shadow-soft">
          <p className="text-sm text-muted-foreground">{dirty ? "You have unsaved changes." : "The policy is saved."}</p>
          <div className="flex gap-2">
            {dirty && <Button variant="outline" onClick={() => { setMode(null); setRel(null); }}>Discard</Button>}
            <Button className="bg-[#4f46e5] px-6 hover:bg-[#4338ca]" disabled={!dirty} loading={save.isPending} onClick={submit}>Save policy</Button>
          </div>
        </div>
      ) : (
        <p className="rounded-lg bg-[#eef4ff] p-3 text-sm text-navy">Only an administrator can change this policy.</p>
      )}

      {canEdit && (
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <h2 className="px-4 py-3 text-sm font-bold text-[#0f172a]">Change history</h2>
          {history.isPending ? <RowsSkeleton rows={3} className="px-4 pb-4" />
            : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} title="Could not load the history" />
            : !history.data.length ? <EmptyState icon={History} title="No changes yet" description="The default is in use: Operation Head + CMD." className="py-6" />
            : (
              <div className="max-h-80 overflow-auto border-t border-border">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="sticky top-0 bg-[#f1f5fd] text-left text-xs text-[#1e40af]">
                    <tr><th className="px-4 py-2.5 font-semibold">When</th><th className="px-4 py-2.5 font-semibold">By</th><th className="px-4 py-2.5 font-semibold">Change</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {history.data.map((h) => (
                      <tr key={h.id}>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{when(h.at)}</td>
                        <td className="px-4 py-3 font-semibold text-navy">{h.role === "SUPER_ADMIN" ? "Admin" : h.role ? (ROLE_LABELS[h.role] ?? h.role) : "-"}</td>
                        <td className="px-4 py-3 text-foreground">
                          {h.changes.map((c) => (
                            <p key={c.field}><span className="capitalize">{c.field}</span> <span className="text-muted-foreground">{show(c.field, c.oldValue)}</span> → <span className="font-semibold text-navy">{show(c.field, c.newValue)}</span></p>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </section>
      )}
    </div>
  );
}
