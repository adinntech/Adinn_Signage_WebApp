"use client";

import { useState } from "react";
import { Crown, History, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import { MODE_LABEL, useApprovalPolicy, usePolicyHistory, useSaveApprovalPolicy, type ApprovalMode } from "@/lib/api/inhouseApproval";
import { useAuth } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/nav";
import { cn } from "@/lib/utils";

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-");

const MODES: { key: ApprovalMode; icon: typeof UserCheck; text: (limit: string) => string }[] = [
  { key: "HEAD_ONLY", icon: UserCheck, text: () => "Operation Head approves or rejects every amount. Head approval is final, even above the limit." },
  { key: "HEAD_CMD", icon: Crown, text: (l) => `Up to ${l}: Operation Head is final. Above ${l}: Operation Head first, then CMD.` },
];

const show = (field: string, v: unknown) => (v == null ? "-" : field === "limit" ? rupees(Number(v)) : MODE_LABEL[v as ApprovalMode] ?? String(v));

/** Admin: the Operation Head limit and the approval mode for in-house recce allocations. */
export function InhouseApprovalPolicyPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can("inhouse:policy");
  const q = useApprovalPolicy();
  const history = usePolicyHistory(canEdit);
  const save = useSaveApprovalPolicy();
  const [limit, setLimit] = useState<string | null>(null);
  const [mode, setMode] = useState<ApprovalMode | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (q.isPending) return <RowsSkeleton rows={6} className="p-4" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the approval policy" />;
  const p = q.data;
  const limitText = limit ?? String(p.limit);
  const modeNow = mode ?? p.mode;
  const dirty = limitText !== String(p.limit) || modeNow !== p.mode;
  const limitShown = Number(limitText) >= 0 ? rupees(Number(limitText)) : rupees(p.limit);

  function submit() {
    const n = Number(limitText);
    if (limitText.trim() === "" || !(n >= 0)) return setErrors({ limit: "Enter an amount, 0 or more" });
    setErrors({});
    save.mutate({ limit: n, mode: modeNow }, {
      onSuccess: () => { toast("Approval policy saved. New approval requests use it."); setLimit(null); setMode(null); },
      onError: (err) => { const fe = fieldErrorsOf(err); if (Object.keys(fe).length) setErrors(fe); else toast(errorMessage(err), "error"); },
    });
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold text-[#0f172a]">In-house Amount Approval</h1>
        <p className="mt-1 text-sm text-[#1e40af]">The limit is checked for each in-house employee&apos;s amount, not the project total. Vendor allocations need <span className="text-royal">Operation Head</span> approval only.</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <div className="border-b border-[#fde3c8] bg-[#fff4e8] px-4 py-3"><h2 className="text-sm font-semibold text-[#9a3412]">Operation Head limit</h2></div>
          <div className="p-4">
            <Field label="Limit per in-house employee (₹)" htmlFor="ih-limit" hint="Exactly this amount needs Operation Head only" error={errors.limit}>
              <Input id="ih-limit" format="decimal" disabled={!canEdit} value={limitText} onChange={(e) => setLimit(e.target.value)} aria-invalid={!!errors.limit} />
            </Field>
            <p className="mt-2 text-xs text-muted-foreground">Last changed: {when(p.updatedAt)}</p>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
          <div className="border-b border-[#dbe5fb] bg-[#eaf1fd] px-4 py-3"><h2 className="text-sm font-semibold text-navy">Approval mode</h2></div>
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
                  <span className={cn("text-xs leading-5", on ? "text-[#4338ca]/80" : "text-muted-foreground")}>{m.text(limitShown)}</span>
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
            {dirty && <Button variant="outline" onClick={() => { setLimit(null); setMode(null); setErrors({}); }}>Discard</Button>}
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
            : !history.data.length ? <EmptyState icon={History} title="No changes yet" description="The default policy is in use: ₹5,000 limit, Operation Head + CMD." className="py-6" />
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
