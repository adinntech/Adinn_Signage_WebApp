import assert from "node:assert/strict";
import { test } from "node:test";
import { allSampled, buildDays, buildTimeline, dayColorOf, frameAt, GAP_MS, haversineM, hideSampledChords, routeMarkerPoints, scopeCoverage, scopeRuns, segmentsOf, splitRuns, splitTracksByDay, withRoadPath, type RoadSeg } from "@/lib/tracking-playback";
import { segmentDetails } from "@/lib/tracking-segment";

/*
 * Drawing rules of the Estimated Road Route view (mocked geometry only; no Google request, no browser).
 * The map draws `segmentsOf(points, GAP_MS)` -> `splitRuns(...)` -> one polyline per run; this file checks exactly those runs.
 */
const D = "2026-12-14";
const at = (hm: string) => new Date(`${D}T${hm}:00+05:30`).toISOString();
type P = { at: string; lat: number; lng: number; accuracy: number };
type V = { at: string; lat: number; lng: number; endAt?: string; sampled?: boolean; break?: boolean; estimated?: boolean };
const gps = (hm: string, lat: number, lng: number, accuracy = 30): P => ({ at: at(hm), lat, lng, accuracy });
/** Metres -> degrees near Madurai (lat 9.9). */
const N = (m: number) => m / 111_320;
const E = (m: number) => m / (111_320 * Math.cos((9.9 * Math.PI) / 180));
const road = (a: P, b: P, path: [number, number][]): RoadSeg & { straightM: number; reason: null; attempted: true } => ({ fromAt: a.at, toAt: b.at, kind: "ROAD", roadM: 1000, path, straightM: 800, reason: null, attempted: true });
const miss = (a: P, b: P) => ({ fromAt: a.at, toAt: b.at, kind: "UNRESOLVED" as const, roadM: null, path: null, straightM: 800, reason: "SNAP_TOO_FAR", attempted: true });
const lines = (pts: V[], hide: boolean) => segmentsOf(pts, GAP_MS).flatMap((s) => splitRuns(s, () => "#000", hide));
const solid = (pts: V[], hide: boolean) => lines(pts, hide).filter((l) => !l.sampled);
const coords = (l: { pts: V[] }) => l.pts.map((p) => [p.lat, p.lng]);
const isRaw = (x: V, raws: P[]) => raws.some((r) => r.lat === x.lat && r.lng === x.lng);

// Three recorded samples, each 60 m OFF the road (snap offset), road running north along lng = 78.12.
const R = 78.12;
const a = gps("09:00", 9.9, R + E(60)), b = gps("09:10", 9.9 + N(800), R + E(60)), c = gps("09:20", 9.9 + N(1600), R + E(60));
const pathAB: [number, number][] = [[9.9, R], [9.9 + N(400), R], [9.9 + N(800), R]];
const pathBC: [number, number][] = [[9.9 + N(800), R], [9.9 + N(1200), R], [9.9 + N(1600), R]];

test("pre-load and zero matches: nothing solid; dashed sampled chords only when switched on; a gap is never joined", () => {
  const pts = [a, b, c, gps("10:30", 9.9 + N(2000), R), gps("10:40", 9.9 + N(2500), R)]; // 09:20 -> 10:30 is a GPS gap
  for (const drawn of [allSampled(pts), withRoadPath(pts, []), withRoadPath(pts, [miss(a, b), miss(b, c)])]) {
    assert.deepEqual(lines(drawn, true), []); // toggle off (default): nothing drawn at all
    const on = lines(drawn, false);
    assert.ok(on.length > 0 && on.every((l) => l.sampled)); // toggle on: dashed chords only
    assert.ok(on.every((l) => l.pts.every((p) => isRaw(p, pts)))); // chords join recorded samples only
    assert.ok(!on.some((l) => l.pts.some((p) => p.at === pts[2]!.at) && l.pts.some((p) => p.at === pts[3]!.at))); // never across the gap
  }
});

test("snap offset: a matched leg is drawn exactly as the accepted geometry, never out to the raw GPS endpoints", () => {
  assert.ok(haversineM(a, { lat: pathAB[0]![0], lng: pathAB[0]![1] }) > 55); // the samples really sit off the road
  const drawn = withRoadPath([a, b], [road(a, b, pathAB)]);
  const s = solid(drawn, true);
  assert.equal(s.length, 1);
  assert.deepEqual(coords(s[0]!), pathAB); // first to last provider vertex, nothing added
  assert.ok(!drawn.some((p) => isRaw(p, [a, b]))); // the old renderer put a and b here: a 60 m spike at each sample
  assert.equal(drawn[0]!.at, a.at);
  assert.equal(drawn.at(-1)!.at, b.at);
});

test("adjoining legs: shared endpoint = one continuous line; different snapped endpoints = two lines, no connector", () => {
  const joined = solid(withRoadPath([a, b, c], [road(a, b, pathAB), road(b, c, pathBC)]), true);
  assert.equal(joined.length, 1);
  assert.deepEqual(coords(joined[0]!), [...pathAB, ...pathBC.slice(1)]);
  // The second leg snapped b to the other carriageway, 25 m east: a new line starts; nothing joins the two snap points.
  const other: [number, number][] = [[9.9 + N(800), R + E(25)], [9.9 + N(1200), R + E(25)], [9.9 + N(1600), R + E(25)]];
  const split = solid(withRoadPath([a, b, c], [road(a, b, pathAB), road(b, c, other)]), true);
  assert.deepEqual(split.map(coords), [pathAB, other]);
});

test("hidden fallback between two matched legs: two road lines, no connector; switched on, the chord joins the two recorded samples only", () => {
  const d = gps("09:30", 9.9 + N(2400), R + E(60));
  const pathCD: [number, number][] = [[9.9 + N(1600), R], [9.9 + N(2000), R], [9.9 + N(2400), R]];
  const drawn = withRoadPath([a, b, c, d], [road(a, b, pathAB), miss(b, c), road(c, d, pathCD)]);
  assert.deepEqual(solid(drawn, true).map(coords), [pathAB, pathCD]);
  const on = lines(drawn, false);
  assert.deepEqual(on.map((l) => l.sampled), [false, true, false]);
  assert.deepEqual(coords(on[1]!), [[b.lat, b.lng], [c.lat, c.lng]]);
  assert.deepEqual(solid(drawn, false).map(coords), [pathAB, pathCD]); // switching on never adds a solid line
  // Playback with the chord hidden: three runs (the marker jumps), never a replayed straight line between b and c.
  const runs = buildTimeline([{ id: "s", label: "s", color: "#000", points: hideSampledChords(drawn) }], null).tracks[0]!.runs;
  assert.ok(!runs.some((r) => r.some((p) => p.t === Date.parse(b.at) && p.lat === b.lat) && r.some((p) => p.lat === c.lat && p.lng === c.lng)));
});

test("a valid road turn and loop stay intact (no trimming of accepted geometry)", () => {
  const turn: [number, number][] = [[9.9, R], [9.9 + N(300), R], [9.9 + N(300), R + E(300)], [9.9 + N(100), R + E(300)], [9.9 + N(100), R + E(150)], [9.9 + N(800), R + E(150)]];
  const end = gps("09:10", 9.9 + N(800), R + E(150));
  const s = solid(withRoadPath([a, end], [road(a, end, turn)]), true);
  assert.deepEqual(s.map(coords), [turn]);
});

test("segment click resolves to the right recorded pair; idle pairs are not drawn; markers only for recorded samples outside road view", () => {
  const pts = [a, b, c];
  const segs = [road(a, b, pathAB), road(b, c, pathBC)];
  const drawn = withRoadPath(pts, segs);
  const days = buildDays([{ points: pts }]);
  for (const l of solid(drawn, true)) for (let i = 1; i < l.pts.length; i++) {
    const mid = new Date((Date.parse(l.pts[i - 1]!.at) + Date.parse(l.pts[i]!.at)) / 2).toISOString(); // what the map sends on a click
    const d = segmentDetails({ at: mid, points: pts, segments: segs, person: "P", session: "S", days })!;
    const want = Date.parse(mid) <= Date.parse(b.at) ? [a.at, b.at] : [b.at, c.at];
    assert.deepEqual([d.from, d.to, d.type], [...want, "Estimated Road Route"]);
  }
  assert.deepEqual(routeMarkerPoints(drawn, false), []); // road view: no sample markers, so zoom has nothing to add
  assert.equal(routeMarkerPoints(drawn, true).length, 0); // even when asked, road vertices are never markers
  assert.deepEqual(routeMarkerPoints(pts as (P & { estimated?: boolean })[], true), pts); // Cleaned / Raw GPS keep their sample markers
  const idle = withRoadPath([a, gps("09:05", a.lat, a.lng)], [{ fromAt: a.at, toAt: at("09:05"), kind: "STATIONARY", roadM: null, path: null }]);
  assert.deepEqual(lines(idle, false), []);
});

test("day colours and scope coverage are kept with the new breaks", () => {
  const x = { ...a, at: new Date("2026-12-13T23:55:00+05:30").toISOString() }, y = { ...b, at: new Date("2026-12-14T00:05:00+05:30").toISOString() }, z = { ...c, at: new Date("2026-12-14T00:15:00+05:30").toISOString() };
  const other: [number, number][] = [[9.9 + N(800), R + E(25)], [9.9 + N(1600), R + E(25)]];
  const drawn = withRoadPath([x, y, z], [road(x, y, pathAB), road(y, z, other)]);
  const days = buildDays([{ points: [x, y, z] }]);
  const runs = segmentsOf(drawn, GAP_MS).flatMap((s) => splitRuns(s, dayColorOf(days, "#000"), true));
  assert.deepEqual(runs.map((r) => r.color), [days[1]!.color, days[1]!.color]); // both legs end on Day 02
  assert.deepEqual(scopeRuns(drawn, D).map((r) => r.length), [pathAB.length, other.length]); // the break survives the day scope
  assert.equal(splitTracksByDay([{ id: "s", label: "s", color: "#000", points: drawn }], days).length, 1);
  const cov = scopeCoverage([{ segments: [road(x, y, pathAB), miss(y, z)], gaps: [] }], "2026-12-13");
  assert.equal(cov.moving, 0); // nothing ends on Day 01
  // Replaying the road view adds no position outside the drawn geometry.
  const tl = buildTimeline([{ id: "s", label: "s", color: "#000", points: drawn }], null);
  const f = frameAt(tl, Date.parse(y.at) + 60_000)[0]!;
  assert.ok(f.pos && Math.abs(f.pos.lng - (R + E(25))) < 1e-9);
});
