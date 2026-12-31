"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { errorMessage } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import {
  discardImport,
  extractFromFile,
  sitesKey,
  type ImportBatch,
  type ImportSummary,
  type Scenario,
  type UploadResult,
} from "@/lib/api/sites";
import { cn } from "@/lib/utils";
import { MappingStep, type MappingSettings } from "./mapping-step";
import { FooterActions, type FooterSlots } from "./footer";
import { ResultStep } from "./result-step";
import { ReviewStep } from "./review-step";
import { UploadStep } from "./upload-step";

const STEPS = ["Upload", "Map columns", "Review", "Result"];
const ZERO: ImportSummary = { valid: 0, warning: 0, error: 0, duplicates: 0, skipped: 0 };

function Stepper({ step }: { step: number }) {
  return (
    <ol className="flex items-center justify-center gap-2 text-sm" aria-label="Import progress">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const done = n < step;
        const cur = n === step;
        return (
          <li key={s} className="flex items-center gap-2" aria-current={cur ? "step" : undefined}>
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                done ? "bg-success text-white" : cur ? "bg-navy text-white" : "bg-muted text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : n}
            </span>
            <span className={cn("hidden whitespace-nowrap md:inline", cur ? "font-semibold text-navy" : "text-muted-foreground")}>{s}</span>
            {n < STEPS.length && <span className="mx-1 h-px w-4 bg-border lg:w-10" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

export function ImportWizard({
  projectId,
  defaultScenario,
  fromFile,
  onClose,
  onViewSites,
}: {
  projectId: string;
  defaultScenario: Scenario;
  /** A sheet already attached to the project (BD's Excel): its rows are read straight from the server, with no upload. */
  fromFile?: { id: string; name: string };
  onClose: () => void;
  onViewSites: (batchId: string) => void;
}) {
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const [step, setStep] = React.useState(1);
  const [scenario, setScenario] = React.useState<Scenario>(defaultScenario);
  const [upload, setUpload] = React.useState<UploadResult | null>(null);
  const [settings, setSettings] = React.useState<MappingSettings | null>(null);
  const [batch, setBatch] = React.useState<ImportBatch | null>(null);
  const [summary, setSummary] = React.useState<ImportSummary>(ZERO);
  const [result, setResult] = React.useState<ImportBatch | null>(null);
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [discarding, setDiscarding] = React.useState(false);
  const [extractError, setExtractError] = React.useState<string | null>(null);
  const started = React.useRef(false);
  const [left, setLeft] = React.useState<HTMLDivElement | null>(null);
  const [right, setRight] = React.useState<HTMLDivElement | null>(null);
  const slots: FooterSlots = { left, right };

  React.useEffect(() => {
    if (!fromFile || started.current) return;
    started.current = true;
    extractFromFile(projectId, fromFile.id)
      .then((r) => {
        setUpload(r);
        setSettings({ mapping: r.suggestedMapping, scenario: defaultScenario, unit: "ft", policy: "update" });
        setStep(2);
      })
      .catch((e) => setExtractError(errorMessage(e)));
  }, [fromFile, projectId, defaultScenario]);

  const staged = !!upload && !result;

  function requestClose() {
    if (staged) setConfirmCancel(true);
    else onClose();
  }
  async function discardAndClose() {
    setDiscarding(true);
    try {
      if (upload) await discardImport(projectId, upload.batch._id);
    } catch {
      /* already gone or committed: nothing to discard */
    }
    onClose();
  }

  function reset() {
    setStep(1);
    setUpload(null);
    setSettings(null);
    setBatch(null);
    setResult(null);
    setSummary(ZERO);
  }
  /** Back from the column screen to choose another file: the staged one is thrown away. */
  function backToUpload() {
    if (upload) void discardImport(projectId, upload.batch._id).catch(() => {});
    reset();
  }

  const body = (() => {
    if (fromFile && !upload) {
      return extractError ? (
        <div role="alert" className="space-y-3 p-6 text-center">
          <p className="text-sm font-medium text-danger">Could not read {fromFile.name}</p>
          <p className="text-sm text-muted-foreground">{extractError}</p>
          <FooterActions slots={slots} left={<Button variant="outline" onClick={onClose}>Close</Button>} />
        </div>
      ) : (
        <p role="status" className="p-10 text-center text-sm text-muted-foreground">Reading {fromFile.name} from the project…</p>
      );
    }
    if (step === 1 || !upload) {
      return (
        <UploadStep
          slots={slots}
          onCancel={requestClose}
          projectId={projectId}
          scenario={scenario}
          onScenario={setScenario}
          onUploaded={(r) => {
            setUpload(r);
            setSettings({
              mapping: r.suggestedMapping,
              scenario,
              unit: "ft",
              policy: "update",
            });
            setStep(2);
          }}
        />
      );
    }
    if (step === 2 && settings) {
      return (
        <MappingStep
          slots={slots}
          onBack={fromFile ? requestClose : backToUpload}
          projectId={projectId}
          upload={upload}
          settings={settings}
          onSettings={setSettings}
          onPreviewed={(b) => {
            qc.removeQueries({ queryKey: ["site-import", projectId, b._id] });
            setBatch(b);
            setSummary(b.summary ?? ZERO);
            setStep(3);
          }}
        />
      );
    }
    if (step === 3 && batch && settings) {
      return (
        <ReviewStep
          slots={slots}
          projectId={projectId}
          batch={batch}
          summary={summary}
          onSummary={setSummary}
          policy={settings.policy}
          onBack={() => setStep(2)}
          onCommitted={(b) => {
            setResult(b);
            setStep(4);
            qc.invalidateQueries({ queryKey: sitesKey(projectId) });
            qc.invalidateQueries({ queryKey: ["projects"] });
          }}
        />
      );
    }
    if (step === 4 && result) {
      return <ResultStep slots={slots} batch={result} onView={() => onViewSites(result._id)} onAnother={fromFile ? onClose : reset} />;
    }
    return null;
  })();

  const fileName = result?.fileName ?? upload?.batch.fileName ?? fromFile?.name;
  const fileNote = upload ? [upload.batch.sheetName, `${formatNumber(upload.batch.totalRows)} rows`].filter(Boolean).join(" · ") : extractError ? "Could not be read" : "Reading…";

  return (
    <>
      <Modal
        open
        onOpenChange={(o) => !o && requestClose()}
        title="Import shops"
        titleClassName="text-xl text-navy"
        {...(fileName ? {} : { description: "Upload your Excel. Nothing is saved until you confirm the import." })}
        titleExtra={
          fileName ? (
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-muted/40 py-1.5 pl-2 pr-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-success text-white">
                <FileSpreadsheet className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block max-w-[50vw] truncate text-sm font-semibold text-navy sm:max-w-md" title={fileName}>{fileName}</span>
                <span className="block truncate text-xs text-muted-foreground">{fileNote}</span>
              </span>
            </div>
          ) : undefined
        }
        // The buttons of the step and the step flow stay at the bottom while the step scrolls.
        footer={
          <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div ref={setLeft} className="flex justify-start" />
            <Stepper step={step} />
            <div ref={setRight} className="flex justify-end" />
          </div>
        }
        className="h-[94vh] max-w-[96vw] 2xl:max-w-[1600px]"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            className={step === 2 ? "lg:h-full" : undefined}
            initial={reduce ? false : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -16 }}
            transition={{ duration: reduce ? 0 : 0.16 }}
          >
            {body}
          </motion.div>
        </AnimatePresence>
      </Modal>
      {confirmCancel && (
        <Modal
          open
          onOpenChange={(o) => !o && !discarding && setConfirmCancel(false)}
          title="Cancel this import?"
          description="The uploaded file is discarded and nothing is imported."
          footer={
            <>
              <Button variant="outline" onClick={() => setConfirmCancel(false)} disabled={discarding}>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={discardAndClose} loading={discarding}>
                Discard import
              </Button>
            </>
          }
        >
          <p className="text-sm">Your column mapping and any row fixes will be lost.</p>
        </Modal>
      )}
    </>
  );
}
