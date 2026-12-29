/** Approved distance at Verify (pure; same rule as the server): the odometer figure unless Operations changes it, then a reason >= 5 chars. */
export function approvedDistanceInput(odometerKm: number, text: string, reason: string): { ok: boolean; changed: boolean; km: number | null; problem: string | null } {
  const t = text.trim();
  if (!t) return { ok: false, changed: false, km: null, problem: "Enter the approved distance." };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, changed: false, km: null, problem: "Enter a distance with at most 2 decimals." };
  const v = Number(t);
  if (!Number.isFinite(v) || v > 5000) return { ok: false, changed: false, km: null, problem: "Enter a distance up to 5000 km." };
  const changed = Math.round(v * 100) !== Math.round(odometerKm * 100);
  if (changed && reason.trim().length < 5) return { ok: false, changed, km: v, problem: "Give a reason (at least 5 characters) when the approved distance differs from the odometer distance." };
  return { ok: true, changed, km: v, problem: null };
}
