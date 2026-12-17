"use client";

import * as React from "react";
import { DayPicker } from "react-day-picker";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { todayIst } from "@/lib/format";
import { parseIsoDate, toIsoDate } from "@/lib/picker-format";
import { cn } from "@/lib/utils";

const Chevron = ({ orientation }: { orientation?: "up" | "down" | "left" | "right" }) =>
  orientation === "left" ? <ChevronLeft className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />;

/**
 * The one month calendar of the app (react-day-picker with the app's look). Values are "YYYY-MM-DD" strings, like
 * every date box. Days outside `min` / `max` are greyed and can not be chosen; "today" is the India date. The month
 * on show follows the value, so a date typed into the box brings its month into view.
 */
export function Calendar({ value, onSelect, min, max, className }: { value: string; onSelect: (iso: string) => void; min?: string; max?: string; className?: string }) {
  const todayIso = todayIst();
  const today = React.useMemo(() => parseIsoDate(todayIso) as Date, [todayIso]);
  const selected = parseIsoDate(value);
  const minDate = parseIsoDate(min);
  const maxDate = parseIsoDate(max);

  const [month, setMonth] = React.useState<Date>(selected ?? (minDate && minDate > today ? minDate : today));
  const [shownFor, setShownFor] = React.useState(value);
  if (shownFor !== value) {
    setShownFor(value);
    if (selected) setMonth(selected);
  }

  const disabled = [...(minDate ? [{ before: minDate }] : []), ...(maxDate ? [{ after: maxDate }] : [])];
  // An already saved date outside the range keeps its month reachable, so the bounds apply only to a value inside them.
  const startMonth = minDate && (!selected || selected >= minDate) ? new Date(minDate.getFullYear(), minDate.getMonth(), 1) : undefined;
  const endMonth = maxDate && (!selected || selected <= maxDate) ? new Date(maxDate.getFullYear(), maxDate.getMonth(), 1) : undefined;

  return (
    <DayPicker
      mode="single"
      required
      selected={selected}
      onSelect={(d) => d && onSelect(toIsoDate(d))}
      month={month}
      onMonthChange={setMonth}
      today={today}
      weekStartsOn={1}
      showOutsideDays
      fixedWeeks
      disabled={disabled}
      {...(startMonth ? { startMonth } : {})}
      {...(endMonth ? { endMonth } : {})}
      components={{ Chevron }}
      classNames={{
        root: cn("select-none p-3", className),
        months: "relative",
        month: "space-y-2",
        nav: "absolute inset-x-0 top-0 flex items-center justify-between",
        button_previous: "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-primary disabled:pointer-events-none disabled:opacity-30",
        button_next: "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-primary disabled:pointer-events-none disabled:opacity-30",
        month_caption: "flex h-8 items-center justify-center",
        caption_label: "text-sm font-semibold text-primary",
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday: "grid size-9 place-items-center text-xs font-semibold text-muted-foreground",
        weeks: "block",
        week: "flex",
        // Literal class names only: Tailwind finds classes by scanning the source text.
        day: "size-9 p-0 text-center text-sm [&[data-outside]>button]:text-muted-foreground/60 [&[data-selected]>button]:bg-brand [&[data-selected]>button]:font-semibold [&[data-selected]>button]:text-white [&[data-selected]>button]:shadow-soft [&[data-today]:not([data-selected])>button]:bg-secondary [&[data-today]:not([data-selected])>button]:font-semibold [&[data-today]:not([data-selected])>button]:text-brand",
        day_button:
          "size-9 rounded-lg text-sm transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:text-muted-foreground/40 disabled:hover:bg-transparent",
      }}
    />
  );
}
