"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { PickerField, PickerFooter, type PickerFieldProps } from "@/components/ui/picker-field";
import { todayIst } from "@/lib/format";
import { DATE_MASK, dateFromText, dateToText } from "@/lib/picker-format";
import { cn } from "@/lib/utils";

/** The earliest date a DateInput accepts: today (India) unless `allowPast`, never before `min`. */
export const earliestDate = (min?: string, allowPast?: boolean) => (allowPast ? min : min && min > todayIst() ? min : todayIst());

/**
 * The one date box (value is YYYY-MM-DD, "" = empty). Type it as DD-MM-YYYY (the dashes appear by themselves) or click
 * the box to pick from the calendar. By default a past date can not be chosen: the calendar greys the earlier days,
 * and a date typed, pasted or loaded that is before today (or before `min`) shows the message and counts as invalid
 * (`isPastDate` lets the form block Save). Pass `allowPast` only for a date that is really in the past (a bill date, a
 * date of birth, a list filter). `clearable` adds a cross that empties the box.
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  allowPast,
  clearable,
  className,
  wrapperClassName,
  showMessage = true,
  panel,
  "aria-invalid": ariaInvalid,
  ...props
}: Omit<PickerFieldProps, "mask" | "placeholder" | "icon" | "toText" | "fromText" | "children" | "withTime" | "invalid"> & {
  min?: string;
  max?: string;
  allowPast?: boolean;
  /** Classes for the outer block (its width in a row); `className` styles the box itself. */
  wrapperClassName?: string;
  /** false: the caller shows its own range message, so the box only turns red. */
  showMessage?: boolean;
  /** Replaces the one-day calendar (for example a start to end calendar, see DateRangePanel). */
  panel?: (close: () => void) => React.ReactNode;
}) {
  // The India date is read only when there is a value to judge or the panel is open, never while an empty box is first drawn
  // (Next.js refuses a clock read during the first render of a page).
  const from = value ? earliestDate(min, allowPast) : undefined;
  const tooEarly = !!value && !!from && value < from;
  const tooLate = !!value && !!max && value > max;
  const message = tooEarly ? (from === todayIst() ? "Past dates are not allowed" : "Date is before the start date") : tooLate ? "Date is after the last allowed date" : "";
  return (
    <div className={cn("w-full", wrapperClassName)}>
      <PickerField
        {...props}
        value={value}
        onChange={onChange}
        mask={DATE_MASK}
        placeholder="DD-MM-YYYY"
        icon={<CalendarDays aria-hidden />}
        toText={dateToText}
        fromText={dateFromText}
        clearable={clearable}
        invalid={ariaInvalid === true || ariaInvalid === "true" || !!message}
        className={cn("min-w-[9.5rem]", className)}
      >
        {({ close }) => {
          if (panel) return panel(close);
          const earliest = earliestDate(min, allowPast);
          const today = todayIst();
          const todayOk = (!earliest || today >= earliest) && (!max || today <= max);
          return (
            <div>
              <Calendar
                value={value}
                {...(earliest ? { min: earliest } : {})}
                {...(max ? { max } : {})}
                onSelect={(iso) => {
                  onChange(iso);
                  close();
                }}
              />
              <PickerFooter
                quickLabel="Today"
                quickDisabled={!todayOk}
                onQuick={() => {
                  onChange(today);
                  close();
                }}
                {...(clearable && value ? { onClear: () => { onChange(""); close(); } } : {})}
                onDone={close}
              />
            </div>
          );
        }}
      </PickerField>
      {message && showMessage && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {message}
        </p>
      )}
    </div>
  );
}

/** True when the value is before the earliest allowed date (use in a form's own check before saving). */
export const isPastDate = (value: string, min?: string, allowPast?: boolean) => {
  const from = earliestDate(min, allowPast);
  return !!value && !!from && value < from;
};
