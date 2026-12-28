"use client";
import { showMobile } from "@/lib/input-format";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Ban, Building2, ChevronDown, ChevronRight, FileSpreadsheet, Flag, ListChecks, MapPin, SlidersHorizontal, Store, Users, ClipboardList, CalendarRange, Megaphone, UserCheck, type LucideIcon } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { SitesTab } from "@/components/sites/sites-tab";
import { Stepper } from "@/components/workflow/stepper";
import { errorMessage } from "@/lib/api";
import { useCost, useReadiness } from "@/lib/api/costing";
import { useAdvanceStage, useSurveyAreas } from "@/lib/api/pipeline";
import { handedOverBy, useProject } from "@/lib/api/projects";
import { useProjectHandover } from "@/lib/api/recce";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { OPS_NEXT, OPS_STAGE_LABEL, PRIORITY_CLASS, PRIORITY_LABEL, reqLabel } from "@/lib/pipeline";
import { cn } from "@/lib/utils";
import { AsoSurvey } from "./aso-survey";
import { BdAttachments } from "./bd-attachments";
import { BdHandover } from "./bd-handover";
import { BoardOptions } from "./board-options";
import { MeasurementStage } from "./measurement-stage";
import { PlanReview } from "./plan/plan-review";
import { PreSetup } from "./plan/pre-setup";
import { RequirementPanel } from "./requirement-panel";
import { ShopDetailsStage } from "./shop-details-stage";

/** How "Handover details" opens. true: a panel sliding in from the right. false: a centred popup with tabs. Change this one value to switch. */
const HANDOVER_IN_DRAWER = true;

const STEPS = [
  { title: "Extract shops", icon: FileSpreadsheet, hint: "Open the Excel Client Servicing attached, check the column mapping and import the shops." },
  { title: "Validate shops", icon: ListChecks, hint: "Check each shop (address, area, size) and verify it. Only verified shops are planned." },
  { title: "Pre-setup", icon: SlidersHorizontal, hint: "Vendors (cost, district, skills) and the in-house team are compared; the suggestion can be edited." },
  { title: "Allocate shops", icon: Store, hint: "Confirm the plan and give each area to its team or vendor." },
];

const Row = ({ icon: Icon, k, v }: { icon: LucideIcon; k: string; v?: React.ReactNode }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-lg bg-muted/40 px-3 py-2.5">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-royal/10 text-royal"><Icon className="size-4" aria-hidden /></span>
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="truncate text-sm font-medium text-navy">{v || "-"}</dd>
    </div>
  </div>
);

/** A titled card section of the project page (BD Handover). */
function Section({ id, icon: Icon, title, hint, children, className }: { id?: string; icon: LucideIcon; title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-4 rounded-xl border border-border bg-surface p-4 shadow-soft", className)}>
      <div className="mb-3 flex items-center gap-2">
        <Icon className="size-4 text-royal" aria-hidden />
        <h2 className="text-sm font-semibold text-navy">{title}</h2>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * One workspace per project. Top: project and client details on the left, the client's contact (POC) on the right, and
 * "Assigned by" opening the BD handover in a side drawer. Start Planning then shows two steps: import and verify the
 * shops from the BD Excel, and the pre-setup (smart suggestion of vendors / in-house, with editing and history).
 */
export function ProjectDetails() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { can } = useAuth();
  const project = useProject(id);
  const advance = useAdvanceStage();
  const loaded = project.data?.assignedTo ? project.data : undefined;
  const aso = loaded?.requirementType === "ASO";
  const areas = useSurveyAreas(id, aso);
  // Projects assigned from Lead Management carry the BD handover (null for the others).
  const handover = useProjectHandover(id);
  const [asoPart, setAsoPart] = useState<"areas" | "shops" | "boards">("areas");
  // The planning step is remembered per project, so a refresh does not send the user back to step 1.
  const stepKey = `ops.plan.step.${id}`;
  const [step, setStepState] = useState(() => {
    try { const v = Number(window.localStorage.getItem(stepKey)); return Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0; } catch { return 0; } // storage unavailable: start at step 1
  });
  const reduce = useReducedMotion();
  const planRef = useRef<HTMLElement>(null);
  // Height of the sticky project header, so sections below (e.g. the step 4 tabs) can stick right under it.
  const headRo = useRef<ResizeObserver | null>(null);
  const stickHead = useCallback((el: HTMLDivElement | null) => {
    headRo.current?.disconnect();
    if (!el) return;
    const set = () => {
      const page = el.parentElement;
      if (!page) return;
      page.style.setProperty("--ops-head", `${el.offsetHeight + (parseFloat(getComputedStyle(el).top) || 0)}px`);
      // Where the sticky header really ends, from the top of the scroll area. Its negative top cancels its negative margin, so it sits at the very top and its whole height counts.
      page.style.setProperty("--ops-head-end", `${el.offsetHeight}px`);
    };
    set();
    headRo.current = new ResizeObserver(set);
    headRo.current.observe(el);
  }, []);
  const [leaving, setLeaving] = useState(false);
  // The project and POC cards show on the first step only; later steps fold them away (the header button brings them back).
  const [detailsOpen, setDetailsOpen] = useState(step === 0);
  // The footer bar has one slot in the middle; the Pre-setup step puts its "Use this plan" controls there (one bar, not two).
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  const setStep = (n: number) => {
    try { localStorage.setItem(stepKey, String(n)); } catch { /* ignore */ }
    setDetailsOpen(n === 0);
    if (reduce) { setStepState(n); planRef.current?.scrollIntoView({ behavior: "auto", block: "start" }); return; }
    // The old step fades and the project cards above fold away; once they are folded the step is swapped, the new one fades in
    // and the page glides to the top of the planning card. Nothing moves while the layout is still changing, so nothing jumps.
    setLeaving(true);
    window.setTimeout(() => {
      setStepState(n);
      setLeaving(false);
      window.requestAnimationFrame(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }, 340);
  };
  const ready = useReadiness(id).data;
  const cost = useCost(id);
  const [drawer, setDrawer] = useState(false);
  // Notification links such as ?tab=shops jump to that section.
  const wanted = useSearchParams().get("tab");
  useEffect(() => {
    if (!wanted || !loaded) return;
    document.getElementById(wanted)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [wanted, loaded]);

  if (project.isPending) return <p role="status" className="p-6 text-sm text-muted-foreground">Loading project…</p>;
  if (project.isError) return <ErrorState error={project.error} onRetry={() => project.refetch()} title="Could not load the project" />;
  const p = project.data;
  if (!p.assignedTo) return <ErrorState title="Not assigned to Operations yet" error={new Error("BD has not assigned this project to Operations.")} />;

  const measure = p.requirementType === "SHOP_MEASUREMENT";
  const next = OPS_NEXT[p.status];
  const lost = p.status === "LOSS";
  const cancelled = p.status === "CANCELLED" || lost;
  const canWork = can("sites:write") && !cancelled;
  const planning = p.status !== "RECCE_ASSIGNED"; // the work area opens once planning has started
  const foldable = planning && !aso && !cancelled; // only the planning steps fold the cards away
  const showDetails = !foldable || detailsOpen;
  const h = handover.data;
  // Projects from an order: the primary POC as handed over (it may have no email, so it is not among p.contacts).
  const primary = handover.data?.primaryContact ?? null;
  const pocList = primary ? [{ _id: "primary", name: primary.name, email: primary.email || undefined, phone: primary.phone || undefined }] : (p.contacts ?? []);
  const hasPoc = !!pocList.length || !!p.instructions;
  const by = handedOverBy(p);
  const assignedBy = h?.assignedBy ?? by.name;
  const assignedRole = h?.assignedBy ? "" : by.role;
  const assignedAt = h?.assignedAt ?? p.assignedAt;

  const canNext = step === 0 ? p.siteCount > 0 : step === 1 ? (ready?.verified ?? 0) > 0 : step === 2 ? (cost.data?.plan.legs.length ?? 0) > 0 : false;
  const blocked = ["Extract at least one shop to go on.", "Verify at least one shop to go on.", "Save the plan to continue.", ""];

  function advanceStage() {
    if (!next) return;
    advance.mutate(
      { id: p._id, stage: next.to },
      { onSuccess: () => toast(`${p.code}: ${OPS_STAGE_LABEL[next.to] ?? next.to}`), onError: (e) => toast(errorMessage(e), "error") },
    );
  }

  return (
    // A column that is at least as tall as the window, so the step bar (mt-auto) rests on the window bottom even when a step is short.
    <div className="mx-auto flex min-h-full min-w-0 max-w-[1400px] flex-col space-y-4">
      <div ref={stickHead} className="sticky -top-4 z-40 -mx-4 -mt-4 bg-background px-4 pb-1 pt-4 lg:-top-6 lg:-mx-6 lg:-mt-6 lg:px-6 lg:pt-6">
      <header className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-2.5 shadow-soft">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-royal text-white shadow-soft"><Building2 className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-bold leading-tight tracking-tight text-navy">{p.client?.name} · {p.code}</h1>
          <p className="truncate text-[13px] text-muted-foreground">Project ID: {p.code}{p.client?.name ? ` | Client: ${p.client.name}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold", PRIORITY_CLASS[p.priority])}><Flag className="size-3.5" aria-hidden />{PRIORITY_LABEL[p.priority]} Priority</span>
          {/* The later steps fold the project cards away: only the Recce deadline stays in view. */}
          {!showDetails && p.targetDate && <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef4ff] px-3 py-1.5 font-semibold text-royal"><CalendarRange className="size-3.5" aria-hidden />Recce deadline: {formatDate(p.targetDate)}</span>}
        </div>
        {next && canWork && (
          <Button className="bg-navy hover:bg-navy/90" loading={advance.isPending} onClick={advanceStage}>{next.label} <ArrowRight className="size-4" aria-hidden /></Button>
        )}
        {foldable && (
          <Button variant="outline" size="sm" aria-expanded={showDetails} onClick={() => setDetailsOpen((o) => !o)}>
            <ChevronDown className={cn("size-4 transition-transform duration-300", showDetails && "rotate-180")} aria-hidden /> {showDetails ? "Hide details" : "Project details"}
          </Button>
        )}
        <Button asChild variant="outline" size="sm"><Link href="/operations/projects"><ArrowLeft className="size-4" aria-hidden /> Projects</Link></Button>
      </header>
      </div>

      <motion.div initial={false} animate={{ height: showDetails ? "auto" : 0, opacity: showDetails ? 1 : 0, marginBottom: showDetails ? 0 : -16 }} transition={{ duration: reduce ? 0 : 0.32, ease: "easeInOut" }} style={{ overflow: "hidden" }} aria-hidden={!showDetails} inert={!showDetails}>
      <section aria-label="Project details" className={cn("grid gap-4", hasPoc && "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]")}>
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="h-1 bg-gradient-to-r from-navy via-royal to-recce" aria-hidden />
          <div className="p-5">
            <h2 className="mb-4 text-sm font-semibold text-navy">Project Details</h2>
            <dl className={cn("grid gap-3 sm:grid-cols-2", !hasPoc && "2xl:grid-cols-4")}>
              <Row icon={ClipboardList} k="Requirement" v={reqLabel(p.requirementType)} />
              <Row icon={Megaphone} k="Order / campaign" v={p.campaign} />
              <Row icon={CalendarRange} k="Start → End" v={`${formatDate(p.startDate)} → ${formatDate(p.targetDate)}`} />
              <Row icon={UserCheck} k="Assigned to" v={p.assignedTo.name} />
            </dl>
            <button type="button" onClick={() => setDrawer(true)} className="group mt-4 flex w-full items-center justify-between rounded-lg border border-royal/20 bg-royal/5 px-4 py-3 text-left text-sm transition-colors hover:border-royal/40 hover:bg-royal/10" aria-haspopup="dialog">
              <span><span className="text-xs text-muted-foreground">Assigned by</span><span className="block font-medium text-navy">{assignedBy}{assignedRole ? ` (${assignedRole})` : ""}{assignedAt ? ` · ${formatDateTime(assignedAt)}` : ""}</span></span>
              <span className="flex items-center gap-1 text-xs font-medium text-royal">Handover details <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
            </button>
          </div>
        </div>
        {hasPoc && (
          <div className="rounded-xl border border-border bg-surface p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy"><Users className="size-4" aria-hidden /> POC Details</h2>
            {!!pocList.length && (
              <ul className="space-y-2">
                {pocList.map((c) => (
                  <li key={c._id ?? c.phone} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-navy text-xs font-semibold text-white">{(c.name || "?").slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1 leading-snug">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium text-navy">{c.name}</span>
                        {primary && <span className="shrink-0 rounded-full bg-[#eef4ff] px-2 py-0.5 text-[11px] font-semibold text-royal">{primary.source === "POC" ? "Primary POC" : "Primary contact"}</span>}
                      </span>
                      {c.email && <span className="block truncate text-xs text-muted-foreground" title={c.email}>{c.email}</span>}
                      {c.phone && <span className="block truncate text-xs text-muted-foreground">{showMobile(c.phone)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {p.instructions && <p className={cn("text-sm text-muted-foreground", !!pocList.length && "mt-3 border-t border-border pt-3")}><span className="font-medium text-navy">Additional: </span>{p.instructions}</p>}
          </div>
        )}
      </section>
      </motion.div>

      {cancelled && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
          <Ban className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p><strong>{lost ? "Marked as LOSS." : "Cancelled by BD."}</strong> {p.statusReason ?? "No reason recorded."} This project is read-only.</p>
        </div>
      )}

      {!planning && !cancelled && (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Press <strong className="text-navy">Start Planning</strong> to import the shops and set up vendors and the in-house team.</p>
      )}

      {(planning || cancelled) && (aso ? (
        <RequirementPanel n={1} tone="blue" title="ASO Area Survey" tag="Area Based Survey" description="Visit each area, note the shops found and the conversation, then enter shop details and board options. Shop count is unknown at the start.">
          <Tabs
            label="ASO sections"
            value={asoPart}
            onChange={(k) => setAsoPart(k as "areas" | "shops" | "boards")}
            tabs={[
              { key: "areas", label: "Survey areas & proof", icon: MapPin, count: areas.data?.length },
              { key: "shops", label: "Shop details (Excel / manual)", icon: Store, count: p.siteCount },
              { key: "boards", label: "Board options & client decision", icon: ClipboardList },
            ]}
          />
          {asoPart === "areas" ? <AsoSurvey projectId={p._id} canEdit={canWork} /> : asoPart === "shops" ? <SitesTab project={p} readOnly={cancelled} /> : <BoardOptions projectId={p._id} canEdit={canWork} />}
        </RequirementPanel>
      ) : (
        <>
        {/* 2026-12-22: extra shops from Client Servicing not extracted yet (from the extracted Sites); Extract Shops opens step 1. */}
        {(handover.data?.slotCounts ?? []).filter((c) => c.slot > 1 && c.shops > 0 && c.extracted === 0).map((c) => (
          <div key={c.slot} role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[#FDBA74] bg-[#FFF8F0] px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F97316] text-white"><AlertTriangle className="size-4" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[#9A3412]">New Slot {c.slot} Received — {c.shops} Shop{c.shops === 1 ? "" : "s"}</p>
              <p className="text-sm text-[#9A3412]/80">Client Servicing has uploaded additional shops for this project.</p>
            </div>
            <Button size="sm" className="bg-[#F97316] text-white hover:bg-[#EA580C]" onClick={() => setStep(0)}>Extract Shops <ArrowRight className="size-4" aria-hidden /></Button>
          </div>
        ))}
        <section ref={planRef} aria-label="Planning" className="scroll-mt-24 rounded-lg border border-border bg-surface">
          <div className="overflow-x-auto border-b border-border bg-muted/30 px-5 py-3"><Stepper fill steps={STEPS.map((x) => x.title)} current={step} onStep={(i) => setStep(i)} /></div>
          <motion.div initial={false} animate={{ opacity: leaving ? 0 : 1, y: leaving ? 8 : 0 }} transition={{ duration: 0.24, ease: "easeOut" }}>
          <div className="p-4">
            {(() => { const S = STEPS[step]!; return (
              <div className="mb-4 flex items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#eef4ff] text-royal"><S.icon className="size-5" aria-hidden /></span>
                <div className="min-w-0"><h2 className="text-xl font-bold leading-tight text-navy">{step + 1}. {S.title}</h2><p className="text-[13px] text-muted-foreground">{S.hint}</p></div>
              </div>
            ); })()}
               {/* <h2 className="text-base font-semibold text-navy">{step + 1}. {STEPS[step]!.title}</h2>
            <div className="mb-3" /> */}
            {step === 0 && (
              <div className="space-y-3">
                <BdAttachments project={p} canEdit={canWork} readOnly={cancelled} />
                <p className="text-sm text-muted-foreground"><strong className="text-navy">{p.siteCount}</strong> shop(s) extracted so far.</p>
              </div>
            )}
            {step === 1 && ready && (
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {([["Shops", ready.total], ["Verified", ready.verified], ["Needs verification", ready.unverified], ["No address", ready.noAddress]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-border bg-surface p-3"><p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{k}</p><p className="text-xl font-semibold tabular-nums text-navy">{v}</p></div>
                ))}
              </div>
            )}
            {step === 1 && (measure ? <MeasurementStage project={p} canEdit={canWork} readOnly={cancelled} hideAttachments /> : <ShopDetailsStage project={p} canEdit={canWork} readOnly={cancelled} hideAttachments />)}
            {step === 2 && <PreSetup projectId={p._id} canEdit={canWork} actionSlot={actionSlot} onProceed={() => setStep(3)} />}
            {step === 3 && (cost.data ? <PlanReview projectId={p._id} view={cost.data} dirty={false} closed={cancelled} /> : <p className="text-sm text-muted-foreground">Loading the plan…</p>)}
          </div>
          </motion.div>
        </section>
        {/*
          The step bar (Back / plan summary / Next) is the LAST thing on the page and sticks to the very bottom of the window.
          <main> has padding, and a sticky element stops at the padding edge, so the bar uses a negative bottom (and negative side and
          end margins) to sit flush with the window edge and span the full width. It stays in normal flow, so it never covers content.
        */}
        <div className="sticky -bottom-4 z-30 -mx-4 -mb-4 mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border bg-surface/95 px-4 py-2.5 shadow-[0_-4px_12px_rgba(16,36,73,0.06)] backdrop-blur lg:-bottom-6 lg:-mx-6 lg:-mb-6 lg:px-6" role="region" aria-label="Step navigation">
          {/* Back stays on the left of the step bar, greyed out on the first step. */}
          <Button variant="outline" aria-label="Back to the previous step" disabled={step === 0 || leaving} onClick={() => setStep(step - 1)}><ArrowLeft className="size-4" aria-hidden /> Back</Button>
          {/* Middle of the bar: the Pre-setup step draws its plan summary and its "Save & Allocate" button here. */}
          <div ref={setActionSlot} className="flex min-w-0 flex-1 justify-center" />
          {step !== 2 && <span className="text-xs text-muted-foreground">{step < 3 && !canNext ? blocked[step] : ""}</span>}
          {/* Pre-setup draws its own button (save the plan and go on, in one). */}
          {step === 2 && canWork ? null : step < 3 ? <Button className="bg-navy hover:bg-navy/90" disabled={!canNext || leaving} onClick={() => setStep(step + 1)}>Next: {STEPS[step + 1]!.title} <ArrowRight className="size-4" aria-hidden /></Button> : <span />}
        </div>
        </>
      ))}

      <Modal open={drawer} onOpenChange={setDrawer} variant={HANDOVER_IN_DRAWER ? "drawer" : "dialog"} title="Client Servicing Handover" description={h ? `From order ${h.orderNo}` : "Details shared by Client Servicing"} className={HANDOVER_IN_DRAWER ? "max-w-3xl" : "h-[88dvh] max-w-5xl rounded-xl border border-border"}>
        {h ? <BdHandover projectId={p._id} h={h} tabbed={!HANDOVER_IN_DRAWER} /> : <p className="text-sm text-muted-foreground">This project was not assigned from Lead Management, so there are no handover details beyond the ones shown on the page.</p>}
      </Modal>
    </div>
  );
}
