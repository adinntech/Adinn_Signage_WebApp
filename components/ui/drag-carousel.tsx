"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const EDGE = 0.14; // share of the width, at each end, where hovering scrolls on its own
const SPEED = 9; // px per frame at the very edge
const NO_DRAG = "input, textarea, select, button, a, label, [role='button']";
const FIELDS = "input, textarea, select, a, label"; // compact strips: a chip (button) may start a drag, a form field may not
const DRAG_AFTER = 5; // px a press must move before it counts as a drag (so a plain click on a chip still works)

/**
 * A row of cards in a flex strip. Drag empty space to move it, hover near either end to glide that way,
 * or use the arrows. Form controls inside a card stay usable (a drag never starts on them).
 *
 * `compact` is for a row of small chips or steps that would otherwise wrap onto several lines: one line, the arrows sit beside the
 * strip (they appear only when something is hidden), the ends fade, a drag works from anywhere (a click still selects the chip),
 * and the keyboard arrows move it too.
 */
export function DragCarousel({ children, label, className = "", stretch = false, compact = false }: { children: ReactNode; label: string; className?: string; /** Make every card as tall as the tallest one. */ stretch?: boolean; /** A one-line strip of small chips. */ compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const press = useRef<{ x: number; left: number } | null>(null);
  const moved = useRef(false);
  const dir = useRef(0);
  const raf = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [edge, setEdge] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = { start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 };
    setEdge((p) => (p.start === next.start && p.end === next.end ? p : next));
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    // The strip or its content changes size without the window changing (sidebar toggled, days added), so watch them too.
    const el = ref.current;
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (el && ro) { ro.observe(el); Array.from(el.children).forEach((c) => ro.observe(c)); }
    return () => { window.removeEventListener("resize", measure); ro?.disconnect(); cancelAnimationFrame(raf.current); };
  }, [measure]);

  const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function tick() {
    const el = ref.current;
    if (!el || dir.current === 0) { raf.current = 0; return; }
    el.scrollLeft += dir.current;
    raf.current = requestAnimationFrame(tick);
  }
  function glide(d: number) {
    dir.current = d;
    if (d !== 0 && !raf.current) raf.current = requestAnimationFrame(tick);
    if (d === 0) { cancelAnimationFrame(raf.current); raf.current = 0; }
  }

  function onMove(e: PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    // A compact strip starts the drag only after a few pixels, so a click on a chip is still a click.
    if (!drag.current && press.current && Math.abs(e.clientX - press.current.x) > DRAG_AFTER) {
      drag.current = press.current;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (drag.current) { el.scrollLeft = drag.current.left - (e.clientX - drag.current.x); return; }
    if (compact || e.pointerType !== "mouse" || reduced()) return;
    const r = el.getBoundingClientRect();
    const p = (e.clientX - r.left) / r.width;
    if (p < EDGE) glide(-SPEED * (1 - p / EDGE));
    else if (p > 1 - EDGE) glide(SPEED * (1 - (1 - p) / EDGE));
    else glide(0);
  }
  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as HTMLElement).closest(compact ? FIELDS : NO_DRAG)) return;
    glide(0);
    const start = { x: e.clientX, left: ref.current?.scrollLeft ?? 0 };
    if (compact) { press.current = start; return; }
    drag.current = start;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onUp() {
    if (drag.current && compact) { moved.current = true; setTimeout(() => { moved.current = false; }, 0); }
    drag.current = null;
    press.current = null;
    setDragging(false);
  }

  function page(d: number) {
    const el = ref.current;
    if (el) el.scrollBy({ left: d * el.clientWidth * 0.8, behavior: reduced() ? "auto" : "smooth" });
  }

  const overflow = !(edge.start && edge.end);
  const track = (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={0}
      onScroll={measure}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => glide(0)}
      onClickCapture={(e) => { if (moved.current) { e.preventDefault(); e.stopPropagation(); } }}
      onKeyDown={(e) => { if (e.key === "ArrowRight") page(1); else if (e.key === "ArrowLeft") page(-1); }}
      {...(compact ? { style: { WebkitMaskImage: fade(edge), maskImage: fade(edge) } } : {})}
      className={compact
        ? `no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1 ${dragging ? "cursor-grabbing select-none" : "cursor-grab"}`
        : `flex ${stretch ? "items-stretch" : "items-start"} gap-4 overflow-x-auto px-1 pb-3 [scrollbar-width:thin] ${dragging ? "cursor-grabbing select-none" : "cursor-grab snap-x snap-proximity"}`}
    >
      {children}
    </div>
  );

  if (compact) {
    const arrow = "grid size-7 shrink-0 place-items-center rounded-full border border-border bg-surface text-navy shadow-soft transition hover:bg-muted disabled:cursor-default disabled:opacity-30 disabled:hover:bg-surface";
    return (
      <div className={`flex min-w-0 items-center gap-1.5 ${className}`}>
        {overflow && <button type="button" aria-label="Previous" disabled={edge.start} onClick={() => page(-1)} className={arrow}><ChevronLeft className="size-4" aria-hidden /></button>}
        {track}
        {overflow && <button type="button" aria-label="Next" disabled={edge.end} onClick={() => page(1)} className={arrow}><ChevronRight className="size-4" aria-hidden /></button>}
      </div>
    );
  }

  return (
    <div className={`relative ${className}`}>
      {overflow && (
        <>
          <button type="button" aria-label="Previous" disabled={edge.start} onClick={() => page(-1)} className="absolute -left-3 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-navy shadow-soft transition disabled:pointer-events-none disabled:opacity-0"><ChevronLeft className="size-5" aria-hidden /></button>
          <button type="button" aria-label="Next" disabled={edge.end} onClick={() => page(1)} className="absolute -right-3 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-navy shadow-soft transition disabled:pointer-events-none disabled:opacity-0"><ChevronRight className="size-5" aria-hidden /></button>
        </>
      )}
      {track}
    </div>
  );
}

/** The ends of a compact strip fade out where more is hidden, so it is clear there is more to see. */
const fade = (e: { start: boolean; end: boolean }) => `linear-gradient(to right, ${e.start ? "#000" : "transparent"}, #000 18px, #000 calc(100% - 18px), ${e.end ? "#000" : "transparent"})`;
