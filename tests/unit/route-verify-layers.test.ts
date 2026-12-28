import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultLayers, hasRoadMatch, LAYER_COLOR, matchQualityRows, uncertainRuns, verificationLines } from "@/lib/route-verify";
import type { RouteVerification } from "@/lib/api/recceSessions";

const t = (h: number, m: number) => new Date(Date.UTC(2026, 11, 28, h, m)).toISOString();
const p = (lat: number, at: string) => ({ lat, lng: 78, at });
const run = (confidence: "HIGH" | "MEDIUM" | "LOW", from: string, to: string, reasons: string[] = []) => ({ confidence, reasons, distanceM: 100, readings: 2, from, to, path: [[10, 78], [10.001, 78]] as [number, number][] });
const seg = (runs: ReturnType<typeof run>[], from: ReturnType<typeof p>, to: ReturnType<typeof p>) => ({ fromEventId: "a", toEventId: "b", inputPoints: 3, matchedInputs: 3, status: "MATCHED", error: null, distanceM: 200, path: [[10, 78], [10.002, 78]] as [number, number][], interpolated: 0, runs, fromPoint: from, toPoint: to });
const view = (segments: ReturnType<typeof seg>[], extra: Record<string, unknown> = {}) => ({
  gaps: [], counts: { gaps: 1, unresolved: 1 },
  roadMatch: { id: "1", status: "COMPLETED", provider: "GOOGLE_ROADS", processingVersion: 2, inputPoints: 10, matchedPoints: 9, coverage: 0.9, unmatchedPoints: 1, graded: true, lowConfidenceM: 100, lowConfidenceSegments: 1, requests: 1, skipped: null, distanceM: 200, gapCount: 0, error: null, startedAt: t(5, 0), finishedAt: null, expiresAt: null, segments },
  estimate: { path: [[10, 78], [10.1, 78]], points: [] }, ...extra,
}) as unknown as RouteVerification;
const all = { roads: true, estimate: true, gaps: true };

test("matched road is solid orange; an uncertain piece is dashed, another colour and never called the actual route", () => {
  const v = view([seg([run("HIGH", t(5, 0), t(5, 1)), run("LOW", t(5, 1), t(5, 2), ["DIRECTION_MISMATCH"])], p(10, t(5, 0)), p(10.002, t(5, 2)))]);
  const [road, low, est] = verificationLines(v, all);
  assert.deepEqual([road!.kind, road!.color, road!.dashed], ["roads", LAYER_COLOR.roads, false]);
  assert.equal(LAYER_COLOR.roads, "#F97316");
  assert.deepEqual([low!.kind, low!.dashed], ["uncertain", true]);
  assert.notEqual(low!.color, road!.color);
  assert.doesNotMatch(low!.label, /Actual/);
  assert.deepEqual([est!.kind, est!.dashed], ["estimate", true]);
  assert.equal(uncertainRuns(v).length, 1);
});

test("each layer is independent", () => {
  const v = view([seg([run("HIGH", t(5, 0), t(5, 1))], p(10, t(5, 0)), p(10.001, t(5, 1)))]);
  assert.deepEqual(verificationLines(v, { roads: false, estimate: false, gaps: false }), []);
  assert.deepEqual(verificationLines(v, { roads: true, estimate: false, gaps: false }).map((l) => l.kind), ["roads"]);
  assert.deepEqual(verificationLines(v, { roads: false, estimate: true, gaps: false }).map((l) => l.kind), ["estimate"]);
});

test("segments are never joined: a time gap is a gap line, a distance hole is an uncertain line", () => {
  const segs = [seg([run("HIGH", t(5, 0), t(5, 1))], p(10, t(5, 0)), p(10.001, t(5, 1))), seg([run("HIGH", t(5, 30), t(5, 31))], p(10.05, t(5, 30)), p(10.051, t(5, 31)))];
  const gap = { id: "g", from: t(5, 1), to: t(5, 30), durationMs: 1, reason: "NO_EVIDENCE", status: "UNREVIEWED", straightM: 1, heartbeats: 0, review: null, fromPoint: p(10.001, t(5, 1)), toPoint: p(10.05, t(5, 30)) };
  assert.deepEqual(verificationLines(view(segs), all).map((l) => l.kind), ["roads", "uncertain", "roads", "estimate"]);
  assert.deepEqual(verificationLines(view(segs, { gaps: [gap] }), all).map((l) => l.kind), ["roads", "roads", "estimate", "gap"]);
  assert.deepEqual(verificationLines(view(segs, { gaps: [{ ...gap, reason: "STATIONARY" }] }), all).filter((l) => l.kind === "gap"), []);
});

test("day filter uses the IST day of the recorded reading", () => {
  const v = view([seg([run("HIGH", t(5, 0), t(5, 1)), run("HIGH", t(19, 0), t(19, 1))], p(10, t(5, 0)), p(10.001, t(19, 1)))]); // 19:00 UTC = next IST day
  assert.equal(verificationLines(v, { roads: true, estimate: false, gaps: false }, "2026-12-28").length, 1);
  assert.equal(verificationLines(v, { roads: true, estimate: false, gaps: false }, "2026-12-29").length, 1);
});

test("defaults: the match leads only when verified geometry exists; traffic and estimate start off", () => {
  const good = view([seg([run("MEDIUM", t(5, 0), t(5, 1))], p(10, t(5, 0)), p(10.001, t(5, 1)))]);
  const low = view([seg([run("LOW", t(5, 0), t(5, 1))], p(10, t(5, 0)), p(10.001, t(5, 1)))]);
  const old = view([seg([], p(10, t(5, 0)), p(10.001, t(5, 1)))]);
  assert.deepEqual([good, low, old, null].map((v) => hasRoadMatch(v)), [true, false, false, false]);
  assert.deepEqual(verificationLines(old, { roads: true, estimate: false, gaps: false }).map((l) => l.kind), ["uncertain"]);
  assert.equal(defaultLayers(true).raw, false);
  assert.equal(defaultLayers(false).raw, true);
  assert.deepEqual([defaultLayers(true).traffic, defaultLayers(true).estimate], [false, false]);
});

test("comparison panel figures", () => {
  const by = Object.fromEntries(matchQualityRows(view([])).map((r) => [r.label, r.value]));
  assert.equal(by["Matching coverage"], "90% of readings");
  assert.equal(by["Unmatched points"], "1");
  assert.equal(by["Low-confidence segments"], "1 (0.10 km)");
  assert.equal(matchQualityRows(view([], { roadMatch: null }))[0]!.value, "Not requested");
});
