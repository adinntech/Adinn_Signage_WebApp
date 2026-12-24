import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { confirmedRoadPath, loadRange, mergeRoadAnswers, missingPairs, provisionalCut, provisionalTail, ROUTE_CLASS_LABEL, type ConfirmSeg } from "@/lib/route-confirmation";
import { segmentsOf, splitRuns, GAP_MS } from "@/lib/tracking-playback";
import { buildReplayModel } from "@/lib/route-replay";

// Progressive road route display rules (no React, no map, no network).
const T0 = Date.UTC(2026, 11, 20, 4, 0, 0);
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const pt = (s: number, lat: number, lng = 78.1) => ({ at: at(s), lat, lng });
const P = [pt(0, 9.9), pt(30, 9.902), pt(60, 9.904), pt(90, 9.906), pt(120, 9.908), pt(150, 9.91)];
const seg = (i: number, cls: ConfirmSeg["routeClass"], extra: Partial<ConfirmSeg> = {}): ConfirmSeg => {
  const a = P[i - 1]!, b = P[i]!;
  const road = cls === "ROAD_ALIGNED" || cls === "SUGGESTED";
  return { segmentId: `s:${i}`, fromAt: a.at, toAt: b.at, from: { lat: a.lat, lng: a.lng }, to: { lat: b.lat, lng: b.lng }, kind: road ? "ROAD" : "UNRESOLVED",
    path: road ? [[a.lat, a.lng], [(a.lat + b.lat) / 2, a.lng + 0.0005], [b.lat, b.lng]] : null, routeClass: cls, ...extra };
};
const looks = (pts: ReturnType<typeof confirmedRoadPath>) => splitRuns(pts, () => "#000", false).map((r) => r.look);

test("provisional cut: P4 newest -> pairs after P2 provisional; P6 newest -> after P4; ended -> none", () => {
  assert.equal(provisionalCut(P.slice(0, 4), true), P[1]!.at);
  assert.equal(provisionalCut(P, true), P[3]!.at);
  assert.equal(provisionalCut(P, false), null);
  assert.equal(provisionalCut(P.slice(0, 3), true), P[0]!.at); // too few points: everything provisional
  assert.equal(provisionalCut(P, true, 3), P[2]!.at);
});

test("time alone never confirms: the cut depends on points only", () => {
  const before = provisionalCut(P.slice(0, 5), true);
  const later = provisionalCut(P.slice(0, 5).map((p) => ({ ...p })), true);
  assert.equal(later, before);
  assert.notEqual(provisionalCut(P, true), before); // a new accepted point moves it
});

test("classes: road-aligned solid, suggested lighter, uncertain grey dashed, not loaded thin, provisional blue dashed", () => {
  const segs = [seg(1, "ROAD_ALIGNED"), seg(2, "SUGGESTED"), seg(3, "UNCERTAIN")];
  const out = confirmedRoadPath(P, segs, { provisionalAfter: P[3]!.at });
  assert.deepEqual(looks(out), ["", "sparse", "uncertain", "provisional"]);
  // Pair 4 (P3->P4) ends AFTER the cut -> provisional (no answer needed); no pair is drawn twice.
  assert.equal(out.filter((p) => p.provisional).length, 2);
  // Without a cut every unanswered pair is a thin recorded line.
  const ended = confirmedRoadPath(P, segs, {});
  assert.deepEqual(looks(ended), ["", "sparse", "uncertain", "recorded"]);
  // A 10-minute (sparse) pair the server classified SUGGESTED is never drawn as road-aligned.
  assert.ok(ended.filter((p) => p.sparse).every((p) => p.estimated));
});

test("geometry is used only when both endpoints still match (late offline point / changed endpoints)", () => {
  const moved = { ...seg(1, "ROAD_ALIGNED"), to: { lat: 9.9021, lng: 78.1 } };
  const out = confirmedRoadPath(P.slice(0, 2), [moved], {});
  assert.ok(!out.some((p) => p.estimated));
  assert.deepEqual(looks(out), ["recorded"]);
  // A late reading between P1 and P2 splits the pair: the old answer no longer matches any pair.
  const late = [P[0]!, pt(15, 9.901), P[1]!];
  const split = confirmedRoadPath(late, [seg(1, "ROAD_ALIGNED")], {});
  assert.ok(!split.some((p) => p.estimated));
  assert.equal(missingPairs(late, [seg(1, "ROAD_ALIGNED")], null).count, 2);
});

test("GPS gaps over 30 minutes are never joined, also after End", () => {
  const pts = [P[0]!, P[1]!, pt(30 + 31 * 60, 9.95), pt(60 + 31 * 60, 9.952)];
  const out = confirmedRoadPath(pts, [seg(1, "ROAD_ALIGNED")], {});
  const parts = segmentsOf(out, GAP_MS);
  assert.equal(parts.length, 2);
  assert.ok(out.find((p) => p.at === pts[2]!.at && !p.estimated)!.break); // the point after the gap starts a new line
});

test("stationary pairs draw nothing", () => {
  const st: ConfirmSeg = { ...seg(2, "UNCERTAIN"), kind: "STATIONARY", routeClass: null };
  const out = confirmedRoadPath(P.slice(0, 3), [seg(1, "ROAD_ALIGNED"), st], {});
  assert.ok(out[out.length - 1]!.break);
});

test("Load again counts only eligible pairs without a usable answer; NOT_LOADED answers count as missing", () => {
  const segs = [seg(1, "ROAD_ALIGNED"), seg(2, "NOT_LOADED")];
  const m = missingPairs(P, segs, P[3]!.at); // eligible pairs end at P1..P3
  assert.equal(m.count, 2); // pair 2 (NOT_LOADED) + pair 3 (never loaded)
  assert.equal(m.fromAt, P[1]!.at);
  assert.equal(missingPairs(P, [seg(1, "ROAD_ALIGNED"), seg(2, "UNCERTAIN"), seg(3, "SUGGESTED")], P[3]!.at).count, 0);
});

test("merging a delta answer keeps old pairs and lets the newer answer win", () => {
  const old = { segments: [seg(1, "ROAD_ALIGNED"), seg(2, "NOT_LOADED")], gaps: [] as { fromAt: string; toAt: string }[] };
  const fresh = { segments: [seg(2, "SUGGESTED"), seg(3, "UNCERTAIN")], gaps: [] as { fromAt: string; toAt: string }[] };
  const m = mergeRoadAnswers(old, fresh);
  assert.deepEqual(m.segments.map((s) => s.routeClass), ["ROAD_ALIGNED", "SUGGESTED", "UNCERTAIN"]);
  assert.equal(mergeRoadAnswers(null, fresh), fresh);
});

test("default (not loaded) view: only the provisional tail is dashed", () => {
  const out = provisionalTail(P, P[3]!.at);
  assert.deepEqual(out.map((p) => !!(p as { provisional?: boolean }).provisional), [false, false, false, false, true, true]);
  assert.equal(provisionalTail(P, null), P);
});

test("replay never animates along provisional or uncertain chords", () => {
  const out = confirmedRoadPath(P, [seg(1, "ROAD_ALIGNED"), seg(2, "UNCERTAIN")], { provisionalAfter: P[3]!.at });
  const model = buildReplayModel([{ points: out, color: "#000" }]);
  // Road-aligned pair + the not-loaded recorded pair P2->P3; the uncertain chord and the two provisional pairs are skipped.
  assert.equal(model.runs.length, 2);
  assert.ok(model.runs.every((r) => r.pts.slice(1).every((p) => !(p as { provisional?: boolean }).provisional && !(p as { uncertain?: boolean }).uncertain)));
});

test("load range: a day is bounded in IST, ALL is wide; labels never say verified / actual", () => {
  const r = loadRange("2026-12-20", Date.UTC(2026, 11, 20, 10));
  assert.equal(r.fromAt, new Date(Date.parse("2026-12-20T00:00:00+05:30") - 1).toISOString());
  assert.ok(Date.parse(r.toAt) > Date.UTC(2026, 11, 20, 10));
  assert.equal(loadRange(null).fromAt, "2000-01-01T00:00:00.000Z");
  for (const v of Object.values(ROUTE_CLASS_LABEL)) assert.doesNotMatch(v, /verified|actual/i);
});

test("the Track screen never loads a road route by itself (no auto load, no socket refetch)", () => {
  const src = readFileSync("components/project-tracking/overall-tracking.tsx", "utf8");
  assert.doesNotMatch(src, /autoRoad|autoDone|refreshRef/);
  assert.doesNotMatch(src, /useEffect\(/);
  assert.match(src, /"Load Road Route"/);
  assert.match(src, /Load again \(\$\{fresh\.count\} new pair/);
});

test("a GPS gap right after START keeps the START point (Start marker stays at the office), still with no line across the gap", () => {
  // Reported session: START at the office, still for 33 minutes, then movement.
  const pts = [{ ...pt(0, 9.9), source: "START" }, ...[1992, 2008, 2024, 2063].map((s, i) => ({ ...pt(s, 9.904 + i * 0.001), source: "PERIODIC" }))];
  for (const cut of [null, provisionalCut(pts, true)]) {
    const out = confirmedRoadPath(pts, [], { provisionalAfter: cut });
    assert.equal(out.length, pts.length);
    assert.equal(out[0]!.source, "START");
    assert.equal(out[0]!.at, pts[0]!.at);
    assert.deepEqual(segmentsOf(out, GAP_MS).map((s) => s.length), [1, 4]);
    assert.ok(splitRuns(out, () => "#000", false).every((r) => r.pts[0]!.at !== pts[0]!.at));
  }
  // A gap later in the route neither loses nor repeats a point.
  const mid = [pt(0, 9.9), pt(30, 9.902), pt(2000, 9.91), pt(4000, 9.92), pt(4030, 9.922)];
  assert.deepEqual(confirmedRoadPath(mid, [], {}).map((p) => p.at), mid.map((p) => p.at));
});
