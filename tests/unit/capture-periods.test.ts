import assert from "node:assert/strict";
import { test } from "node:test";
import type { CapturePeriod } from "@/lib/api/recceSessions";
import { bucketPoints, periodDuration, periodsInDay, unknownReasonText } from "@/lib/capture-periods";

const T0 = Date.parse("2026-12-22T11:30:00.000Z"); // 05:00 PM IST
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const per = (seq: number, kind: CapturePeriod["kind"], from: number, to: number | null, extra: Partial<CapturePeriod> = {}): CapturePeriod =>
  ({ seq, kind, from: iso(from), to: to === null ? null : iso(to), open: to === null, durationMs: ((to ?? from) - from) * 60_000, points: 0, reason: null, episodeId: null, ...extra });
const pt = (min: number) => ({ at: iso(min), lat: 9.9, lng: 78.1, accuracy: 10 });

test("Stationary 5:00-6:00, Movement 6:00-6:15, Stationary 6:15-open: each point lands in exactly one period", () => {
  const periods = [per(1, "STATIONARY", 0, 60), per(2, "MOVEMENT", 60, 75), per(3, "STATIONARY", 75, null)];
  const pts = [0, 10, 20, 30, 40, 50, 60, 65, 70, 75, 92].map(pt);
  const b = bucketPoints(periods, pts);
  assert.deepEqual(b.map((x) => x.length), [6, 3, 2]); // the screenshot example: 6 / 3 / 2 points
  assert.equal(b.flat().length, pts.length);
  assert.equal(b[1]![0]!.at, iso(60)); // the boundary point starts the next period
});

test("Unsorted input, a point in an Unknown gap stays in the gap row, a point before the first period is in none", () => {
  const periods = [per(1, "STATIONARY", 10, 20), per(2, "UNKNOWN", 20, 80, { reason: "GPS_GAP" }), per(3, "MOVEMENT", 80, 90)];
  const b = bucketPoints(periods, [pt(85), pt(5), pt(90), pt(30), pt(12)]);
  assert.deepEqual(b.map((x) => x.map((p) => p.at)), [[iso(12)], [iso(30)], [iso(85), iso(90)]]); // last period includes its end
});

test("No periods (older server) and empty periods are safe", () => {
  assert.deepEqual(bucketPoints([], [pt(1)]), []);
  assert.deepEqual(bucketPoints([per(1, "STATIONARY", 0, 10)], []), [[]]);
});

test("Day scope (IST): a period crossing midnight shows on both days; an open period shows from its start on", () => {
  const night = { ...per(1, "STATIONARY", 0, 0), from: "2026-12-22T18:00:00.000Z", to: "2026-12-22T19:00:00.000Z" }; // 23:30 -> 00:30 IST
  const open = { ...per(2, "MOVEMENT", 0, null), from: "2026-12-22T19:00:00.000Z" };
  assert.deepEqual(periodsInDay([night, open], "2026-12-22").map((p) => p.seq), [1]);
  assert.deepEqual(periodsInDay([night, open], "2026-12-23").map((p) => p.seq), [1, 2]);
  assert.equal(periodsInDay([night, open], null).length, 2);
});

test("Duration and Unknown reason texts", () => {
  assert.equal(periodDuration(30_000), "less than 1 min");
  assert.equal(periodDuration(15 * 60_000), "15 min");
  assert.equal(periodDuration(60 * 60_000), "1 h 00 min");
  assert.equal(unknownReasonText("GPS_GAP"), "No GPS or status for longer than the gap limit");
  assert.equal(unknownReasonText(null), "State unknown");
});
