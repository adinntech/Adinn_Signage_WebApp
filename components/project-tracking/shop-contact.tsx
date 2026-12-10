"use client";

import { useState } from "react";
import { Mic, PauseCircle, PhoneCall, PhoneOff, Play, ShieldCheck } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { CONTACT_LABEL, useContactVoiceUrl, useShopContact, type ContactAttempt, type ContactStatus } from "@/lib/api/shopContact";
import { cn } from "@/lib/utils";
import { fmtAt } from "./ui";

const TONE: Record<ContactStatus, { cls: string; icon: typeof PhoneCall }> = {
  CONTACT_PENDING: { cls: "bg-[#EFF6FF] text-[#1D4ED8]", icon: PhoneCall },
  ON_HOLD: { cls: "bg-[#FFFBEB] text-[#B45309]", icon: PauseCircle },
  CONTACT_CONFIRMED: { cls: "bg-[#ECFDF5] text-[#047857]", icon: ShieldCheck },
};

export function ContactBadge({ status }: { status: ContactStatus }) {
  const t = TONE[status];
  const Icon = t.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", t.cls)}>
      <Icon className="size-3" aria-hidden />
      {CONTACT_LABEL[status]}
    </span>
  );
}

/** One voice note: fetched through the authorised route only when the reviewer presses play. */
function Voice({ siteId, attemptId, file }: { siteId: string; attemptId: string; file: { id: string; name: string } }) {
  const [on, setOn] = useState(false);
  const { url, failed, loading } = useContactVoiceUrl(siteId, attemptId, file.id, on);
  if (!on) {
    return (
      <button type="button" onClick={() => setOn(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2 py-1 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]">
        <Play className="size-3.5" aria-hidden /> <Mic className="size-3.5 text-[#6B7280]" aria-hidden /> {file.name}
      </button>
    );
  }
  if (loading) return <Skeleton className="h-9 w-64 rounded-lg" />;
  if (failed || !url) return <p className="text-xs text-[#B91C1C]">Could not load this voice note.</p>;
  return <audio controls autoPlay src={url} className="h-9 max-w-full" aria-label={`Voice note ${file.name}`} />;
}

function Attempt({ siteId, a }: { siteId: string; a: ContactAttempt }) {
  return (
    <li className="relative pl-7">
      <span className={cn("absolute left-0 top-0.5 grid size-5 place-items-center rounded-full text-[10px] font-bold text-white", a.attended ? "bg-[#16A34A]" : "bg-[#F59E0B]")}>{a.attemptNo}</span>
      <p className="text-sm font-semibold text-[#111827]">
        Attempt {a.attemptNo} <span className="font-normal text-[#6B7280]">· {fmtAt(a.createdAt)}</span>
      </p>
      <p className="text-xs text-[#374151]">
        Contact result: <b>{a.attended ? "Yes" : "No"}</b> · {CONTACT_LABEL[a.previousStatus]} → <b>{CONTACT_LABEL[a.newStatus]}</b>
      </p>
      {a.reasonLabel && <p className="text-xs text-[#374151]">Reason: <b>{a.reasonLabel}</b></p>}
      {a.remarks && <p className="whitespace-pre-wrap break-words text-xs text-[#374151]">Remarks: {a.remarks}</p>}
      <p className="text-[11px] text-[#6B7280]">{a.by ?? "-"} · {a.userType === "VENDOR" ? "Vendor" : "In-house"}</p>
      {a.voice.length > 0 && <div className="mt-1 flex flex-wrap gap-2">{a.voice.map((v) => <Voice key={v.id} siteId={siteId} attemptId={a.id} file={v} />)}</div>}
    </li>
  );
}

/** Shop Contact & Hold details of one shop (Recce Tracking shop panel). Read only. */
export function ShopContactCard({ siteId }: { siteId: string }) {
  const q = useShopContact(siteId);
  if (q.isPending) return <Skeleton className="h-24 rounded-2xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="Could not load the shop contact" />;
  const d = q.data;
  const c = d.contact;
  // Nothing to show for a shop started before contact verification existed and never called through the app.
  if (!c.required && c.attemptCount === 0) return null;
  const held = c.status === "ON_HOLD";
  return (
    <section className={cn("rounded-2xl border bg-white p-4 shadow-sm", held ? "border-[#FCD34D]" : "border-[#EEF0F3]")} aria-label="Shop contact verification">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#111827]">{held ? <PhoneOff className="size-4 text-[#B45309]" aria-hidden /> : <PhoneCall className="size-4 text-[#2563EB]" aria-hidden />} Shop Contact Verification</h3>
          <p className="text-xs text-[#6B7280]">
            {d.project.code} · {d.project.name} · {d.shop.name ?? "-"} #{d.shop.siteCode}
          </p>
        </div>
        <ContactBadge status={c.status} />
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div><dt className="text-[#6B7280]">Assigned recce person</dt><dd className="font-semibold text-[#111827]">{d.assigned.name ?? "-"} <span className="font-normal text-[#6B7280]">({d.assigned.userType === "VENDOR" ? "Vendor" : d.assigned.userType === "IN_HOUSE" ? "In-house" : "Not allocated"})</span></dd></div>
        <div><dt className="text-[#6B7280]">Total contact attempts</dt><dd className="font-semibold tabular-nums text-[#111827]">{c.attemptCount}</dd></div>
        <div><dt className="text-[#6B7280]">Latest attempt</dt><dd className="font-semibold text-[#111827]">{fmtAt(c.lastAttemptAt)}</dd></div>
        {held && (
          <>
            <div><dt className="text-[#6B7280]">Hold reason</dt><dd className="font-semibold text-[#B45309]">{c.latestHoldReason?.label ?? "-"}</dd></div>
            <div><dt className="text-[#6B7280]">On hold since</dt><dd className="font-semibold text-[#111827]">{fmtAt(c.heldAt)}</dd></div>
          </>
        )}
        {c.confirmedAt && <div><dt className="text-[#6B7280]">Contact confirmed</dt><dd className="font-semibold text-[#047857]">{fmtAt(c.confirmedAt)}</dd></div>}
      </dl>
      {d.history.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">Contact history</p>
          <ol className="space-y-3">{d.history.map((a) => <Attempt key={a.id} siteId={siteId} a={a} />)}</ol>
        </div>
      )}
    </section>
  );
}
