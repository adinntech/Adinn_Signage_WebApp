"use client";

import * as React from "react";
import { ArrowRight, Check, CheckCircle2, ChevronDown, FileText, Minus, RefreshCw, TriangleAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { ApiError, errorMessage } from "@/lib/api";
import {
  FIELD_LABELS,
  MAPPABLE,
  SCENARIOS,
  SCENARIO_LABEL,
  UNITS,
  previewImport,
  validateMapping,
  type DuplicatePolicy,
  type ImportBatch,
  type MapTarget,
  type Scenario,
  type Unit,
  type UploadResult,
} from "@/lib/api/sites";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FooterActions, type FooterSlots } from "./footer";

export interface MappingSettings {
  mapping: Record<string, MapTarget>;
  scenario: Scenario;
  unit: Unit;
  policy: DuplicatePolicy;
}

const RULES = [
  { icon: RefreshCw, tone: "bg-success-soft text-success", title: "Existing shops", text: "Update filled fields only. No duplicates." },
  { icon: Users, tone: "bg-[#eef4ff] text-royal", title: "Shared mobile / GST", text: "Import both shops. Flag in review." },
  { icon: FileText, tone: "bg-[#eef4ff] text-royal", title: "GST optional", text: "Add it later by re-uploading." },
];

const isField = (t: MapTarget | undefined) => !!t && t !== "extra" && t !== "ignore";

/** A side card with a tinted title bar. */
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <h4 className="border-b border-border bg-[#eef4ff] px-4 py-3 text-base font-semibold text-navy">{title}</h4>
      {children}
    </section>
  );
}

export function MappingStep({
  projectId,
  upload,
  settings,
  onSettings,
  onPreviewed,
  onBack,
  slots,
}: {
  projectId: string;
  upload: UploadResult;
  settings: MappingSettings;
  onSettings: (s: MappingSettings) => void;
  onPreviewed: (b: ImportBatch) => void;
  onBack: () => void;
  slots: FooterSlots;
}) {
  const { mapping, scenario, unit, policy } = settings;
  const [busy, setBusy] = React.useState(false);
  const [serverProblems, setServerProblems] = React.useState<string[]>([]);
  const headers = upload.batch.headers;

  const problems = validateMapping(mapping, scenario);
  const targetCount = new Map<string, number>();
  for (const t of Object.values(mapping)) if (isField(t)) targetCount.set(t, (targetCount.get(t) ?? 0) + 1);
  // Which table a column sits in is decided once, so a row does not jump away while its field is being changed.
  const [matched] = React.useState(() => new Set(headers.filter((h) => isField(mapping[h]) || isField(upload.suggestedMapping[h]))));
  const main = headers.filter((h) => matched.has(h));
  const other = headers.filter((h) => !matched.has(h));
  const [otherOpen, setOtherOpen] = React.useState(() => problems.length > 0 || main.length === 0);
  const count = (t: (x: MapTarget) => boolean) => other.filter((h) => t(mapping[h] ?? "extra")).length;
  const notImported = count((t) => t === "ignore");
  const nowMatched = count(isField);
  const otherNote = notImported || nowMatched
    ? [`${count((t) => t === "extra")} kept as extra`, nowMatched ? `${nowMatched} matched` : "", notImported ? `${notImported} not imported` : ""].filter(Boolean).join(", ")
    : "Kept as extra columns";

  const samples = (h: string) =>
    upload.sample
      .map((r) => r.raw[h])
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
      .slice(0, 3);

  async function validate() {
    setBusy(true);
    setServerProblems([]);
    try {
      onPreviewed(await previewImport(projectId, upload.batch._id, { mapping, scenario, defaultUnit: unit, duplicatePolicy: policy }));
    } catch (e) {
      const details = e instanceof ApiError && Array.isArray(e.details) ? (e.details as { message?: string }[]).map((d) => d.message ?? "") : [];
      setServerProblems(details.filter(Boolean).length ? details.filter(Boolean) : [errorMessage(e)]);
      setBusy(false);
    }
  }

  const set = (p: Partial<MappingSettings>) => onSettings({ ...settings, ...p });
  const shown = [...problems, ...serverProblems.filter((m) => !problems.includes(m))];

  const columns = (
    <colgroup>
      <col className="w-[27%]" />
      <col className="w-[30%]" />
      <col />
      <col className="w-14" />
    </colgroup>
  );
  const row = (h: string) => {
    const t = mapping[h] ?? "extra";
    const dupe = isField(t) && (targetCount.get(t) ?? 0) > 1;
    const values = samples(h);
    return (
      <tr key={h} className="border-t border-border">
        <td className="break-words px-4 py-2.5 font-semibold text-navy">{h}</td>
        <td className="px-3 py-2.5">
          {values.length ? (
            <span className="inline-block max-w-full truncate rounded-md bg-muted px-2 py-1 align-middle text-xs text-navy" title={values.join(" · ")}>{values[0]}</span>
          ) : (
            <span className="text-xs text-muted-foreground">empty</span>
          )}
        </td>
        <td className="px-3 py-2">
          <Select
            aria-label={`Save column ${h} as`}
            aria-invalid={dupe}
            className={cn("h-10", dupe && "border-danger")}
            value={t}
            onChange={(e) => set({ mapping: { ...mapping, [h]: e.target.value as MapTarget } })}
          >
            <optgroup label="Shop details">
              {MAPPABLE.map((f) => (
                <option key={f} value={f}>
                  {FIELD_LABELS[f]}
                </option>
              ))}
            </optgroup>
            <option value="extra">Keep as extra column</option>
            <option value="ignore">Don&apos;t import this column</option>
          </Select>
        </td>
        <td className="px-3 py-2">
          <span className={cn("grid size-7 place-items-center rounded-lg", dupe ? "bg-danger-soft text-danger" : isField(t) ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")} title={dupe ? "Used twice" : isField(t) ? "Matched" : "Not a shop field"}>
            {dupe ? <TriangleAlert className="size-4" aria-hidden /> : isField(t) ? <Check className="size-4" aria-hidden /> : <Minus className="size-4" aria-hidden />}
            <span className="sr-only">{dupe ? "Used twice" : isField(t) ? "Matched" : "Not a shop field"}</span>
          </span>
        </td>
      </tr>
    );
  };

  return (
    <div className="grid gap-5 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[minmax(0,1fr)]">
      <div className="min-w-0 space-y-3 lg:min-h-0 lg:overflow-y-auto lg:pr-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold text-navy">Match Excel columns</h3>
            <p className="text-sm text-muted-foreground">Review the matched fields before continuing.</p>
          </div>
          {shown.length === 0 && (
            <p className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm font-semibold text-success">
              <CheckCircle2 className="size-5" aria-hidden /> All required fields matched
            </p>
          )}
        </div>
        {shown.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
            {shown.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {upload.sheets && upload.sheets.length > 1 && (
          <p className="rounded-lg bg-[#eef4ff] px-3 py-2 text-xs text-navy">
            Sheets in this file: {upload.sheets.map((s) => (s.used ? `${s.name} (${s.rows} rows, used)` : `${s.name} (${s.note ?? "skipped"})`)).join(" · ")}
          </p>
        )}

        {main.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[600px] table-fixed text-left text-sm">
              {columns}
              <thead className="bg-[#eef4ff] text-sm text-navy">
                <tr>
                  <th className="px-4 py-3 font-semibold">Excel column</th>
                  <th className="px-3 py-3 font-semibold">Sample value</th>
                  <th className="px-3 py-3 font-semibold">CRM field</th>
                  <th><span className="sr-only">Matched</span></th>
                </tr>
              </thead>
              <tbody>{main.map(row)}</tbody>
            </table>
          </div>
        )}

        {other.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-border">
            <button type="button" aria-expanded={otherOpen} onClick={() => setOtherOpen((v) => !v)} className="flex w-full items-center gap-4 bg-[#eef4ff] px-4 py-3 text-left hover:bg-[#e3eeff]">
              <span className="shrink-0 text-sm font-semibold text-navy">Other columns ({other.length})</span>
              <span className="min-w-0 truncate border-l border-navy/15 pl-4 text-sm text-muted-foreground">{otherNote}</span>
              <ChevronDown className={cn("ml-auto size-5 shrink-0 text-navy transition-transform", otherOpen && "rotate-180")} aria-hidden />
            </button>
            {otherOpen && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] table-fixed text-left text-sm">
                  {columns}
                  <tbody>{other.map(row)}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <aside aria-label="Import settings and rules" className="space-y-4 lg:min-h-0 lg:overflow-y-auto">
        <Panel title="Import settings">
          <div className="space-y-4 p-4">
            <Field label="Sheet type" htmlFor="iw-sc">
              <Select id="iw-sc" value={scenario} onChange={(e) => set({ scenario: e.target.value as Scenario })}>
                {SCENARIOS.map((s) => (
                  <option key={s} value={s}>
                    {SCENARIO_LABEL[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Default size unit" htmlFor="iw-unit" hint="Used only when a size has no unit written.">
              <Select id="iw-unit" value={unit} onChange={(e) => set({ unit: e.target.value as Unit })}>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Panel>
        <Panel title="How imports work">
          <ul className="divide-y divide-border">
            {RULES.map(({ icon: Icon, tone, title, text }) => (
              <li key={title} className="flex items-center gap-3 px-4 py-3">
                <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tone)}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-navy">{title}</span>
                  <span className="block text-xs text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </aside>

      <FooterActions
        slots={slots}
        left={<Button variant="outline" onClick={onBack} disabled={busy}>Back</Button>}
        right={
          <Button className="bg-navy hover:bg-navy/90" onClick={validate} loading={busy} disabled={problems.length > 0} title={problems[0]}>
            Review {formatNumber(upload.batch.totalRows)} rows <ArrowRight className="size-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}
