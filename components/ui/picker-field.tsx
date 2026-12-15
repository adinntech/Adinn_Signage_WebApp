"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { maskDigits, pastedToText } from "@/lib/picker-format";
import { cn } from "@/lib/utils";

export interface PickerFieldProps extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "defaultValue" | "children" | "min" | "max" | "placeholder"> {
  /** The saved value ("YYYY-MM-DD", "HH:mm" or "YYYY-MM-DDTHH:mm"); "" = empty. */
  value: string;
  onChange: (value: string) => void;
  /** Typed layout, # = one digit (see DATE_MASK, TIME_MASK, DATE_TIME_MASK). */
  mask: string;
  placeholder: string;
  icon: React.ReactNode;
  toText: (value: string) => string;
  fromText: (text: string) => string | undefined;
  /** A pasted ISO value keeps its time part. */
  withTime?: boolean;
  /** A cross in the box that empties the value. */
  clearable?: boolean;
  invalid?: boolean;
  /** Width class for the floating panel; it is as wide as its content by default. */
  panelClassName?: string;
  /** The panel body. `close` hides the panel and puts the cursor back in the box. */
  children: (api: { close: () => void }) => React.ReactNode;
}

/**
 * The shared box behind DateInput, TimeInput and DateTimeInput: a text box that takes typed digits in a fixed layout
 * (the dashes and colon appear by themselves, a pasted ISO date is turned around) plus a floating panel to pick with.
 * The panel opens on a click in the box or its icon, or with the Down arrow; Esc, a click elsewhere or Tab closes it.
 * The text commits only when it is a complete, real date / time; a half-typed one is dropped when the box loses focus.
 * With `name` the value also travels in a hidden field, so a plain <form> can read it.
 */
export function PickerField({
  value,
  onChange,
  mask,
  placeholder,
  icon,
  toText,
  fromText,
  withTime,
  clearable,
  invalid,
  panelClassName,
  children,
  className,
  name,
  disabled,
  readOnly,
  "aria-invalid": ariaInvalid,
  onKeyDown,
  onBlur,
  ...rest
}: PickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<string | null>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const outsideRef = React.useRef(false);
  const panelId = React.useId();
  const inert = !!disabled || !!readOnly;

  // The typed text shows while it is still what the value came from (or is not complete yet); a value chosen in the panel replaces it.
  const typed = draft !== null && (fromText(draft) === undefined || fromText(draft) === value);
  const text = typed ? (draft as string) : toText(value);
  const badDraft = typed && text.length === mask.length && fromText(text) === undefined;
  const isInvalid = !!invalid || badDraft || ariaInvalid === true || ariaInvalid === "true";

  const type = (raw: string) => {
    const masked = maskDigits(pastedToText(raw, !!withTime), mask);
    setDraft(masked);
    if (!masked) return onChange("");
    const v = fromText(masked);
    if (v !== undefined) onChange(v);
  };

  const show = () => {
    if (inert) return;
    outsideRef.current = false;
    setOpen(true);
  };
  const close = () => setOpen(false);
  const focusPanel = () =>
    requestAnimationFrame(() =>
      panelRef.current?.querySelector<HTMLElement>('[data-autofocus], td[data-selected] button, td[data-today] button, button[tabindex="0"]')?.focus({ preventScroll: true }),
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={wrapRef}
          data-invalid={isInvalid}
          data-disabled={inert}
          className={cn(
            "flex h-10 w-full items-center gap-1 rounded-lg border border-border bg-surface pl-3 pr-1.5 text-sm text-foreground shadow-soft transition-colors hover:border-brand/40 focus-within:border-brand focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-ring data-[invalid=true]:border-danger data-[disabled=true]:opacity-60",
            className,
          )}
        >
          <input
            {...rest}
            ref={inputRef}
            type="text"
            role="combobox"
            inputMode="numeric"
            autoComplete="off"
            placeholder={placeholder}
            maxLength={mask.length}
            value={text}
            disabled={disabled}
            readOnly={readOnly}
            aria-invalid={isInvalid || undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            className="min-w-0 flex-1 bg-transparent tabular-nums placeholder:text-muted-foreground/70 focus-visible:outline-none! disabled:cursor-not-allowed"
            onChange={(e) => type(e.target.value)}
            onClick={show}
            onBlur={(e) => {
              setDraft(null);
              onBlur?.(e);
            }}
            onKeyDown={(e) => {
              onKeyDown?.(e);
              if (e.defaultPrevented || inert) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                show();
                focusPanel();
              } else if (e.key === "Enter" && open) {
                e.preventDefault();
                close();
              }
            }}
          />
          {clearable && value && !inert && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear"
              title="Clear"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setDraft(null);
                onChange("");
              }}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={inert}
            aria-label="Open picker"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (open) return close();
              inputRef.current?.focus();
              show();
            }}
            className="grid size-7 shrink-0 place-items-center rounded-md text-brand transition-colors hover:bg-brand-soft disabled:pointer-events-none [&>svg]:size-4"
          >
            {icon}
          </button>
          {name && <input type="hidden" name={name} value={value} />}
        </div>
      </PopoverAnchor>
      <PopoverContent
        ref={panelRef}
        id={panelId}
        className={cn("w-auto p-0", panelClassName)}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          // A click in the box itself is the box's own business (it keeps the panel open).
          if (wrapRef.current?.contains(e.target as Node)) e.preventDefault();
          else outsideRef.current = true;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (!outsideRef.current) inputRef.current?.focus({ preventScroll: true });
        }}
      >
        <PanelBody render={children} close={close} />
      </PopoverContent>
    </Popover>
  );
}

/** Runs the panel's render function only while the panel is on screen (a closed box must not do the panel's work, e.g. read the clock). */
function PanelBody({ render, close }: { render: PickerFieldProps["children"]; close: () => void }) {
  return <>{render({ close })}</>;
}

/**
 * Bottom row of a picker panel: quick action on the left (Today / Now), Clear, and Done. Buttons that do not apply are
 * left out, so every panel keeps the same look.
 */
export function PickerFooter({ quickLabel, onQuick, quickDisabled, onClear, onDone, className }: { quickLabel?: string; onQuick?: () => void; quickDisabled?: boolean; onClear?: () => void; onDone: () => void; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-2 border-t border-border bg-muted/40 px-3 py-2", className)}>
      <div className="flex items-center gap-1">
        {onQuick && (
          <Button type="button" variant="ghost" size="sm" className="px-2 text-brand hover:bg-brand-soft" disabled={quickDisabled} onClick={onQuick}>
            {quickLabel}
          </Button>
        )}
        {onClear && (
          <Button type="button" variant="ghost" size="sm" className="px-2 text-muted-foreground" onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
      <Button type="button" variant="brand" size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}
