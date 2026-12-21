"use client";

import { ACCURACY_TEXT, accuracyLabel, ageText, classifyAccuracy, FRESHNESS_TEXT, gpsFreshness, RAW_STATE_TEXT, type Freshness, type LocationPick } from "@/lib/gps-location";
import { fmtAt } from "./ui";

/** One person's current-location status (newest of that person's active sessions in scope). Display only; every value is from the server. */
export interface LocationRow {
  sessionId: string; label: string; personName: string; pick: LocationPick;
  health: string; failure: string | null; lastInterval: "TRAVEL" | "STATIONARY" | "UNKNOWN" | null;
}

const TONE: Record<Freshness, string> = {
  FRESH: "bg-[#ECFDF5] text-[#047857]", DELAYED: "bg-[#FFFBEB] text-[#B45309]", STALE: "bg-[#FEF2F2] text-[#B91C1C]",
  CLOCK_AHEAD: "bg-[#FEF2F2] text-[#B91C1C]", UNKNOWN_TIME: "bg-[#F3F4F6] text-[#4B5563]",
};
const FAILURE: Record<string, string> = { GPS_DISABLED: "GPS unavailable (location off)", PERMISSION_DENIED: "Permission denied", TIMEOUT: "No GPS fix in the capture window", POOR_ACCURACY: "Poor accuracy reported", SERVICE_INTERRUPTED: "Tracking service interrupted" };
const STATE: Record<string, string> = { TRAVEL: "Travelling (last recorded interval)", STATIONARY: "Stationary (last recorded interval)", UNKNOWN: "Unknown (GPS gap)" };

/**
 * Accuracy, capture time, age and freshness of the marker shown for each person. The marker is the LAST VALIDATED location (accuracy within
 * the accepted range, accepted by the server's route rules); it is never called the device's present position.
 */
export function LocationStatusPanel({ rows, refIso }: { rows: LocationRow[]; refIso: string | null }) {
  return (
    <div className="rounded-2xl border border-[#EEF0F3] bg-white p-3 shadow-sm" role="status" aria-label="Location status">
      <p className="mb-2 text-sm font-semibold text-[#102449]">Location status</p>
      <div className="space-y-2">
        {rows.map((r) => {
          const shown = r.pick.trusted ?? r.pick.raw;
          if (!shown) return null;
          const f = gpsFreshness(shown.at, refIso);
          const validated = !!r.pick.trusted;
          const cls = classifyAccuracy(shown.accuracy);
          const warn = validated ? RAW_STATE_TEXT[r.pick.rawState] : null;
          const raw = r.pick.raw;
          return (
            <div key={r.sessionId} className="rounded-xl bg-[#F9FAFB] p-2.5 text-xs text-[#374151]">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-[#111827]">
                {r.label}
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[f.status]}`}>{FRESHNESS_TEXT[f.status]}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${validated ? "bg-[#EFF6FF] text-[#1D4ED8]" : "bg-[#FFFBEB] text-[#B45309]"}`}>{validated ? "Validated" : "Unverified"}</span>
                {r.health === "INTERRUPTED" ? <span className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">Tracking interrupted</span> : null}
              </p>
              <div className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                <p>{validated ? "Last validated location" : "Latest reading (no validated location)"}</p>
                <p>Location accuracy: {accuracyLabel(shown.accuracy)}{cls === "UNKNOWN" ? "" : ` · ${ACCURACY_TEXT[cls]}`}</p>
                <p>Last GPS capture: {shown.at ? `${fmtAt(shown.at)} IST` : "Capture time unavailable"} · {ageText(f.ageMs)}</p>
                <p>Server received time: not provided by this view</p>
                <p>Status: {r.lastInterval ? STATE[r.lastInterval] : "Not available"}</p>
                {r.failure ? <p>Last device problem: {FAILURE[r.failure] ?? r.failure}</p> : null}
              </div>
              {f.status === "CLOCK_AHEAD" ? <p className="mt-1 text-[#B91C1C]">The phone clock is ahead of the server by more than 2 minutes; this reading is not treated as fresh.</p> : null}
              {f.status === "STALE" || f.status === "DELAYED" ? <p className="mt-1 text-[#92400E]">This is the last known position, not the device&apos;s present location.</p> : null}
              {warn && raw ? <p className="mt-1 text-[#92400E]">{warn} Newer reading: {accuracyLabel(raw.accuracy)}{raw.at ? ` at ${fmtAt(raw.at)} IST` : ""}.</p> : null}
              {!validated ? <p className="mt-1 text-[#92400E]">No reading of this session is within the accepted accuracy range (≤ 50 m) and the route rules; the amber marker is unverified.</p> : null}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-[#6B7280]">Freshness uses the GPS capture time against the server time of the last refresh. Phones send a reading about every 10 minutes (not sent by this view; assumed from the app setting): Fresh ≤ 12 min, Delayed ≤ 20 min, Stale beyond.</p>
    </div>
  );
}
