"use client";

import Link from "next/link";
import { CheckCircle2, Clock, Crown, UserCheck, XCircle, type LucideIcon } from "lucide-react";
import { ErrorState, RowsSkeleton } from "@/components/ui/states";
import { MODE_LABEL, useApprovalPolicy } from "@/lib/api/inhouseApproval";
import { useApprovalSummary, type QueueTab } from "@/lib/api/planApproval";
import { useAuth } from "@/lib/auth";
import { inr } from "@/components/ops/plan/leg-card";
import { ApprovalQueue, TAB_TITLE } from "./approval-queue";

export const approverBase = (stage: "HEAD" | "CMD") => (stage === "HEAD" ? "/operation-head" : "/cmd");

/** Landing page of Operation Head and CMD: counts per section, the policy, and what is waiting now. */
export function ApproverDashboard({ stage }: { stage: "HEAD" | "CMD" }) {
  const { user } = useAuth();
  const q = useApprovalPolicy();
  const s = useApprovalSummary();
  const base = approverBase(stage);
  const Icon = stage === "HEAD" ? UserCheck : Crown;
  const title = stage === "HEAD" ? "Operation Head" : "CMD";
  const mine: QueueTab = stage === "HEAD" ? "pending" : "cmd";
  type Card = { tab: QueueTab; icon: LucideIcon; tone: string; lines?: number; amount?: number };
  const cards = ([
    { tab: "pending", icon: Clock, tone: "text-approval", lines: s.data?.lines.pendingHead, amount: s.data?.amounts.pendingHead },
    { tab: "cmd", icon: Crown, tone: "text-royal", lines: s.data?.lines.pendingCmd, amount: s.data?.amounts.pendingCmd },
    { tab: "approved", icon: CheckCircle2, tone: "text-finance", lines: s.data?.lines.approved, amount: s.data?.amounts.approved },
    { tab: "rejected", icon: XCircle, tone: "text-loss", lines: s.data?.lines.rejected },
  ] as Card[]).filter((c) => stage === "HEAD" || c.tab !== "pending");
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#dbe6fb] bg-gradient-to-r from-[#EEF4FF] to-[#F8FAFF] px-5 py-4 text-navy shadow-soft">
        <span className="grid size-11 place-items-center rounded-xl bg-royal/10 text-royal"><Icon className="size-6" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold">{title} dashboard</h1>
          <p className="text-sm text-muted-foreground">Welcome{user?.name ? `, ${user.name}` : ""}. Recce allocation approvals of every project.</p>
        </div>
        {q.data && <p className="text-sm text-muted-foreground">Approval: <strong className="text-navy">{MODE_LABEL[q.data.mode]}</strong></p>}
      </header>

      {s.isError ? <ErrorState error={s.error} onRetry={() => s.refetch()} title="Could not load the counts" />
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the approval policy" />
        : (
          <section className={`grid gap-3 sm:grid-cols-2 ${stage === "HEAD" ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
            {cards.map((c) => (
              <Link key={c.tab} href={`${base}/approvals/${c.tab}`} className="rounded-2xl border border-border bg-surface p-4 shadow-soft transition-colors hover:border-royal">
                <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><c.icon className={`size-4 ${c.tone}`} aria-hidden />{TAB_TITLE[c.tab]}</p>
                {s.isPending ? <RowsSkeleton rows={1} className="mt-2" /> : (
                  <>
                    <p className="mt-1 text-2xl font-bold text-navy">{s.data.projects[c.tab]} <span className="text-sm font-medium text-muted-foreground">project{s.data.projects[c.tab] === 1 ? "" : "s"}</span></p>
                    <p className="text-xs text-muted-foreground">{c.lines ?? 0} allocation{c.lines === 1 ? "" : "s"}{c.amount != null ? ` · ${inr(c.amount)}` : ""}</p>
                  </>
                )}
              </Link>
            ))}
          </section>
        )}

      <div>
        <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-bold text-navy">Waiting for you</h2><Link href={`${base}/approvals/${mine}`} className="text-sm font-semibold text-royal hover:underline">See all</Link></div>
        <ApprovalQueue tab={mine} compact detailHref={(id) => `${base}/projects/${id}`} />
      </div>
    </div>
  );
}
