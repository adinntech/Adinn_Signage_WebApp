import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterByPixel, layerSummary, plottable, pointLines, recordedPoints, worldPx, type RawPoint } from "@/lib/recorded-points";

const at = (s: string) => new Date(s).toISOString();
const pt = (s: string, lat: number, lng: number, o: Partial<RawPoint> = {}): RawPoint => ({ at: at(s), lat, lng, accuracy: 10, source: "PERIODIC", ...o });
const color = (sid: string, day: string) => `${sid}:${day}`;

// APA-shaped data: Session 1 = 3 points (17 Dec), Session 2 = 14 on 17 Dec (2 on time, 12 late) + 1 on 18 Dec.
const s1 = { id: "s1", personName: "APA HOTELS PVT LTD", sessionLabel: "Session 1", points: [
  pt("2026-12-17T16:04:00+05:30", 9.92506, 78.09586, { source: "START" }), pt("2026-12-17T16:05:00+05:30", 9.92502, 78.09587), pt("2026-12-17T16:06:00+05:30", 9.92501, 78.09588, { source: "END" })] };
const s2pts: RawPoint[] = [
  pt("2026-12-17T18:47:00+05:30", 9.92503, 78.09587, { source: "START" }), pt("2026-12-17T18:48:00+05:30", 9.92556, 78.09619),
  pt("2026-12-17T19:21:00+05:30", 9.94536, 78.09698, { sync: "DELAYED" }),
  ...Array.from({ length: 10 }, (_, i) => pt(new Date(+new Date("2026-12-17T20:22:00+05:30") + i * 10 * 60_000).toISOString(), 9.9452, 78.0968, { sync: "DELAYED" })),
  pt("2026-12-17T22:41:00+05:30", 9.94518, 78.09695, { sync: "DELAYED" }),
  pt("2026-12-18T10:26:00+05:30", 9.92625, 78.09625, { source: "END", sync: "DELAYED" }),
];
const s2 = { id: "s2", personName: "APA HOTELS PVT LTD", sessionLabel: "Session 2", points: s2pts };

test("Case A: APA All sessions + All days = 18 recorded points (3 + 14 + 1), none lost to stationary grouping or gaps", () => {
  const { points, invalid } = recordedPoints([s1, s2], null, color);
  assert.equal(invalid, 0);
  assert.equal(points.length, 18);
  const by = (sid: string, day: string) => points.filter((x) => x.sessionId === sid && x.day === day).length;
  assert.equal(by("s1", "2026-12-17"), 3);
  assert.equal(by("s2", "2026-12-17"), 14);
  assert.equal(by("s2", "2026-12-18"), 1);
  assert.equal(points.filter((x) => x.kind === "START").length, 2);
  assert.equal(points.filter((x) => x.kind === "END").length, 2);
});

test("Case G: one day / one session filters keep the same rule; coordinates are never changed", () => {
  assert.equal(recordedPoints([s1, s2], "2026-12-17", color).points.length, 17);
  assert.equal(recordedPoints([s1, s2], "2026-12-18", color).points.length, 1);
  assert.equal(recordedPoints([s2], null, color).points.length, 15);
  assert.equal(recordedPoints([], null, color).points.length, 0);
  const a = recordedPoints([s1], null, color).points[0]!;
  assert.equal(a.lat, 9.92506); assert.equal(a.lng, 78.09586);
});

test("Case B: a point before and after a long gap is kept and the gap is reported on both sides", () => {
  const { points } = recordedPoints([s2], "2026-12-17", color);
  const lone = points.find((x) => x.at === at("2026-12-17T19:21:00+05:30"))!;
  assert.ok(lone.prevGapMs! > 30 * 60_000 && lone.nextGapMs! > 30 * 60_000);
  assert.ok(pointLines(lone).join("\n").includes("(GPS gap)"));
  assert.equal(layerSummary(points, clusterByPixel(points, 12)).gaps >= 3, true);
});

test("Case C: identical coordinates cluster with a count and every underlying point stays reachable", () => {
  const { points } = recordedPoints([s2], "2026-12-17", color);
  const clusters = clusterByPixel(points, 17);
  const big = clusters.find((c) => c.points.length >= 10)!;
  assert.ok(big, "the 10-sample stationary block is one cluster");
  assert.equal(clusters.reduce((n, c) => n + c.points.length, 0), points.length); // every point in exactly one cluster
  assert.equal(new Set(clusters.flatMap((c) => c.points.map((p) => p.id))).size, points.length);
  const sum = layerSummary(points, clusters);
  assert.equal(sum.represented, points.length);
  assert.ok(sum.markers < points.length && sum.clusters >= 1);
  // zoomed far in, 5 m apart points separate
  const far = clusterByPixel(recordedPoints([{ id: "x", personName: "P", sessionLabel: "S", points: [pt("2026-12-17T10:00:00+05:30", 9.9, 78.1), pt("2026-12-17T10:10:00+05:30", 9.90005, 78.1)] }], null, color).points, 21, 16);
  assert.equal(far.length, 2);
});

test("Case D: late offline points are ordered by capture time, never by sync time, and carry the late flag", () => {
  const shuffled = { ...s2, points: [...s2pts].reverse() };
  const { points } = recordedPoints([shuffled], null, color);
  const times = points.map((p) => +new Date(p.at));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.equal(points.filter((p) => p.sync === "DELAYED").length, 13);
  assert.ok(pointLines(points.find((p) => p.sync === "DELAYED")!).join("\n").includes("late"));
});

test("Case E / F: sessions never mix (ids, colours and gaps are per session); vendor and in-house are separate people", () => {
  const inhouse = { id: "s3", personName: "Staff One", sessionLabel: "Session 1", points: [pt("2026-12-17T10:00:00+05:30", 9.9, 78.1)] };
  const { points } = recordedPoints([s1, s2, inhouse], null, color);
  assert.equal(new Set(points.map((p) => p.color)).size, 4); // s1/17, s2/17, s2/18, s3/17
  assert.equal(points.filter((p) => p.person === "Staff One").length, 1);
  assert.equal(points.find((p) => p.sessionId === "s2")!.prevGapMs, null); // first point of s2: no gap to the end of s1
});

test("Case H: invalid coordinates are counted, never plotted; valid ones are untouched", () => {
  const bad = { id: "b", personName: "P", sessionLabel: "S", points: [pt("2026-12-17T10:00:00+05:30", 0, 0), pt("2026-12-17T10:01:00+05:30", 95, 10), pt("2026-12-17T10:02:00+05:30", Number.NaN, 10), pt("2026-12-17T10:03:00+05:30", 9.9, 78.1)] };
  const r = recordedPoints([bad], null, color);
  assert.equal(r.invalid, 3);
  assert.equal(r.points.length, 1);
  assert.equal(plottable({ lat: 9.9, lng: 78.1 }), true);
  assert.equal(plottable({ lat: 0, lng: 0 }), false);
});

test("details text is plain text: a hostile name stays a string and quality is derived from accuracy only when the server sent none", () => {
  const evil = { id: "e", personName: "<img src=x onerror=alert(1)>", sessionLabel: "S", points: [pt("2026-12-17T10:00:00+05:30", 9.9, 78.1, { accuracy: 60 }), pt("2026-12-17T10:05:00+05:30", 9.9, 78.1, { accuracy: 5, quality: "ACCEPTABLE" })] };
  const { points } = recordedPoints([evil], null, color);
  assert.equal(points[0]!.quality, "LOW"); assert.equal(points[0]!.qualityDerived, true);
  assert.equal(points[1]!.quality, "ACCEPTABLE"); assert.equal(points[1]!.qualityDerived, false);
  assert.ok(pointLines(points[0]!)[0]!.startsWith("<img")); // returned as text; the map renders it with textContent
});

test("world pixel projection grows with zoom (clustering uses what the eye sees)", () => {
  const a = worldPx(9.9, 78.1, 10), b = worldPx(9.9, 78.1, 11);
  assert.ok(Math.abs(b.x - 2 * a.x) < 1e-6);
});

test("organised view: points inside a stationary circle collapse into one count marker at its centre at any zoom; none are lost", async () => {
  const { clusterWithAreas } = await import("@/lib/recorded-points");
  const near = { id: "n", personName: "P", sessionLabel: "S", points: Array.from({ length: 30 }, (_, i) => pt(new Date(+new Date("2026-12-17T10:00:00+05:30") + i * 60_000).toISOString(), 9.9 + (i % 6) * 0.00004, 78.1 + Math.floor(i / 6) * 0.00004)) };
  const far = { id: "f", personName: "P", sessionLabel: "S2", points: [pt("2026-12-17T12:00:00+05:30", 9.95, 78.15)] };
  const { points } = recordedPoints([near, far], null, color);
  const areas = [{ id: "stay1", lat: 9.9001, lng: 78.1001, radiusM: 50 }];
  for (const zoom of [14, 18, 21]) {
    const c = clusterWithAreas(points, zoom, areas, 24);
    assert.equal(c.length, 2, `zoom ${zoom}: one stay marker + the far point`);
    const stay = c.find((x) => x.id === "area:stay1")!;
    assert.equal(stay.points.length, 30);
    assert.equal(stay.lat, 9.9001); // marker at the circle centre; each point keeps its own coordinates
    assert.equal(c.reduce((n, x) => n + x.points.length, 0), points.length);
  }
  assert.equal(clusterWithAreas(points, 18, [], 24).length >= 2, true); // no circles: pixel clustering only
});
