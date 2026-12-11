"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { todayIst } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The earliest date a DateInput accepts: today (India) unless `allowPast`, never before `min`. */
export const earliestDate = (min?: string, allowPast?: boolean) => (allowPast ? min : min && min > todayIst() ? min : todayIst());

/**
 * The one date box (value is YYYY-MM-DD, "" = empty). By default a past date can not be chosen: the calendar greys
 * the earlier days, and a date typed or pasted by hand that is before today (or before `min`) shows the message and
 * counts as invalid (`isPastDate` lets the form block Save). A click anywhere in the box opens the calendar.
 * Pass `allowPast` only for a date that is really in the past (a bill date, a date of birth).
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  allowPast,
  className,
  "aria-invalid": ariaInvalid,
  ...props
}: Omit<React.ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> & {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  allowPast?: boolean;
}) {
  const from = earliestDate(min, allowPast);
  const tooEarly = !!value && !!from && value < from;
  const tooLate = !!value && !!max && value > max;
  const message = tooEarly ? (from === todayIst() ? "Past dates are not allowed" : "Date is before the start date") : tooLate ? "Date is after the last allowed date" : "";
  return (
    <div className="w-full">
      <Input
        {...props}
        type="date"
        value={value}
        min={from}
        max={max}
        aria-invalid={ariaInvalid ?? !!message}
        className={cn("min-w-[9.5rem]", className)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* the browser has no picker */ } }}
        onChange={(e) => onChange(e.target.value)}
      />
      {message && <p role="alert" className="mt-1 text-xs text-danger">{message}</p>}
    </div>
  );
}

/** True when the value is before the earliest allowed date (use in a form's own check before saving). */
export const isPastDate = (value: string, min?: string, allowPast?: boolean) => {
  const from = earliestDate(min, allowPast);
  return !!value && !!from && value < from;
};
