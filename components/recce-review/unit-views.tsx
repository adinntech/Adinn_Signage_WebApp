"use client";
import { Expand } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BoardItem, BoardUnit, WsBoard, WsPhoto } from "@/lib/api/recceReview";

/**
 * One unit per quantity (2026-12-05): a board of quantity 2 is two units, each with its OWN size, installation, answers, photos, 2D drawing and
 * 3D preview. These helpers turn a board + its photos into one view per unit. A board the phone never split into units is ONE unit made of the
 * board's own data, so every screen can read "units" without a special case. A photo with no (or an unknown) unitKey, sent by an older phone,
 * belongs to the board's FIRST unit (the same rule the backend uses).
 */

export interface UnitView {
  index: number;
  unitNo: number;
  /** "Unit 1" */
  title: string;
  unit: BoardUnit;
  /** The board has no stored units: this view is made of the board's own size and answers. */
  synthetic: boolean;
  photos: WsPhoto[];
  drawing2d: WsPhoto | null;
  view3d: WsPhoto | null;
}

export function unitViews(board: BoardItem, live: WsBoard | undefined, photos: WsPhoto[]): UnitView[] {
  const stored = board.units?.length ? board.units : live?.units?.length ? live.units : null;
  const units: BoardUnit[] = stored ?? [{ key: null, unitNo: 1, width: board.width ?? null, height: board.height ?? null, unit: board.unit ?? null, installationType: board.installationType ?? null, notes: board.notes ?? null, answers: null }];
  const known = new Set(units.map((u) => u.key).filter((k): k is string => !!k));
  return units.map((u, index) => {
    const mine = photos.filter((p) => (p.unitKey && known.has(p.unitKey) ? p.unitKey === u.key : index === 0));
    // The live 2D / 3D pictures of this unit; a board without units keeps its own pair.
    const lu = live?.units?.find((x) => (u.key ? x.key === u.key : false) || x.unitNo === u.unitNo);
    const own = stored ? lu : undefined;
    return {
      index, unitNo: u.unitNo ?? index + 1, title: `Unit ${u.unitNo ?? index + 1}`, unit: u, synthetic: !stored, photos: mine,
      drawing2d: own ? own.drawing2d : (live?.drawing2d ?? null), view3d: own ? own.view3d : (live?.view3d ?? null),
    };
  });
}

export const unitSize = (u: BoardUnit, fallbackUnit?: string | null) => (u.width && u.height ? `${u.width} × ${u.height} ${u.unit ?? fallbackUnit ?? ""}`.trim() : "Not measured");

/** All units have the same size (or there is only one): the board header can show one width and height. */
export const sameSizes = (views: UnitView[]) => views.every((v) => v.unit.width === views[0]!.unit.width && v.unit.height === views[0]!.unit.height);

/**
 * The board as ONE unit sees it: that unit's installation method and answers (the unit's own answers; the first unit of an older board keeps the
 * board's), so the existing Installation panel shows exactly this unit's data.
 */
export function boardOfUnit(board: BoardItem, v: UnitView): BoardItem {
  const fromUnit = (v.unit.answers ?? []).filter((a) => a.key).map((a) => [a.key as string, a.answer ?? ""] as const);
  const answers = fromUnit.length > 0 ? Object.fromEntries(fromUnit) : v.index === 0 ? (board.answers ?? null) : null;
  const { width: _w, height: _h, ...rest } = board;
  void _w; void _h;
  return {
    ...rest,
    ...(v.unit.width ? { width: v.unit.width } : {}),
    ...(v.unit.height ? { height: v.unit.height } : {}),
    unit: v.unit.unit ?? board.unit ?? "FT",
    installationType: v.unit.installationType ?? board.installationType ?? null,
    answers,
  };
}

/** The 2D drawing and the 3D preview of one unit (opened full size in a new tab). */
export function RenderPair({ v }: { v: UnitView }) {
  return (
    <section aria-label={`2D drawing and 3D preview of ${v.title}`} className="flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold">2D Drawing &amp; 3D Preview{v.synthetic ? "" : ` · ${v.title}`}</h3>
        <p className="text-xs text-muted-foreground">Drawn by the recce app from this unit&apos;s own size.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile label="2D Drawing" p={v.drawing2d} />
        <Tile label="3D Preview" p={v.view3d} />
      </div>
    </section>
  );
}

function Tile({ label, p }: { label: string; p: WsPhoto | null }) {
  if (!p?.url) return <div className={cn("grid aspect-[4/3] place-items-center rounded-xl border border-dashed border-border bg-muted/40 px-2 text-center text-xs text-muted-foreground")}>{label}<br />not drawn yet</div>;
  const src = p.editedUrl ?? p.url;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-xl border border-border bg-surface focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Open ${label} full size`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
      <img src={src} alt={label} loading="lazy" className="aspect-[4/3] w-full bg-muted/30 object-contain" />
      <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-black/45 text-white" aria-hidden><Expand className="size-3.5" /></span>
      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">{label}</span>
    </a>
  );
}
