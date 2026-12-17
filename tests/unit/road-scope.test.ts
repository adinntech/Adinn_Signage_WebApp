import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { answersScope, loadRoads, planTotals, ROAD_MAX_SESSIONS, ROAD_READ_OPTIONS, roadKey, roadOutdated, type RoadAnswer, type RoadPlan } from "@/lib/road-scope";
import { allSampled, buildDays, dayColorOf, dayKeyIST, GAP_MS, roadScope, scopeCoverage, scopeRuns, segmentsOf, splitRuns, splitTracksByDay, withRoadPath } from "@/lib/tracking-playback";
import { segmentDetails } from "@/lib/tracking-segment";

/* ------------------------------------------------ loading rules (fake fetcher, real query cache) ------------------------------------------------ */

const P = "project";
const D1 = "2026-12-13", D2 = "2026-12-14";
const answer = (sessionId: string, day: string | null): RoadAnswer => ({ sessionId, day, enabled: true, segments: [], gaps: [] });
const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } }); // same defaults as app/providers.tsx
/** What a screen does with a scope: observe it, exactly with the options the hook uses. */
const observe = (qc: QueryClient, id: string, day: string | null, f: (id: string, day: string | null) => Promise<RoadAnswer>) => {
  const o = new QueryObserver<RoadAnswer>(qc, { ...ROAD_READ_OPTIONS, queryKey: roadKey(P, id, day), queryFn: () => f(id, day) });
  const stop = o.subscribe(() => {});
  return { data: () => o.getCurrentResult().data, error: () => o.getCurrentResult().isError, stop };
};
const counting = () => { const calls: string[] = []; return { calls, f: async (id: string, day: string | null) => { calls.push(`${id}|${day ?? "ALL"}`); return answer(id, day); } }; };

test("reading a scope never asks the server: mount, remount, day / filter / view change, polling invalidation, reconnect", async () => {
  const qc = client(); const { calls, f } = counting();
  qc.mount();
  for (let i = 0; i < 5; i++) for (const day of [D1, D2, null]) observe(qc, "a", day, f).stop();
  const o = observe(qc, "a", D1, f);
  await qc.invalidateQueries({ queryKey: ["recce-sessions"] }); // what Force End does
  await qc.refetchQueries({ queryKey: ["recce-sessions"] });
  assert.deepEqual(calls, []);
  assert.equal(o.data(), undefined);
  o.stop(); qc.unmount(); qc.clear();
});

test("explicit load asks once per session and day; the loaded scope is reused, a new day needs its own load", async () => {
  const qc = client(); const { calls, f } = counting();
  await loadRoads(qc, P, ["a", "b"], D1, f);
  await loadRoads(qc, P, ["a", "b"], D1, f);
  assert.deepEqual(calls, ["a|2026-12-13", "b|2026-12-13"]);
  const back = observe(qc, "a", D1, f), other = observe(qc, "a", D2, f), all = observe(qc, "a", null, f);
  assert.equal(back.data()?.day, D1);
  assert.equal(other.data(), undefined); // "Not loaded for this selection"
  assert.equal(all.data(), undefined);
  await loadRoads(qc, P, ["a"], D1, f, true); // "Load again" is the only way to ask again
  assert.equal(calls.length, 3);
  [back, other, all].forEach((x) => x.stop()); qc.clear();
});

test("a double click shares the running request; a load is limited to the overall-map limit", async () => {
  const qc = client(); const { calls, f } = counting();
  await Promise.all([loadRoads(qc, P, ["a"], D1, f), loadRoads(qc, P, ["a"], D1, f)]);
  assert.equal(calls.length, 1);
  await loadRoads(qc, P, Array.from({ length: 30 }, (_, i) => `s${i}`), null, f);
  assert.equal(calls.length, 1 + ROAD_MAX_SESSIONS);
  qc.clear();
});

test("rapid day switches: a late answer stays in its own scope and never reaches the active selection", async () => {
  const qc = client();
  const release: Record<string, () => void> = {};
  const f = (id: string, day: string | null) => new Promise<RoadAnswer>((r) => { release[day ?? "ALL"] = () => r(answer(id, day)); });
  const first = loadRoads(qc, P, ["a"], D1, f);
  const active = observe(qc, "a", D2, f); // the user is already on Day 2
  const second = loadRoads(qc, P, ["a"], D2, f);
  release[D2]!(); await second;
  release[D1]!(); await first; // the older request answers last
  assert.equal(active.data()?.day, D2);
  active.stop(); qc.clear();
});

test("an answer for another scope is refused; a failure is not retried and does not stop other sessions", async () => {
  const qc = client(); let calls = 0;
  const failed = await loadRoads(qc, P, ["old", "down", "ok"], D1, async (id, day) => { calls++; if (id === "down") throw new Error("503"); return id === "old" ? { ...answer(id, null) } : answer(id, day); });
  assert.equal(failed, 2);
  assert.equal(calls, 3);
  const f = counting().f;
  const old = observe(qc, "old", D1, f), ok = observe(qc, "ok", D1, f);
  assert.equal(old.data(), undefined); assert.equal(old.error(), true); assert.equal(ok.data()?.sessionId, "ok");
  assert.equal(answersScope({ sessionId: "a" }, "a", null), true); // older server, whole session
  assert.equal(answersScope({ sessionId: "a" }, "a", D1), false);
  old.stop(); ok.stop(); qc.clear();
});

test("request estimate: per-session limits add up, the daily remainder is shared, never multiplied by sessions", () => {
  const plan = (o: Partial<RoadPlan>): RoadPlan => ({ sessionId: "x", day: D1, enabled: true, eligible: 0, notBike: 0, stationary: 0, gaps: 0, windows: 0, buildCap: 10, capped: 0, remainingToday: 60, upperBound: 0, ...o });
  assert.equal(planTotals([plan({ windows: 15, capped: 10 }), plan({ windows: 4, capped: 4 })]).upperBound, 14);
  assert.equal(planTotals([plan({ windows: 15, capped: 10, remainingToday: 12 }), plan({ windows: 4, capped: 4, remainingToday: 12 })]).upperBound, 12);
  assert.equal(planTotals([]).upperBound, 0);
});

/* ------------------------------------------------ drawing and coverage ------------------------------------------------ */

const at = (ist: string) => new Date(`${ist}:00+05:30`).toISOString();
const pt = (ist: string, i: number) => ({ at: at(ist), lat: 9.9 + i * 0.005, lng: 78.1, accuracy: 10 });
type S = Parameters<typeof scopeCoverage>[0][number]["segments"][number] & { straightM: number };
const road = (a: { at: string; lat: number; lng: number }, b: { at: string; lat: number; lng: number }): S => ({ fromAt: a.at, toAt: b.at, kind: "ROAD", straightM: 500, roadM: 700, reason: null, attempted: true, path: [[a.lat, a.lng], [a.lat + 0.001, 78.101], [a.lat + 0.004, 78.101], [b.lat, b.lng]] });
const miss = (a: { at: string }, b: { at: string }, reason: string | null, attempted?: boolean): S => ({ fromAt: a.at, toAt: b.at, kind: "UNRESOLVED", straightM: 500, roadM: null, path: null, reason, ...(attempted === undefined ? {} : { attempted }) });

test("a road crossing IST midnight is drawn once, whole, on the day of its END point", () => {
  const pts = ["2026-12-13T23:50", "2026-12-14T00:10", "2026-12-14T00:20"].map(pt);
  const drawn = withRoadPath(pts, [road(pts[0]!, pts[1]!), road(pts[1]!, pts[2]!)]);
  const d1 = scopeRuns(drawn, D1).flat(), d2 = scopeRuns(drawn, D2).flat();
  assert.deepEqual(d1, []); // no piece of the crossing road on the earlier day (its first vertex belongs to the END day)
  assert.deepEqual(d2, drawn); // every road vertex, whole
  const days = buildDays([{ points: pts }]);
  const runs = splitRuns(drawn, dayColorOf(days, "#000"), true);
  assert.deepEqual(runs.map((r) => r.color), [days[1]!.color]);
  assert.deepEqual(splitTracksByDay([{ id: "a", label: "a", color: "#000", points: drawn }], days).map((t) => t.points.length), [drawn.length]);
  assert.equal(dayKeyIST(pts[0]!.at), D1);
});

test("no straight join across a hidden fallback, a GPS gap or sessions", () => {
  const pts = ["2026-12-14T09:00", "2026-12-14T09:10", "2026-12-14T09:20", "2026-12-14T09:30", "2026-12-14T10:30", "2026-12-14T10:40"].map(pt);
  const drawn = withRoadPath(pts, [road(pts[0]!, pts[1]!), miss(pts[1]!, pts[2]!, "SNAP_TOO_FAR", true), road(pts[2]!, pts[3]!), road(pts[4]!, pts[5]!)]);
  const lines = (hide: boolean) => segmentsOf(drawn, GAP_MS).flatMap((s) => splitRuns(s, () => "#000", hide));
  const ends = (hide: boolean) => lines(hide).map((l) => [pts.findIndex((p) => p.at === l.pts[0]!.at), pts.findIndex((p) => p.at === l.pts.at(-1)!.at), l.sampled]);
  assert.deepEqual(ends(true), [[0, 1, false], [2, 3, false], [4, 5, false]]);
  assert.deepEqual(ends(false), [[0, 1, false], [1, 2, true], [2, 3, false], [4, 5, false]]);
  assert.ok(drawn.filter((p) => p.estimated).every((p) => p.endAt)); // road vertices are never GPS samples
  // Before a load (and for an empty answer) every line is a sampled chord, never drawn like a road.
  for (const p of [allSampled(pts), withRoadPath(pts, [])]) assert.ok(segmentsOf(p, GAP_MS).flatMap((s) => splitRuns(s, () => "#000", false)).every((l) => l.sampled));
});

test("coverage: groups add up, gaps apart, off-day pairs not counted, unknown reasons stay unknown", () => {
  const p = ["2026-12-13T09:00", "2026-12-13T09:10", "2026-12-14T09:00", "2026-12-14T09:10", "2026-12-14T09:20", "2026-12-14T09:30", "2026-12-14T09:40", "2026-12-14T09:50", "2026-12-14T10:00"].map(pt);
  const segments = [miss(p[0]!, p[1]!, "NOT_REQUESTED", false), road(p[2]!, p[3]!), miss(p[3]!, p[4]!, "NOT_REQUESTED", false), miss(p[4]!, p[5]!, "DAILY_BUDGET", false), miss(p[5]!, p[6]!, "SERVICE_FAILED", false), miss(p[6]!, p[7]!, "SNAP_TOO_FAR", true), miss(p[7]!, p[8]!, null)];
  const c = scopeCoverage([{ segments, gaps: [{ fromAt: p[1]!.at, toAt: p[2]!.at }] }], D2);
  assert.deepEqual(c.notAttempted, { cap: 1, budget: 1, stopped: 1, noBasis: 0 }); // the Day 1 cap skip is not a failure of Day 2
  assert.deepEqual(c.failed, { SNAP_TOO_FAR: 1 });
  assert.equal(c.unknown, 1);
  assert.equal(c.gaps, 1);
  const sum = c.road + Object.values(c.notAttempted).reduce((a, b) => a + b, 0) + Object.values(c.failed).reduce((a, b) => a + b, 0) + c.unknown;
  assert.equal(sum, c.moving);
  assert.equal(c.moving, 6);
  assert.deepEqual(roadScope(segments, D2), { metres: 700, roadPairs: 1, movingPairs: 6, complete: false });
  assert.equal(scopeCoverage([], D2).percent, null); // nothing loaded is not 0 %
});

test("segment popup: a click on a road vertex resolves to its recorded pair and END day; an unsent pair says not attempted", () => {
  const pts = ["2026-12-13T23:50", "2026-12-14T00:10", "2026-12-14T00:20"].map(pt);
  const segments = [road(pts[0]!, pts[1]!), miss(pts[1]!, pts[2]!, "SERVICE_FAILED", false)];
  const drawn = withRoadPath(pts, segments), days = buildDays([{ points: pts }]);
  const d = segmentDetails({ at: drawn[1]!.at, points: pts, segments, person: "P", session: "S", days })!; // the popup resolves on the RECORDED points
  assert.deepEqual([d.from, d.to, d.date, d.type], [pts[0]!.at, pts[1]!.at, D2, "Estimated Road Route"]);
  assert.match(segmentDetails({ at: at("2026-12-14T00:15"), points: pts, segments, person: "P", session: "S", days })!.availability, /^Not attempted/);
});

test("new GPS points after a load only mark the result as outdated", () => {
  const p = ["2026-12-14T09:00", "2026-12-14T09:10", "2026-12-14T09:20"].map(pt);
  const r = { segments: [road(p[0]!, p[1]!)], gaps: [] };
  assert.equal(roadOutdated(p.slice(0, 2), p[0]!.at, r), false);
  assert.equal(roadOutdated(p, p[0]!.at, r), true);
  assert.equal(roadOutdated(p.slice(0, 1), p[0]!.at, { segments: [], gaps: [] }), false);
});
