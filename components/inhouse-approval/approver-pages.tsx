"use client";

import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useApprovalSummary, type QueueTab } from "@/lib/api/planApproval";
import { cn } from "@/lib/utils";
import { InhouseMailHistory } from "@/components/inhouse-allowance/mail-history";
import { ApprovalDetail } from "./approval-detail";
import { ApprovalQueue, TAB_TITLE } from "./approval-queue";
import { approverBase } from "./approver-dashboard";

const TABS: QueueTab[] = ["pending", "cmd", "approved", "rejected"];
const BADGE: Record<QueueTab, string> = { pending: "bg-approval text-white", cmd: "bg-approval text-white", approved: "bg-finance text-white", rejected: "bg-loss text-white" };

/** /operation-head/approvals/[tab] and /cmd/approvals/[tab]: the four sections as tabs. */
export function ApproverQueuePage({ stage }: { stage: "HEAD" | "CMD" }) {
  const { tab } = useParams<{ tab: string }>();
  const summary = useApprovalSummary();
  const base = approverBase(stage);
  // 2026-12-24: CMD only: the allowance mails sent to Accounts after the approvals.
  const mails = stage === "CMD" && tab === "mails";
  if (!mails && !TABS.includes(tab as QueueTab)) notFound();
  // CMD works only on what the Operation Head already approved: no Head-pending section.
  const order = stage === "CMD" ? (["cmd", "approved", "rejected"] as QueueTab[]) : TABS;
  if (!mails && !order.includes(tab as QueueTab)) notFound();
  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <h1 className="text-xl font-bold text-navy">Recce allocation approvals</h1>
      <nav aria-label="Sections" className="flex flex-wrap gap-1.5">
        {order.map((t) => {
          const n = summary.data?.projects[t];
          return (
            <Link key={t} href={`${base}/approvals/${t}`} aria-current={t === tab ? "page" : undefined} className={cn("inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold", t === tab ? "border-royal bg-[#eef4ff] text-royal" : "border-border text-muted-foreground hover:text-navy")}>
              {TAB_TITLE[t]}
              {n != null && <span aria-label={`${n} project(s)`} className={cn("min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold tabular-nums", n === 0 ? "bg-muted text-muted-foreground" : BADGE[t])}>{n}</span>}
            </Link>
          );
        })}
        {stage === "CMD" && (
          <Link href={`${base}/approvals/mails`} aria-current={mails ? "page" : undefined} className={cn("inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold", mails ? "border-royal bg-[#eef4ff] text-royal" : "border-border text-muted-foreground hover:text-navy")}>Mail history</Link>
        )}
      </nav>
      {mails ? <InhouseMailHistory source="CMD_APPROVAL" listing /> : <ApprovalQueue tab={tab as QueueTab} detailHref={(id) => `${base}/projects/${id}`} />}
    </div>
  );
}

export function ApproverProjectPage({ stage }: { stage: "HEAD" | "CMD" }) {
  return <ApprovalDetail stage={stage} backHref={`${approverBase(stage)}/approvals/${stage === "HEAD" ? "pending" : "cmd"}`} />;
}
