import assert from "node:assert/strict";
import { test } from "node:test";
import { GAP_MS, segmentsOf, splitRuns, undrawnPoints, withRoadPath, type RoadSeg } from "@/lib/tracking-playback";
import { ALL, routeGroups } from "@/lib/session-selection";

/*
 * Real-data shape of a vendor's two sessions (coordinates invented): Session 1 = 3 points close together, Session 2 = 2 on-time points,
 * then late (offline) points separated by GPS gaps > 30 min, a stationary block, and one point the next morning. Before this fix the
 * points alone between two gaps had no line and no marker, so they were invisible on the map.
 */
const t = (iso: string) => new Date(iso).toISOString();
type Pt = { at: string; lat: number; lng: number; accuracy: number; episodeId?: string | null; estimated?: boolean; sampled?: boolean; break?: boolean };
const p = (iso: string, lat: number, lng: number, episodeId: string | null = null): Pt => ({ at: t(iso), lat, lng, accuracy: 10, episodeId });

const s2: Pt[] = [
  p("2026-12-17T18:47:00+05:30", 9.92503, 78.09587),
  p("2026-12-17T18:48:00+05:30", 9.92556, 78.09619), // 69 m travel, on time
  p("2026-12-17T19:21:00+05:30", 9.94536, 78.09698), // 33 min gap before, 61 min after: alone
  ...Array.from({ length: 10 }, (_, i) => p(new Date(+new Date("2026-12-17T20:22:00+05:30") + i * 10 * 60_000).toISOString(), 9.9452, 78.0968, "ep1")), // stationary block
  p("2026-12-17T22:41:00+05:30", 9.94518, 78.09695), // 34 min gap before: alone
  p("2026-12-18T10:26:00+05:30", 9.92625, 78.09625), // overnight gap: alone, next day
];
const s1: Pt[] = [p("2026-12-17T16:04:00+05:30", 9.9, 78.1, "e0"), p("2026-12-17T16:05:00+05:30", 9.9, 78.1, "e0"), p("2026-12-17T16:06:00+05:30", 9.9, 78.1, "e0")];

test("a recorded point alone between GPS gaps is returned (gets a dot); points on a drawn line or in a stationary place are not", () => {
  const lone = undrawnPoints(s2, GAP_MS, false).map((x) => x.at);
  assert.deepEqual(lone, [s2[2]!.at, s2[13]!.at, s2[14]!.at]);
  assert.deepEqual(undrawnPoints(s1, GAP_MS, false), []); // all three are one stationary place (own marker)
});

test("gaps are never bridged: no drawn run joins points across a gap > 30 min, nor two sessions", () => {
  for (const seg of segmentsOf(s2, GAP_MS)) for (const run of splitRuns(seg, () => "#000", false))
    for (let i = 1; i < run.pts.length; i++) assert.ok(+new Date(run.pts[i]!.at) - +new Date(run.pts[i - 1]!.at) <= GAP_MS);
  // Each session is its own group set; a group never holds points of another session.
  const sessions = [{ id: "S1", person: { id: "v", type: "VENDOR", name: "Vendor" }, number: 1, startedAt: s1[0]!.at, pts: s1 }, { id: "S2", person: { id: "v", type: "VENDOR", name: "Vendor" }, number: 2, startedAt: s2[0]!.at, pts: s2 }];
  const groups = routeGroups(sessions as never[], (s: { pts: Pt[] }) => s.pts, ALL);
  assert.deepEqual(groups.map((g) => `${g.sessionId}|${g.day}|${g.points.length}`), ["S1|2026-12-17|3", "S2|2026-12-17|14", "S2|2026-12-18|1"]);
});

test("road view: matched pairs are drawn as road (no dot); unmatched chords are hidden, so their recorded points get a dot", () => {
  const seg: RoadSeg = { fromAt: s2[0]!.at, toAt: s2[1]!.at, kind: "ROAD", roadM: 300, path: [[9.92503, 78.0958], [9.9253, 78.0960], [9.92556, 78.0962]] };
  const drawn = withRoadPath(s2, [seg]) as Pt[];
  const lone = undrawnPoints(drawn, GAP_MS, true);
  assert.ok(lone.every((x) => !x.estimated));
  assert.ok(!lone.some((x) => x.at === s2[0]!.at || x.at === s2[1]!.at)); // the road leg carries them
  assert.ok(lone.some((x) => x.at === s2[14]!.at)); // next-morning point still visible
});

test("empty input", () => assert.deepEqual(undrawnPoints([], GAP_MS, true), []));

import { routeEntry } from "@/lib/route-replay";
test("Loaded Routes row carries the accepted point count it is given; older callers show none", () => {
  const base = { id: "k", groupKey: "k", sessionId: "S2", dayKey: "2026-12-17", personName: "Vendor", sessionLabel: "Session 2", status: "ENDED" as const, durationMs: 1, routeType: "Cleaned GPS" as const, color: "#111", dashed: false, mode: "CLEANED" as const, travelM: 69, travelApproximate: false, road: null, points: s2.slice(0, 14), startAt: null, endAt: null };
  assert.equal(routeEntry({ ...base, pointCount: 14 }).pointCount, 14);
  assert.equal(routeEntry(base).pointCount, undefined);
});
