/**
 * Saved Estimated Road Route + GPS gap presentation rules (pure: no React, no API client, unit-tested in tests/unit).
 * The backend is the source of truth: `persistence` comes from `/road-route/saved` (database only) or from a Load answer.
 */
export type PersistenceStatus = "NONE" | "SAVED" | "STALE" | "EXPIRED" | "GENERATED" | "PROCESSING" | "FAILED";
export interface RoutePersistence {
  routeType: "ESTIMATED"; status: PersistenceStatus; loadedFromCache: boolean; savedPairs: number; newlySaved: number;
  generatedAt: string | null; expiresAt: string | null; isStale: boolean; replacedPairs?: number; newerPairs?: number;
}
export interface GapDetail { fromAt: string; toAt: string; durationMs: number; reasonCode: string | null; reason: string }

export type StatusTone = "ok" | "info" | "warn" | "error";
/** One plain status line per session. "Route saved successfully" only when the server confirms it wrote records. */
export function persistenceLabel(p: RoutePersistence | null | undefined, opts: { enabled: boolean; loading?: boolean; failed?: boolean }): { text: string; tone: StatusTone } {
  if (!opts.enabled) return { text: "Estimated routes disabled on server.", tone: "info" };
  if (opts.loading) return { text: "Generating route…", tone: "info" };
  if (opts.failed) return { text: "Route generation failed. Recorded GPS is still shown.", tone: "error" };
  if (!p) return { text: "No route available. Press Load Road Route.", tone: "info" };
  switch (p.status) {
    case "GENERATED": return { text: "Route saved successfully.", tone: "ok" };
    case "SAVED": return { text: "Saved route loaded.", tone: "ok" };
    case "STALE": return { text: "Route needs refresh because source GPS changed. The saved part is shown; press Load Road Route for the newer GPS.", tone: "warn" };
    case "EXPIRED": return { text: "Route expired (saved routes are kept for 30 days). Press Load Road Route.", tone: "warn" };
    case "PROCESSING": return { text: "Generating route… another user is loading this session; try again shortly.", tone: "info" };
    case "FAILED": return { text: "Route generation failed. Recorded GPS is still shown.", tone: "error" };
    default: return { text: "No route available. Press Load Road Route.", tone: "info" };
  }
}

/** Which answer to draw: an explicitly loaded answer wins; otherwise a saved answer that really has saved pairs for the same scope. */
export function pickRoadAnswer<T extends { sessionId: string; day?: string | null; segments: unknown[]; persistence?: RoutePersistence }>(loaded: T | undefined, saved: T | undefined, sessionId: string, day: string | null): T | undefined {
  if (loaded && loaded.sessionId === sessionId && (loaded.day ?? null) === day) return loaded;
  if (saved && saved.sessionId === sessionId && (saved.day ?? null) === day && saved.segments.length > 0) return saved;
  return undefined;
}

export const fmtDuration = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
};

/** Gap rows for the details table (recorded times only; reason exactly as the server gives it, otherwise "Reason unavailable"). */
export function gapRows(gaps: GapDetail[] | null | undefined, fmt: (iso: string) => string) {
  return (gaps ?? []).map((g) => ({ key: `${g.fromAt}|${g.toAt}`, start: fmt(g.fromAt), end: fmt(g.toAt), duration: fmtDuration(g.durationMs), reason: g.reason || "Reason unavailable" }));
}

/**
 * Red dashed "unverified" chords across GPS gaps: between the two REAL recorded points that bound the gap (never an invented point). A gap
 * whose bounding points are not in the drawn list (thinned / other day) is skipped.
 */
export function gapChords<P extends { at: string; lat: number; lng: number }>(points: P[], gaps: GapDetail[] | null | undefined): { key: string; from: P; to: P }[] {
  const byAt = new Map(points.map((p) => [Date.parse(p.at), p]));
  const out: { key: string; from: P; to: P }[] = [];
  for (const g of gaps ?? []) {
    const a = byAt.get(Date.parse(g.fromAt)), b = byAt.get(Date.parse(g.toAt));
    if (a && b) out.push({ key: `${g.fromAt}|${g.toAt}`, from: a, to: b });
  }
  return out;
}
export const GAP_COLOR = "#DC2626";
