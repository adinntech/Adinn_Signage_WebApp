"use client";

import * as React from "react";
import { Check, ChevronDown, Loader2, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchOption {
  value: string;
  label: string;
  sublabel?: string;
}

/** Searchable combobox: type to filter (the caller fetches), arrow keys to move, Enter to pick, Esc to close. */
export function SearchSelect({
  id,
  value,
  options,
  query,
  onQueryChange,
  onSelect,
  loading,
  placeholder = "Search...",
  emptyText = "No matches",
  invalid,
  onClear,
  inputClassName,
  action,
  actionPlacement = "bottom",
  disabled,
  name,
  inputType = "text",
}: {
  id: string;
  value: SearchOption | null;
  options: SearchOption[];
  query: string;
  onQueryChange: (q: string) => void;
  onSelect: (o: SearchOption) => void;
  loading?: boolean;
  placeholder?: string;
  emptyText?: string;
  invalid?: boolean;
  /** Shows a clear (×) button while a value is selected (for optional fields). */
  onClear?: () => void;
  inputClassName?: string;
  /** Pinned last row of the list (e.g. "Add Industry"); reachable with the arrow keys like an option. */
  action?: { label: string; onSelect: () => void };
  /** "top": the action is the first row, shown whatever the search finds (e.g. "+ Add New Client"). */
  actionPlacement?: "top" | "bottom";
  disabled?: boolean;
  /**
   * `name` / `inputType: "search"`: for a field whose label the browser reads as an address or company (it then offers
   * its saved addresses over this list); a search-specific name and type keep browser autofill off.
   */
  name?: string;
  inputType?: "text" | "search";
}) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = `${id}-list`;
  // The cross: while text is typed it clears that text; while a value is chosen (and nothing is typed) it clears the choice (optional fields only).
  const clearTyped = query !== "" && !disabled && (open || !value);
  const clearChoice = !clearTyped && !!onClear && !!value;
  const total = options.length + (action ? 1 : 0);
  // With the action on top it takes row 0 and the options move down one row.
  const top = !!action && actionPlacement === "top";
  const shift = top ? 1 : 0;
  const actionRow = top ? 0 : options.length;
  const onAction = action && active === actionRow;
  const activeOption = options[active - shift];

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (o: SearchOption) => {
    onSelect(o);
    setOpen(false);
  };
  const runAction = () => {
    setOpen(false);
    action?.onSelect();
  };

  const actionItem = action && (
    <li
      id={`${id}-action`}
      role="option"
      aria-selected={false}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => setActive(actionRow)}
      onClick={runAction}
      className={cn(
        "sticky z-10 -mx-1 flex cursor-pointer items-center gap-2 border-border bg-surface px-4 py-2.5 text-sm font-semibold text-brand",
        top ? "-top-1 -mt-1 mb-1 border-b" : "-bottom-1 -mb-1 mt-1 border-t",
        onAction && "bg-brand-soft",
      )}
    >
      <Plus className="size-4" aria-hidden /> {action.label}
    </li>
  );

  return (
    <div ref={boxRef} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        type={inputType}
        name={name}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-activedescendant={open ? (activeOption ? `${id}-opt-${active - shift}` : onAction ? `${id}-action` : undefined) : undefined}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : (value?.label ?? query)}
        placeholder={value ? value.label : placeholder}
        onFocus={() => setOpen(true)}
        // Re-open on click while the field keeps focus (after a pick the list closes but the input stays focused, so onFocus won't fire).
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onQueryChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, total - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && activeOption) {
            e.preventDefault();
            pick(activeOption);
          } else if (e.key === "Enter" && open && onAction) {
            e.preventDefault();
            runAction();
          } else if (e.key === "Escape") setOpen(false);
        }}
        className={cn(
          "flex h-11 w-full rounded-lg border border-border bg-surface pl-9 pr-9 text-sm shadow-soft placeholder:text-muted-foreground/70 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-[invalid=true]:border-danger",
          (clearTyped || clearChoice) && "pr-16",
          // No native clear (×) of a search input: the field has its own.
          inputType === "search" && "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none",
          inputClassName,
        )}
      />
      {clearTyped && (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear"
          onClick={() => {
            onQueryChange("");
            setActive(0);
            inputRef.current?.focus();
          }}
          className="absolute right-8 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
      {clearChoice && (
        <button
          type="button"
          aria-label="Clear selection"
          onClick={() => {
            onClear?.();
            onQueryChange("");
          }}
          className="absolute right-8 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
      {loading ? (
        <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
      ) : (
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      )}
      {open && !disabled && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-card">
          {top && actionItem}
          {options.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">{loading ? "Searching..." : emptyText}</li>
          ) : (
            options.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={value?.value === o.value}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i + shift)}
                onClick={() => pick(o)}
                className={cn("flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm", i + shift === active && "bg-muted")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{o.label}</span>
                  {o.sublabel && <span className="block truncate text-xs text-muted-foreground">{o.sublabel}</span>}
                </span>
                {value?.value === o.value && <Check className="size-4 text-brand" aria-hidden />}
              </li>
            ))
          )}
          {!top && actionItem}
        </ul>
      )}
    </div>
  );
}
