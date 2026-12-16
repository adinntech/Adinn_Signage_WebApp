import test from "node:test";
import assert from "node:assert/strict";
import { splitJourneys, OUTBOUND_COLOR, RETURN_COLOR } from "@/lib/route-journeys";

// ~111 m per 0.001 deg latitude.
const T0 = Date.UTC(2026, 11, 14, 4, 0, 0);
const pt = (i: number, lat: number, lng = 78.1, episodeId?: string) => ({ at: new Date(T0 + i * 10 * 60_000).toISOString(), lat, lng, ...(episodeId ? { episodeId } : {}) });
const line = (lats: number[], from = 0, ep?: string) => lats.map((l, i) => pt(from + i, l, 78.1, ep));

test("out and back with a stop at the far end splits at the stop (colours blue / pink)", () => {
  const out = line([9.90, 9.91, 9.92, 9.93, 9.94]);
  const stay = line([9.95, 9.95, 9.95], 5, "e1");
  const back = line([9.94, 9.93, 9.92, 9.91, 9.905], 8);
  const r = splitJourneys([...out, ...stay, ...back]);
  assert.equal(r.split, true);
  assert.equal(r.legs[0]!.color, OUTBOUND_COLOR);
  assert.equal(r.legs[1]!.color, RETURN_COLOR);
  assert.equal(r.legs[0]!.label, "Outbound");
  assert.equal(r.legs[1]!.label, "Return");
  assert.equal(r.legs[0]!.points.at(-1)!.episodeId, "e1");
  assert.equal(r.legs[1]!.points[0]!.episodeId, "e1");
  assert.ok(r.legs[0]!.points.length + r.legs[1]!.points.length >= out.length + back.length);
});

test("return on a different road is still a return (no same-road assumption)", () => {
  const out = line([9.90, 9.91, 9.92, 9.93, 9.94, 9.95]).map((p) => ({ ...p, lng: 78.1 }));
  const back = [9.945, 9.935, 9.925, 9.915, 9.905].map((l, i) => pt(6 + i, l, 78.104));
  assert.equal(splitJourneys([...out, ...back]).split, true);
});

test("a single far outlier is not a turnaround", () => {
  const pts = line([9.9, 9.9001, 9.9002, 9.95, 9.9003, 9.9004, 9.9002]);
  const r = splitJourneys(pts);
  assert.equal(r.split, false);
});

test("one way trip, short movement and too few points stay one complete route", () => {
  assert.equal(splitJourneys(line([9.90, 9.91, 9.92, 9.93, 9.94, 9.95])).reason, "NO_TURNAROUND");
  assert.equal(splitJourneys(line([9.9, 9.9003, 9.9006, 9.9003, 9.9, 9.9001])).reason, "SHORT_ROUTE");
  assert.equal(splitJourneys(line([9.9, 9.95, 9.9])).split, false);
});

test("a trip that does not return near the start is not a round trip", () => {
  const r = splitJourneys(line([9.90, 9.91, 9.92, 9.93, 9.94, 9.935, 9.93, 9.925]));
  assert.equal(r.split, false);
  assert.equal(r.reason, "NOT_A_ROUND_TRIP");
});
