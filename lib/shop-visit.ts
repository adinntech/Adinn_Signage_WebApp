/**
 * "Time Spent on Shop" of the shop marker panel. The server sends the APP interaction visits of a shop (the shop screen opened / closed on
 * the phone, capture time). They are NOT a confirmed physical arrival or departure, so the panel says so; nothing is invented:
 * an unknown end stays "Not recorded" and the time spent stays "Unknown".
 */
export interface ShopVisitRow {
  sessionId: string; person: { id: string; name: string; type: string };
  openedAt: string; closedAt: string | null; exitKnown: boolean; interactionMs: number; unknownSegments: number; active: boolean;
}
export type VisitState = "COMPLETED" | "ACTIVE" | "UNKNOWN_EXIT";
export const visitState = (v: ShopVisitRow): VisitState => (v.exitKnown && v.closedAt ? "COMPLETED" : v.active ? "ACTIVE" : "UNKNOWN_EXIT");

/** Newest first; a bad / missing list is "no data" (never zero minutes). */
export function sortedVisits(list: ShopVisitRow[] | undefined | null): ShopVisitRow[] {
  return [...(list ?? [])].filter((v) => v && !Number.isNaN(new Date(v.openedAt).getTime())).sort((a, b) => +new Date(b.openedAt) - +new Date(a.openedAt));
}

export const durationText = (ms: number) => (ms < 60_000 ? "less than 1 min" : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);

/** IST wall time of an instant: "17 Dec 2026, 03:12 PM". */
export const istTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).replace(/\bam\b/, "AM").replace(/\bpm\b/, "PM");

export interface VisitRows { state: VisitState; arrival: string; departure: string; total: string; totalHighlight: boolean; note: string | null }
/** What the card shows for one visit. `elapsedMs` is only used for an ACTIVE visit and is labelled as elapsed, never as the final time. */
export function visitRows(v: ShopVisitRow, elapsedMs = 0): VisitRows {
  const state = visitState(v);
  if (state === "COMPLETED") {
    return { state, arrival: istTime(v.openedAt), departure: istTime(v.closedAt!), total: durationText(v.interactionMs),
      totalHighlight: true, note: v.unknownSegments > 0 ? "One part of this visit has no recorded end; only the closed parts are counted." : null };
  }
  if (state === "ACTIVE") return { state, arrival: istTime(v.openedAt), departure: "In progress", total: `Active · ${durationText(Math.max(0, elapsedMs))} so far`, totalHighlight: false, note: "Shop screen is open now. The final time is known when the exit is recorded." };
  return { state, arrival: istTime(v.openedAt), departure: "Not recorded", total: "Unknown", totalHighlight: false, note: "The app did not report an exit (phone closed the app, offline, or the project ended with the shop open)." };
}

/** Submitted and approved are different things: approved = Completed, waiting for review = Submitted. Older servers (no recceStatus) keep `fallback`. */
export const shopStatusLabel = (s: { status: string; recceStatus?: string | null; reworkUnits?: number }, fallback: string) =>
  s.status !== "SUBMITTED" || s.recceStatus === undefined ? fallback
    : s.recceStatus === "APPROVED" ? "Completed"
    : s.reworkUnits && s.reworkUnits > 0 ? "Rework Required" : "Submitted";

/**
 * Colour of the Time Spent section: green = completed (approved); red = needs the field person's / office attention (rework on any unit, rework
 * required, pending, not started); light orange = submitted and still waiting for the reviewers. Older servers (no recceStatus) cannot tell approved
 * from waiting, so a submitted shop is treated as waiting (orange) rather than claimed complete.
 */
export type ShopTone = "green" | "orange" | "red";
export function shopTone(s: { status: string; recceStatus?: string | null; reworkUnits?: number }): ShopTone {
  if (s.status !== "SUBMITTED") return "red";
  if (s.reworkUnits && s.reworkUnits > 0) return "red";
  return s.recceStatus === "APPROVED" ? "green" : "orange";
}

const PIN = { green: "#16A34A", orange: "#F97316", red: "#DC2626", pending: "#F59E0B", none: "#94A3B8" } as const;
/** Map pin / dot colour of a shop, the same rules as the panel: completed green, submitted waiting for review orange, rework red, pending amber, not started grey. */
export function shopPinColor(s: { status: string; recceStatus?: string | null; reworkUnits?: number }): string {
  if (s.status === "SUBMITTED") return PIN[shopTone(s)];
  return s.status === "REWORK" ? PIN.red : s.status === "PENDING" ? PIN.pending : PIN.none;
}
