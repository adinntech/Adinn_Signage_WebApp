"use client";

import * as React from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface Opt {
  value: string;
  label: string;
  disabled: boolean;
  group?: string | undefined;
}

const textOf = (n: React.ReactNode): string => {
  if (n === null || n === undefined || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  if (React.isValidElement(n)) return textOf((n.props as { children?: React.ReactNode }).children);
  return "";
};

/** The <option> / <optgroup> children as a flat list (fragments and mapped arrays included). */
function collect(children: React.ReactNode, group: string | undefined, out: Opt[]) {
  React.Children.forEach(children, (c) => {
    if (!React.isValidElement(c)) return;
    const p = c.props as { children?: React.ReactNode; value?: string | number; label?: string; disabled?: boolean };
    if (c.type === React.Fragment) collect(p.children, group, out);
    else if (c.type === "optgroup") collect(p.children, p.label, out);
    else if (c.type === "option") {
      const label = (p.label ?? textOf(p.children)).replace(/\s+/g, " ").trim();
      out.push({ value: p.value !== undefined ? String(p.value) : label, label, disabled: !!p.disabled, group });
    }
  });
}

const optionId = (list: string, i: number) => `${list}-o${i}`;
const nativeValueSetter = () => Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;

/** More options than this get a search box at the top of the list. */
const SEARCH_FROM = 10;

/**
 * The one drop-down of the app. It is written exactly like a native <select> (value / defaultValue, onChange(e) with
 * e.target.value, <option> and <optgroup> children, register(), name, disabled, aria-*), so no screen had to change, but
 * it opens the app's own list: rounded panel, check mark on the chosen row, keyboard (arrows, Home / End, Enter, type a
 * letter), a search box for long lists, and it stays above dialogs. A hidden real <select> still holds the value, so
 * plain <form> reads (FormData), react-hook-form's register() and form reset keep working.
 */
export function Select({
  className,
  wrapperClassName,
  children,
  ref,
  value,
  defaultValue,
  onChange,
  onBlur,
  disabled,
  id,
  name,
  required,
  form,
  ...rest
}: Omit<React.ComponentProps<"select">, "multiple" | "size"> & {
  /** Width of the whole control in a row (the box itself is always as wide as this). `className` styles the box. */
  wrapperClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const inner = React.useRef<HTMLSelectElement | null>(null);
  const content = React.useRef<HTMLDivElement | null>(null);
  const listId = React.useId();

  const options: Opt[] = [];
  collect(children, undefined, options);

  // Uncontrolled / register(): the hidden select is the source of truth, and anything that sets it (a pick, a form reset,
  // react-hook-form's setValue / reset writing ref.value) must repaint the box.
  const subscribe = React.useCallback((notify: () => void) => {
    const sel = inner.current;
    if (!sel) return () => {};
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!;
    Object.defineProperty(sel, "value", {
      configurable: true,
      get(this: HTMLSelectElement) { return desc.get!.call(this) as string; },
      set(this: HTMLSelectElement, v: string) { desc.set!.call(this, v); notify(); },
    });
    const onReset = () => setTimeout(notify, 0);
    sel.addEventListener("change", notify);
    sel.form?.addEventListener("reset", onReset);
    return () => {
      delete (sel as { value?: unknown }).value;
      sel.removeEventListener("change", notify);
      sel.form?.removeEventListener("reset", onReset);
    };
  }, []);
  const domValue = React.useSyncExternalStore(subscribe, () => inner.current?.value ?? null, () => null);

  const current = value !== undefined ? String(value) : (domValue ?? (defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? "")));
  const chosen = options.find((o) => o.value === current);

  const setRefs = (node: HTMLSelectElement | null) => {
    inner.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };
  const fireBlur = () => inner.current?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));

  const choose = (o: Opt) => {
    if (o.disabled) return;
    const sel = inner.current;
    if (sel && sel.value !== o.value) {
      nativeValueSetter().call(sel, o.value);
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
  };

  // A letter typed on the closed box jumps to the next option that starts with it, like the native drop-down.
  const typed = React.useRef({ text: "", at: 0 });
  const jump = (key: string, from: number, enabled: Opt[]) => {
    const now = Date.now();
    typed.current = { text: now - typed.current.at > 700 ? key : typed.current.text + key, at: now };
    const t = typed.current.text.toLowerCase();
    const after = [...enabled.slice(from + 1), ...enabled.slice(0, from + 1)];
    return after.find((o) => o.label.toLowerCase().startsWith(t));
  };

  // Everything else (aria-label, title, onFocus, data-*) belongs to the visible box.
  const { "aria-invalid": ariaInvalid, onKeyDown, ...triggerRest } = rest as unknown as React.ComponentProps<"button">;

  return (
    <div className={cn("relative w-full", wrapperClassName)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            {...triggerRest}
            id={id}
            type="button"
            role="combobox"
            aria-haspopup="listbox"
            aria-controls={listId}
            aria-expanded={open}
            aria-invalid={ariaInvalid}
            disabled={disabled}
            aria-required={required || undefined}
            className={cn(
              "group flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface pl-3 pr-2.5 text-left text-sm text-foreground shadow-soft transition-colors hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring aria-expanded:border-brand aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:opacity-60",
              className,
            )}
            onKeyDown={(e) => {
              onKeyDown?.(e);
              if (e.defaultPrevented || open) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); return; }
              if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
                const enabled = options.filter((o) => !o.disabled);
                const hit = jump(e.key, enabled.findIndex((o) => o.value === current), enabled);
                if (hit) choose(hit);
              }
            }}
            onBlur={(e) => { if (!content.current?.contains(e.relatedTarget as Node | null)) fireBlur(); }}
          >
            <span className={cn("min-w-0 flex-1 truncate", chosen?.disabled && chosen.value === "" && "text-muted-foreground/80")}>{chosen?.label ?? ""}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-aria-expanded:rotate-180" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent
          ref={content}
          sideOffset={4}
          className="min-w-(--radix-popover-trigger-width) max-w-[min(28rem,calc(100vw-1.5rem))] overflow-hidden p-0"
          onOpenAutoFocus={(e) => {
            // Keyboard focus goes into the list (or its search box), not to the container.
            e.preventDefault();
            content.current?.querySelector<HTMLElement>("[data-select-focus]")?.focus({ preventScroll: true });
          }}
          onInteractOutside={fireBlur}
        >
          <SelectList id={listId} options={options} current={current} onChoose={choose} />
        </PopoverContent>
      </Popover>
      {/* The real control: holds the value for forms, FormData and react-hook-form. Not shown, not in the tab order. */}
      <select
        ref={setRefs}
        {...(value !== undefined ? { value, onChange: onChange ?? (() => {}) } : { defaultValue, ...(onChange ? { onChange } : {}) })}
        {...(onBlur ? { onBlur } : {})}
        name={name}
        form={form}
        required={required}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
      >
        {children}
      </select>
    </div>
  );
}

/** The open list: optional search, grouped rows, one active row for the keyboard. Mounted only while open, so it starts fresh each time. */
function SelectList({ id, options, current, onChoose }: { id: string; options: Opt[]; current: string; onChoose: (o: Opt) => void }) {
  const [query, setQuery] = React.useState("");
  const searchable = options.length > SEARCH_FROM;
  const rows = query ? options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase())) : options;
  const [active, setActive] = React.useState(() => Math.max(0, options.findIndex((o) => o.value === current && !o.disabled)));
  const scroller = React.useRef<HTMLDivElement>(null);
  const typed = React.useRef({ text: "", at: 0 });
  const at = Math.min(active, rows.length - 1);

  // Bring the active row into view: centred when the list opens, the nearest edge while arrowing.
  const first = React.useRef(true);
  React.useLayoutEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[id="${optionId(id, at)}"]`);
    if (!box || !el) return;
    if (first.current) box.scrollTop = el.offsetTop - (box.clientHeight - el.offsetHeight) / 2;
    else if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight;
    first.current = false;
  }, [at, id]);

  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < rows.length; i += dir) if (!rows[i]!.disabled) return i;
    return from;
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(step(at, 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(step(at, -1)); }
    else if (e.key === "Home" && !searchable) { e.preventDefault(); setActive(step(-1, 1)); }
    else if (e.key === "End" && !searchable) { e.preventDefault(); setActive(step(rows.length, -1)); }
    else if (e.key === "Enter" || (e.key === " " && !searchable)) { e.preventDefault(); const o = rows[at]; if (o) onChoose(o); }
    else if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: now - typed.current.at > 700 ? e.key : typed.current.text + e.key, at: now };
      const t = typed.current.text.toLowerCase();
      const hit = [...rows.keys()].map((i) => (i + at + 1) % rows.length).find((i) => !rows[i]!.disabled && rows[i]!.label.toLowerCase().startsWith(t));
      if (hit !== undefined) setActive(hit);
    }
  };

  return (
    <div onKeyDown={onKey}>
      {searchable && (
        <div className="relative border-b border-border p-1.5">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            data-select-focus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder="Search…"
            aria-label="Search the list"
            aria-controls={id}
            aria-activedescendant={rows[at] ? optionId(id, at) : undefined}
            className={cn("h-9 w-full rounded-md bg-muted/60 pl-8 text-sm placeholder:text-muted-foreground/70 focus-visible:outline-2 focus-visible:outline-ring", query ? "pr-9" : "pr-2")}
          />
          {query && (
            // Mouse only (tabIndex -1): Enter on a focused button would reach the list's own Enter handler and pick an option.
            <button type="button" tabIndex={-1} aria-label="Clear search" title="Clear"
              onClick={(e) => { setQuery(""); setActive(0); e.currentTarget.parentElement?.querySelector("input")?.focus(); }}
              className="absolute right-3 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      )}
      <div
        ref={scroller}
        id={id}
        role="listbox"
        tabIndex={searchable ? -1 : 0}
        {...(searchable ? {} : { "data-select-focus": "", "aria-activedescendant": rows[at] ? optionId(id, at) : undefined })}
        className="relative max-h-64 overflow-y-auto overscroll-contain p-1 focus-visible:outline-none!"
      >
        {rows.length === 0 && <p className="px-3 py-3 text-center text-sm text-muted-foreground">Nothing matches</p>}
        {rows.map((o, i) => {
          const head = o.group && o.group !== rows[i - 1]?.group ? o.group : undefined;
          const sel = o.value === current;
          return (
            <React.Fragment key={`${o.value}-${i}`}>
              {head && <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{head}</p>}
              <div
                id={optionId(id, i)}
                role="option"
                data-value={o.value}
                aria-selected={sel}
                aria-disabled={o.disabled || undefined}
                onMouseMove={() => { if (!o.disabled && at !== i) setActive(i); }}
                onClick={() => onChoose(o)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm",
                  i === at && !o.disabled && "bg-muted",
                  sel && "bg-brand-soft font-semibold text-brand",
                  i === at && sel && "bg-secondary-hover",
                  o.disabled && "cursor-not-allowed opacity-45",
                  o.group && "pl-4",
                )}
              >
                <span className="min-w-0 flex-1 truncate" title={o.label}>{o.label || " "}</span>
                {sel && <Check className="size-4 shrink-0" aria-hidden />}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
