"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useMediaOptions, type SuggestedMedia } from "@/lib/api/ratecards";
import { cn } from "@/lib/utils";

/** 2026-12-31: Suggested Media Types of a shop as compact badges (Client Servicing table, Operations, Allocation). */
export function SuggestedMediaBadges({ items, className }: { items?: SuggestedMedia[] | null; className?: string }) {
  const list = (items ?? []).filter((m) => m.label);
  if (!list.length) return <span className="text-xs text-muted-foreground">-</span>;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {list.map((m) => (
        <Badge key={`${m.mediaCode}-${m.side}-${m.label}`} tone="info" className="px-2 text-[11px]">
          {m.label}
        </Badge>
      ))}
    </span>
  );
}

/**
 * Searchable multi-select of the master rate card's media + side rows ("GSB - Single Side"). The value is the rate item
 * ids; picked ones show as removable chips and are left out of the list, so a media type cannot be picked twice.
 */
export function SuggestedMediaPicker({ id, value, onChange, saved }: { id: string; value: string[]; onChange: (v: string[]) => void; saved?: SuggestedMedia[] | null }) {
  const q = useMediaOptions();
  const [text, setText] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const options = React.useMemo(() => q.data ?? [], [q.data]);
  const labelOf = (v: string) => options.find((o) => o.id === v)?.label ?? saved?.find((s) => s.rateItem === v)?.label ?? "Media type";
  const t = text.trim().toLowerCase();
  const shown = options.filter((o) => !value.includes(o.id) && (!t || `${o.label} ${o.name} ${o.mediaCode}`.toLowerCase().includes(t)));
  const pick = (v: string) => {
    if (!value.includes(v)) onChange([...value, v]);
    setText("");
    setActive(0);
  };
  const listId = `${id}-options`;
  return (
    <div className="relative">
      <div className="flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5 shadow-soft focus-within:outline-2 focus-within:outline-ring">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
            {labelOf(v)}
            <button type="button" aria-label={`Remove ${labelOf(v)}`} onClick={() => onChange(value.filter((x) => x !== v))} className="rounded hover:text-danger">
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
          value={text}
          placeholder={value.length ? "" : "Search media type (e.g. GSB, NLB)"}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => (shown.length ? (a + 1) % shown.length : 0));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a <= 0 ? Math.max(0, shown.length - 1) : a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && shown[active]) pick(shown[active].id);
            } else if (e.key === "Escape") setOpen(false);
            else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }}
          className="bare-field min-w-32 flex-1 bg-transparent px-1 text-sm placeholder:text-muted-foreground/70"
        />
        {q.isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
      </div>
      {open && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-card">
          {q.isError ? (
            <li className="px-3 py-2 text-sm text-danger">Could not load the media types.</li>
          ) : !shown.length ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">{q.isPending ? "Loading…" : options.length ? "No more media types match." : "No media rows in the master rate card yet."}</li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o.id);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-baseline gap-2 px-3 py-1.5 text-sm", i === active ? "bg-secondary" : "hover:bg-secondary/60")}
              >
                <span className="font-medium text-navy">{o.label}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{o.name}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
