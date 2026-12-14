"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Opens the browser's own picker; a browser without one just keeps the typed box. */
export const openPicker = (e: React.SyntheticEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* the browser has no picker */ }
};

/**
 * The one time box (value is HH:mm). Same behaviour as DateInput: a click anywhere in the box opens the time picker,
 * so nobody has to hit the tiny hour part or the clock icon.
 */
export function TimeInput({ value, onChange, className, ...props }: Omit<React.ComponentProps<"input">, "type" | "value" | "onChange"> & { value: string; onChange: (value: string) => void }) {
  return <Input {...props} type="time" value={value} className={cn("cursor-pointer px-2.5", className)} onClick={openPicker} onChange={(e) => onChange(e.target.value)} />;
}
