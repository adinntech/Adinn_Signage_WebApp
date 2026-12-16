"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, MapPin } from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { useProjectLifecycles, type PersonLifecycle } from "@/lib/api/projectTracking";
import { fmtAt } from "./ui";

const LIFECYCLE = { ACTIVE: { label: "Active", color: "#1D4ED8", bg: "#EFF6FF" }, REWORK_REQUIRED: { label: "Rework Required", color: "#B91C1C", bg: "#FEF2F2" }, COMPLETED: { label: "Completed", color: "#047857", bg: "#ECFDF5" } } as const;
const SESSION = { NOT_STARTED: { label: "Not Started", color: "#64748B", bg: "#F1F5F9" }, IN_PROGRESS: { label: "In Progress", color: "#B45309", bg: "#FFFBEB" }, ENDED: { label: "Ended", color: "#475569", bg: "#F1F5F9" } } as const;

const Pill = ({ s }: { s: { label: string; color: string; bg: string } }) => (
  <span className="inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: s.color, background: s.bg }}>{s.label}</span>
);

const gpsText = (g: { lat: number; lng: number; accuracy: number; flags: string[] }) => `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)} (±${Math.round(g.accuracy)} m${g.flags.includes("UNVERIFIED") ? ", unverified" : ""})`;
function Gps({ g }: { g: { lat: number; lng: number; accuracy: number; flags: string[] } | null | undefined }) {
  if (!g) return <>-</>;
  return (
    <a href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#2563EB] hover:underline">
      <MapPin className="size-3.5 shrink-0" aria-hidden />{gpsText(g)}
    </a>
  );
}

/** Each person's own Start / End state on this project (read only). Never a shared project-wide status. */
export function ProjectLifecycles({ projectId }: { projectId: string }) {
  const q = useProjectLifecycles(projectId);
  const [open, setOpen] = useState<string | null>(null);
  const th = "bg-[#F9FAFB] px-3 py-2.5 text-left text-xs font-semibold text-[#4B5563]";
  const rows = q.data?.items ?? [];
  return (
    <div className="rounded-2xl border border-[#EEF0F3] bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-[#111827]">Project Start / End by person</h3>
      {q.isLoading ? <p className="text-sm text-[#6B7280]">Loading…</p> : q.isError ? <p className="text-sm text-[#B91C1C]">Could not load the Start / End status.</p> : rows.length === 0 ? (
        <EmptyState title="No one has been assigned yet" description="Start / End status appears once shops are assigned to a person." />
      ) : (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-[#EEF0F3]">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="sticky top-0 z-[1]">
              <tr>
                <th className={th}><span className="sr-only">Details</span></th><th className={th}>Name</th><th className={th}>Type</th><th className={th}>Lifecycle</th><th className={th}>Session</th>
                <th className={`${th} text-right`}>Assigned</th><th className={`${th} text-right`}>Submitted</th><th className={`${th} text-right`}>Pending</th><th className={`${th} text-right`}>Rework</th>
                <th className={th}>Started</th><th className={th}>Start GPS</th><th className={th}>Ended</th><th className={th}>Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {rows.map((r: PersonLifecycle) => {
                const key = `${r.channel}-${r.assignee.id}`;
                const last = r.sessions[0];
                const isOpen = open === key;
                return (
                  <Fragment key={key}>
                    <tr className="hover:bg-[#FAFAFB]">
                      <td className="px-2 py-2.5"><button type="button" aria-label={isOpen ? "Hide history" : "Show history"} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)} className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button></td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">{r.assignee.name}{r.vendorName ? <span className="block text-xs font-normal text-[#6B7280]">{r.vendorName}</span> : null}</td>
                      <td className="px-3 py-2.5">{r.channel === "VENDOR" ? "Vendor" : "In-house"}</td>
                      <td className="px-3 py-2.5"><Pill s={LIFECYCLE[r.lifecycle]} /></td>
                      <td className="px-3 py-2.5"><Pill s={SESSION[r.sessionState]} /></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.counts.assigned}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#16A34A]">{r.counts.submitted}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#D97706]">{r.counts.pending}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#DC2626]">{r.counts.rework}</td>
                      <td className="px-3 py-2.5">{fmtAt(last?.startedAt ?? r.startedAt)}</td>
                      <td className="px-3 py-2.5"><Gps g={last?.startGps} /></td>
                      <td className="px-3 py-2.5">{fmtAt(r.endedAt)}</td>
                      <td className="px-3 py-2.5">{r.completedAt ? <>{fmtAt(r.completedAt)}{r.completedBy ? <span className="block text-xs text-[#6B7280]">by {r.completedBy}</span> : null}</> : "-"}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-[#FAFAFB]">
                        <td />
                        <td colSpan={12} className="px-3 py-3">
                          {r.sessions.length === 0 ? <p className="text-xs text-[#6B7280]">No Start / End yet.</p> : (
                            <ul className="space-y-1.5 text-xs text-[#374151]">
                              {r.sessions.map((s) => (
                                <li key={s.id} className="flex flex-wrap gap-x-4 gap-y-0.5">
                                  <span><b>Start</b> {fmtAt(s.startedAt)}{s.startedBy ? ` by ${s.startedBy}` : ""}</span>
                                  <span><Gps g={s.startGps} /></span>
                                  <span><b>{s.endKind === "COMPLETE_END" ? "Complete & End" : s.endKind === "AUTO_END" ? "Auto End" : "End"}</b> {s.endedAt ? `${fmtAt(s.endedAt)}${s.endedBy ? ` by ${s.endedBy}` : ""}` : "(active)"}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
