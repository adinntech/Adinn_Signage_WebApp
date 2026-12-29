import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointStatus, checkpointSummary, checkpointsInDay, periodTotals, type StationaryCheckpoint } from "@/lib/stationary-checkpoints";
import type { CapturePeriod } from "@/lib/api/recceSessions";

const cp = (n: number, extra: Partial<StationaryCheckpoint> = {}): StationaryCheckpoint => ({
  episodeId: "ep-1", checkpointSeq: n, scheduledAt: `2026-12-28T10:${String(n * 10).padStart(2, "0")}:00.000Z`, status: "CAPTURED", reason: null, missed: false,
  capturedAt: `2026-12-28T10:${String(n * 10).padStart(2, "0")}:20.000Z`, lat: 9.9, lng: 78.1, accuracy: 12, distanceFromAnchorM: n === 1 ? null : 5, outsideRadius: false,
  receivedAt: "2026-12-28T10:30:00.000Z", sync: "ON_TIME", ...extra,
});

test("status is honest: captured only with a reading, weak / pending / failed without", () => {
  assert.equal(checkpointStatus(cp(1)), "CAPTURED");
  assert.equal(checkpointStatus(cp(1, { outsideRadius: true })), "OUTSIDE_RADIUS");
  const noFix = { status: "PENDING" as const, capturedAt: null, lat: null, lng: null, accuracy: null };
  assert.equal(checkpointStatus(cp(2, { ...noFix, reason: "GPS_WEAK" })), "GPS_WEAK");
  assert.equal(checkpointStatus(cp(2, { ...noFix, reason: "NO_GPS" })), "PENDING");
  assert.equal(checkpointStatus(cp(2, { ...noFix, reason: "NO_GPS", missed: true })), "FAILED");
});

test("summary counts captured / pending / failed and the last captured reading", () => {
  const s = checkpointSummary([cp(1), cp(2, { accuracy: 30 }), cp(3, { status: "PENDING", capturedAt: null, lat: null, lng: null, accuracy: null, missed: true }), cp(4, { status: "PENDING", capturedAt: null, lat: null, lng: null, accuracy: null })]);
  assert.deepEqual(s, { total: 4, captured: 2, pending: 1, failed: 1, lastCapturedAt: cp(2).capturedAt, lastAccuracy: 30 });
});

test("day filter uses the IST day of the scheduled time", () => {
  const late = cp(1, { scheduledAt: "2026-12-28T19:00:00.000Z" }); // 29 Dec 00:30 IST
  assert.equal(checkpointsInDay([cp(1), late], "2026-12-28").length, 1);
  assert.equal(checkpointsInDay([cp(1), late], null).length, 2);
});

const per = (seq: number, kind: CapturePeriod["kind"], from: string, to: string | null, durationMs: number): CapturePeriod => ({ seq, kind, from, to, open: to === null, durationMs, points: 0, reason: null, episodeId: null });

test("state-based totals: open stop counts as current, completed apart, no double counting (Deva-like case)", () => {
  // 03:46-03:48 unknown, 03:48 onwards stationary for 14 min so far (open).
  const p = [per(1, "UNKNOWN", "2026-12-28T10:16:00.000Z", "2026-12-28T10:18:00.000Z", 120_000), per(2, "STATIONARY", "2026-12-28T10:18:00.000Z", null, 14 * 60_000)];
  const t = periodTotals(p, null);
  assert.equal(t.stationaryMs, 14 * 60_000);
  assert.equal(t.currentStationaryMs, 14 * 60_000);
  assert.equal(t.completedStationaryMs, 0);
  assert.equal(t.unknownMs, 120_000);
  assert.equal(t.episodes, 1);
});

test("periods are clipped to the selected IST day", () => {
  // 18:00Z-19:30Z = 23:30-01:00 IST: 30 min on 28 Dec, 60 min on 29 Dec.
  const p = [per(1, "STATIONARY", "2026-12-28T18:00:00.000Z", "2026-12-28T19:30:00.000Z", 90 * 60_000), per(2, "MOVEMENT", "2026-12-28T19:30:00.000Z", "2026-12-28T19:40:00.000Z", 10 * 60_000)];
  assert.equal(periodTotals(p, "2026-12-28").stationaryMs, 30 * 60_000);
  assert.equal(periodTotals(p, "2026-12-29").stationaryMs, 60 * 60_000);
  assert.equal(periodTotals(p, "2026-12-29").movementMs, 10 * 60_000);
  assert.equal(periodTotals(p, null).completedStationaryMs, 90 * 60_000);
});
