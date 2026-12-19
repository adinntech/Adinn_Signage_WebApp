"use client";

import * as React from "react";
import { Clock } from "lucide-react";
import { PickerField, PickerFooter, type PickerFieldProps } from "@/components/ui/picker-field";
import { joinTime, nowTimeIst, TIME_MASK, timeFromText, timeParts, timeToText, to12Hour } from "@/lib/picker-format";
import { cn } from "@/lib/utils";

const ROW = 32; // px, one hour / minute row

/** One scrolling column of numbers. The chosen row is centred when the panel opens and kept in view when the typed time moves it. */
function Column({ label, items, selected, onPick }: { label: string; items: number[]; selected?: number; onPick: (n: number) => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const first = React.useRef(true);
  React.useLayoutEffect(() => {
    const col = ref.current;
    const row = col?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!col || !row) return;
    const hidden = row.offsetTop < col.scrollTop || row.offsetTop + row.offsetHeight > col.scrollTop + col.clientHeight;
    if (first.current || hidden) col.scrollTop = row.offsetTop - (col.clientHeight - row.offsetHeight) / 2;
    first.current = false;
    // Arrow keys move the chosen row: the cursor follows it.
    if (col.contains(document.activeElement)) row.focus({ preventScroll: true });
  }, [selected]);

  const step = (e: React.KeyboardEvent, delta: number) => {
    e.preventDefault();
    const at = items.indexOf(selected ?? items[0]);
    const next = items[Math.min(items.length - 1, Math.max(0, at + delta))];
    if (next !== undefined) onPick(next);
  };

  return (
    <div className="flex w-[4.5rem] flex-col">
      <div className="pb-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        style={{ height: ROW * 6.5 }}
        className="no-scrollbar relative overflow-y-auto overscroll-contain rounded-lg bg-muted/60 p-1"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") step(e, 1);
          else if (e.key === "ArrowUp") step(e, -1);
        }}
      >
        {items.map((n) => {
          const on = n === selected;
          return (
            <button
              key={n}
              type="button"
              role="option"
              aria-selected={on}
              tabIndex={on || (selected === undefined && n === items[0]) ? 0 : -1}
              data-autofocus={on ? "" : undefined}
              onClick={() => onPick(n)}
              style={{ height: ROW }}
              className={cn(
                "grid w-full place-items-center rounded-md text-sm tabular-nums transition-colors",
                on ? "bg-brand font-semibold text-white shadow-soft" : "text-foreground hover:bg-secondary",
              )}
            >
              {String(n).padStart(2, "0")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Hour and minute columns with a live read-back ("14:30 · 2:30 PM"). Used inside TimeInput and DateTimeInput. Minutes are
 * listed every `minuteStep` (5 by default); a minute typed in the box that is off the step still shows up in the list.
 */
export function TimePanel({ value, onChange, minuteStep = 5 }: { value: string; onChange: (value: string) => void; minuteStep?: number }) {
  const parts = timeParts(value);
  const hours = React.useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const minutes = React.useMemo(() => {
    const list = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep).filter((m) => m < 60);
    if (parts && !list.includes(parts.m)) list.push(parts.m);
    return list.sort((a, b) => a - b);
  }, [minuteStep, parts]);
  const nowHour = () => Number(nowTimeIst().slice(0, 2));

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-center gap-2" aria-live="polite">
        {parts ? (
          <>
            <span className="text-xl font-semibold tabular-nums text-primary">{joinTime(parts.h, parts.m)}</span>
            <span className="text-xs font-medium text-muted-foreground">{to12Hour(value)}</span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">Pick hour and minute</span>
        )}
      </div>
      <div className="flex justify-center gap-2">
        <Column label="Hour" items={hours} {...(parts ? { selected: parts.h } : {})} onPick={(h) => onChange(joinTime(h, parts?.m ?? 0))} />
        <Column label="Min" items={minutes} {...(parts ? { selected: parts.m } : {})} onPick={(m) => onChange(joinTime(parts?.h ?? nowHour(), m))} />
      </div>
    </div>
  );
}

/**
 * The one time box (value is HH:mm, 24 hour, "" = empty). Type it (the colon appears by itself) or click the box to
 * pick the hour and minute from the panel. `minuteStep` sets the minute list (5 by default); any minute can be typed.
 */
export function TimeInput({
  value,
  onChange,
  minuteStep,
  clearable,
  className,
  ...props
}: Omit<PickerFieldProps, "mask" | "placeholder" | "icon" | "toText" | "fromText" | "children" | "withTime"> & { minuteStep?: number }) {
  return (
    <PickerField
      {...props}
      value={value}
      onChange={onChange}
      mask={TIME_MASK}
      placeholder="HH:MM"
      icon={<Clock aria-hidden />}
      toText={timeToText}
      fromText={timeFromText}
      clearable={clearable}
      className={cn("min-w-[7.5rem]", className)}
    >
      {({ close }) => (
        <div className="w-[15.5rem]">
          <div className="p-3">
            <TimePanel value={value} onChange={onChange} {...(minuteStep ? { minuteStep } : {})} />
          </div>
          <PickerFooter quickLabel="Now" onQuick={() => onChange(nowTimeIst())} {...(clearable && value ? { onClear: () => onChange("") } : {})} onDone={close} />
        </div>
      )}
    </PickerField>
  );
}
