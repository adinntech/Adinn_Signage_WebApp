"use client";
import { showMobile } from "@/lib/input-format";

import { useState } from "react";
import { Building2, Check, Filter, Home, Info, Loader2, MapPin, Search, Smartphone, UserPlus, Users } from "lucide-react";
import { AddVendorLoginModal } from "@/components/vendors/vendor-logins";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useAssignLogins, useLegLogins, type LegLogins } from "@/lib/api/costing";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SectionHead } from "./section-head";

const label = (u: LegLogins["logins"][number]) => `${u.name}${u.phone ? ` · ${showMobile(u.phone)}` : ""}${u.employeeId ? ` · ${u.employeeId}` : ""}`;

type Row = LegLogins;
type StatusF = "" | "NOT_GIVEN" | "IN_PROGRESS" | "REJECTED";
const STATUS_F: [StatusF, string][] = [["", "All"], ["NOT_GIVEN", "Not given yet"], ["IN_PROGRESS", "In progress"], ["REJECTED", "Rejected · reassign"]];
const statusOk = (r: Row, s: StatusF) =>
  !s || (s === "NOT_GIVEN" ? r.unassigned > 0 : s === "IN_PROGRESS" ? r.holders.length > 0 : !!r.notReady?.some((n) => n.status === "REJECTED"));

/**
 * Last step of the recce operations login: after the shops are given to the in-house team or a vendor, pick the recce mobile
 * login (the vendor's own logins, or in-house executives) for every area. The shops then show in that login's app as In progress,
 * with the date, time and who assigned them.
 */
export function LoginAssign({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const toast = useToast();
  const q = useLegLogins(projectId, true);
  const assign = useAssignLogins(projectId);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [addFor, setAddFor] = useState<{ _id: string; name: string } | null>(null);
  // Search and status filter (2026-12-11): only change what is shown, not what is assigned.
  const [find, setFind] = useState("");
  const [st, setSt] = useState<StatusF>("");
  const rows = q.data ?? [];
  const chosen = rows.map((r) => ({ key: r.key, userId: pick[r.key] || (r.holders.length === 1 && !r.unassigned ? r.holders[0].userId : "") })).filter((x) => x.userId);
  const changed = rows.flatMap((r) => { const u = pick[r.key]; return u && !(r.holders.length === 1 && !r.unassigned && r.holders[0].userId === u) ? [{ key: r.key, userId: u }] : []; });
  const needle = find.trim().toLowerCase();
  const shown = rows.filter((r) => statusOk(r, st) && (!needle || [r.name, r.vendorName ?? "", ...r.logins.map((u) => u.name)].join(" ").toLowerCase().includes(needle)));
  const th = "px-4 py-3 font-semibold";

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-soft">
      <SectionHead icon={Smartphone} title="Give the shops to a recce mobile login" sub="Pick the login for each area. Its shops appear in that login's mobile app as In progress."
        right={rows.length > 0 ? (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label="Search district or vendor" className="rounded-xl pl-9" placeholder="Search district or vendor…" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={`Filter by status${st ? ` (${STATUS_F.find(([k]) => k === st)![1]})` : ""}`} className={cn("relative grid size-10 shrink-0 place-items-center rounded-xl border bg-surface shadow-soft hover:bg-[#F4F7FC]", st ? "border-royal text-royal" : "border-border text-navy")}>
                  <Filter className="size-4" aria-hidden />
                  {st && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-royal" aria-hidden />}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuLabel>Status</DropdownMenuLabel>
                {STATUS_F.map(([k, name]) => (
                  <DropdownMenuItem key={k || "all"} onSelect={() => setSt(k)}>
                    <Check className={cn("size-4", st === k ? "opacity-100" : "opacity-0")} aria-hidden />{name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : undefined}
      />
      {q.isPending ? (
        <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading logins…</p>
      ) : q.isError ? (
        <p className="p-4 text-sm text-loss">{errorMessage(q.error)}</p>
      ) : rows.length === 0 ? (
        <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Smartphone className="size-4 shrink-0 text-recce" aria-hidden /> No area is fully approved yet. Once the final approval is given, its shops go to the recce mobile app by themselves and show here.</p>
      ) : (
        <div className="overflow-x-auto px-4 pb-1">
          <table className="w-full min-w-[900px] overflow-hidden rounded-xl text-[13px]">
            <thead className="bg-[#eef3fb] text-left text-navy">
              <tr><th className={th}>District</th><th className={cn(th, "text-center")}>Shops</th><th className={th}>Team</th><th className={th}>Mobile login <span className="text-xs font-normal text-muted-foreground">(Assign login)</span></th><th className={th}>Status</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((r) => {
                const holder = r.holders.length === 1 && !r.unassigned ? r.holders[0] : null;
                const mixed = r.holders.length + (r.unassigned ? 1 : 0) > 1;
                return (
                  <tr key={r.key} className="align-middle transition-colors hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5"><span className="flex items-start gap-2 text-sm font-bold text-navy"><MapPin className="mt-0.5 size-4 shrink-0 text-royal" aria-hidden />{r.name}</span></td>
                    <td className="px-4 py-3.5 text-center"><span className="inline-block min-w-9 rounded-lg bg-[#F4F7FC] px-2 py-1 text-sm font-bold tabular-nums text-navy">{r.shops}</span></td>
                    <td className="px-4 py-3.5"><span title={r.channel === "IN_HOUSE" ? undefined : (r.vendorName ?? undefined)} className={cn("inline-flex max-w-[300px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold", r.channel === "IN_HOUSE" ? "bg-[#e7f9ef] text-finance" : "bg-[#f1e6ff] text-vendor")}>{r.channel === "IN_HOUSE" ? <Home className="size-4 shrink-0" aria-hidden /> : <Building2 className="size-4 shrink-0" aria-hidden />}<span className="truncate whitespace-nowrap">{r.channel === "IN_HOUSE" ? "In-house team" : (r.vendorName ?? "Vendor")}</span></span></td>
                    <td className="px-4 py-3.5">
                      {r.channel === "IN_HOUSE" && (r.approved?.length ?? 0) > 1 ? (
                        // Head-approved split: each approved person takes only their own shops (the server checks it too).
                        <div className="flex max-w-[320px] flex-col items-start gap-1.5">
                          <span className="flex w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-[13px] font-medium text-navy shadow-soft"><Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />{r.approved!.map((a) => `${a.name ?? "-"} (${a.shops})`).join(" · ")}</span>
                          {canEdit && (
                            <Button size="sm" variant="outline" loading={assign.isPending} onClick={() => assign.mutate({ legs: r.approved!.filter((a) => a.userId).map((a) => ({ key: r.key, userId: a.userId! })) }, { onSuccess: (x) => toast(`${x.given} shop(s) given to the approved people`), onError: (e) => toast(errorMessage(e), "error") })}>
                              <Smartphone className="size-3.5" aria-hidden /> Give to the approved people
                            </Button>
                          )}
                        </div>
                      ) : r.logins.length === 0 ? (
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="text-xs font-medium text-approval">No login yet.{r.channel === "VENDOR" && r.vendorId ? "" : r.channel === "VENDOR" ? " Add one in the vendor record." : " Create a Recce Executive user."}</span>
                          {canEdit && r.channel === "VENDOR" && r.vendorId && (
                            <Button size="sm" variant="outline" onClick={() => setAddFor({ _id: r.vendorId!, name: r.vendorName ?? "Vendor" })}><UserPlus className="size-3.5" aria-hidden /> Add login</Button>
                          )}
                        </div>
                      ) : (
                        <div className="relative max-w-[320px]">
                          {r.channel === "IN_HOUSE" ? <Users className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /> : <Building2 className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />}
                          <Select aria-label={`Mobile login for ${r.name}`} disabled={!canEdit} className="rounded-xl pl-9 text-[13px] font-medium text-navy" value={pick[r.key] ?? holder?.userId ?? ""} onChange={(e) => setPick((p) => ({ ...p, [r.key]: e.target.value }))}>
                            <option value="">Select a login…</option>
                            {r.logins.map((u) => <option key={u.id} value={u.id}>{label(u)}</option>)}
                          </Select>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {r.holders.length === 0 && r.unassigned > 0 ? <div className="mb-1"><Badge dot tone="neutral" className="font-semibold">Not given yet</Badge></div> : r.holders.map((h) => (
                        <div key={h.userId} className="mb-1.5 last:mb-0"><Badge dot tone="warning" className="font-semibold">In progress</Badge><p className="mt-0.5 text-muted-foreground">{r.logins.find((u) => u.id === h.userId)?.name ?? "Login"} · {h.shops} shop{h.shops === 1 ? "" : "s"}{h.assignedAt ? ` · ${formatDateTime(h.assignedAt)}` : ""}{h.assignedBy ? ` · by ${h.assignedBy}` : ""}</p></div>
                      ))}
                      {mixed && r.unassigned > 0 && r.holders.length > 0 && <p className="text-approval">{r.unassigned} not given yet</p>}
                      {/* Split area: people not approved yet keep their shops off the phone until their own approval. */}
                      {r.notReady?.map((n, idx) => (
                        <div key={idx} className="mt-1"><Badge dot tone={n.status === "REJECTED" ? "danger" : "neutral"} className="font-semibold">{n.status === "REJECTED" ? "Rejected · reassign" : n.status === "PENDING_CMD" ? "Waiting for CMD" : "Waiting for Head"}</Badge><p className="mt-0.5 text-muted-foreground">{n.name ?? "-"} · {n.shops} shop{n.shops === 1 ? "" : "s"} (not on the phone yet)</p></div>
                      ))}
                    </td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted-foreground">No area matches this search or filter.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 p-4">
          <p className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl bg-[#f3f7ff] px-3 py-2.5 text-[13px] text-navy"><Info className="size-4 shrink-0 text-royal" aria-hidden />{changed.length ? `${changed.length} area${changed.length === 1 ? "" : "s"} to give.` : chosen.length === rows.length ? "Every area is given to a login." : "Select a login for each area."}</p>
          <Button className="h-11 bg-royal px-5 hover:bg-royal/90" disabled={!changed.length} loading={assign.isPending}
            onClick={() => assign.mutate({ legs: changed }, { onSuccess: (r) => { toast(`${r.given} shop(s) given. They are In progress in the mobile app now`); setPick({}); }, onError: (e) => toast(errorMessage(e), "error") })}>
            <Smartphone className="size-4" aria-hidden /> Assign shops to logins
          </Button>
        </div>
      )}
      {addFor && <AddVendorLoginModal key={addFor._id} vendor={addFor} open onOpenChange={(o) => { if (!o) setAddFor(null); }} onCreated={() => q.refetch()} />}
    </section>
  );
}
