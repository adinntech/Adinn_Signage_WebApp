"use client";

import * as React from "react";
import { Calendar } from "@/components/ui/calendar";
import { PickerFooter } from "@/components/ui/picker-field";
import { todayIst } from "@/lib/format";

export type DateEnd = "start" | "end";

/**
 * One calendar for a start and an end date: the first click takes the date of the box that was opened, picking the start
 * moves on to the end, and picking the end closes the panel. A day before the start begins a new range.
 */
export function DateRangePanel({ opened, start, end, onChange, close }: { opened: DateEnd; start: string; end: string; onChange: (start: string, end: string) => void; close: () => void }) {
  const [picking, setPicking] = React.useState<DateEnd>(opened === "end" && start ? "end" : "start");
  const today = todayIst();
  const pick = (iso: string) => {
    if (picking === "end" && start && iso >= start) {
      onChange(start, iso);
      close();
    } else {
      onChange(iso, end && end >= iso ? end : "");
      setPicking("end");
    }
  };
  return (
    <div>
      <p className="border-b border-border px-3 py-2 text-xs font-semibold text-primary" aria-live="polite">
        {picking === "start" ? "Select the start date" : "Select the end date"}
      </p>
      <Calendar value={picking === "start" ? start : end || start} range={{ start, end }} min={today} onSelect={pick} />
      <PickerFooter onDone={close} />
    </div>
  );
}
