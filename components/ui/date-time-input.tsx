"use client";

import * as React from "react";
import { CalendarClock } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { PickerField, PickerFooter, type PickerFieldProps } from "@/components/ui/picker-field";
import { TimePanel } from "@/components/ui/time-input";
import { todayIst } from "@/lib/format";
import { DATE_TIME_MASK, dateTimeFromText, dateTimeToText, dateToText, nowTimeIst, timeToText } from "@/lib/picker-format";
import { cn } from "@/lib/utils";

/** The time a date gets when it is picked before any time was chosen. */
const DEFAULT_TIME = "09:00";

/**
 * The one date + time box (value is YYYY-MM-DDTHH:mm, India local time, "" = empty). Type it as DD-MM-YYYY HH:mm or
 * click the box: the calendar and the hour / minute columns are in one panel. Picking only a date gives it 09:00;
 * picking only a time gives it today's date. Any moment can be chosen unless `min` / `max` (same format) limit it.
 */
export function DateTimeInput({
  value,
  onChange,
  min,
  max,
  minuteStep,
  clearable,
  className,
  wrapperClassName,
  "aria-invalid": ariaInvalid,
  ...props
}: Omit<PickerFieldProps, "mask" | "placeholder" | "icon" | "toText" | "fromText" | "children" | "withTime" | "invalid"> & {
  min?: string;
  max?: string;
  minuteStep?: number;
  /** Classes for the outer block (its width in a row); `className` styles the box itself. */
  wrapperClassName?: string;
}) {
  const tooEarly = !!value && !!min && value < min;
  const tooLate = !!value && !!max && value > max;
  const message = tooEarly ? "Time is before the earliest allowed" : tooLate ? "Time is after the latest allowed" : "";
  const date = dateToText(value) ? value.slice(0, 10) : "";
  const time = timeToText(value);
  return (
    <div className={cn("w-full", wrapperClassName)}>
      <PickerField
        {...props}
        value={value}
        onChange={onChange}
        mask={DATE_TIME_MASK}
        placeholder="DD-MM-YYYY HH:MM"
        icon={<CalendarClock aria-hidden />}
        toText={dateTimeToText}
        fromText={dateTimeFromText}
        withTime
        clearable={clearable}
        invalid={ariaInvalid === true || ariaInvalid === "true" || !!message}
        className={cn("min-w-[13rem]", className)}
      >
        {({ close }) => (
          <div>
            <div className="flex flex-col items-center sm:flex-row sm:items-start">
              <Calendar
                value={date}
                {...(min ? { min: min.slice(0, 10) } : {})}
                {...(max ? { max: max.slice(0, 10) } : {})}
                onSelect={(iso) => onChange(`${iso}T${time || DEFAULT_TIME}`)}
              />
              <div className="mx-3 mb-3 border-t border-border pt-3 sm:mx-0 sm:my-3 sm:mr-3 sm:border-l sm:border-t-0 sm:py-0 sm:pl-3">
                <TimePanel
                  value={time}
                  onChange={(t) => onChange(`${date || todayIst()}T${t}`)}
                  {...(minuteStep ? { minuteStep } : {})}
                />
              </div>
            </div>
            <PickerFooter
              quickLabel="Now"
              onQuick={() => onChange(`${todayIst()}T${nowTimeIst()}`)}
              {...(clearable && value ? { onClear: () => onChange("") } : {})}
              onDone={close}
            />
          </div>
        )}
      </PickerField>
      {message && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {message}
        </p>
      )}
    </div>
  );
}
