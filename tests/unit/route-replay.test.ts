import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ARROW_FIRST_PX, ARROW_REPEAT_PX, buildReplayModel, dateRangeLabel, durationHms, endpointsOf, lineIcons, loadedRow, loadedTotals, positionAt,
  REPLAY_MAX_MS, REPLAY_MIN_MS, replayDurationMs,
} from "@/lib/route-replay";
import { haversineM, withRoadPath, type RoadSeg } from "@/lib/tracking-playback";
import { routeGroups, type SelSession } from "@/lib/session-selection";

const T0 = Date.UTC(2026, 11, 12, 4, 0, 0);
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const pt = (min: number, lat: number, lng = 78) => ({ at: at(min), lat, lng });
const road = (a: number, b: number, path: [number, number][]): RoadSeg => ({ fromAt: at(a), toAt: at(b), kind: "ROAD", roadM: 1, path });
const unresolved = (a: number, b: number): RoadSeg => ({ fromAt: at(a), toAt: at(b), kind: "UNRESOLVED", roadM: null, path: null });
const stationary = (a: number, b: number): RoadSeg => ({ fromAt: at(a), toAt: at(b), kind: "STATIONARY", roadM: null, path: null });
const len = (path: [number, number][]) => path.slice(1).reduce((n, p, i) => n + haversineM({ lat: path[i]![0], lng: path[i]![1] }, { lat: p[0], lng: p[1] }), 0);
const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }, m = 1) => assert.ok(haversineM(a, b) <= m, `${JSON.stringify(a)} is ${haversineM(a, b).toFixed(1)} m from ${JSON.stringify(b)}`);

const LEG1: [number, number][] = [[10, 78], [10.004, 78.001], [10.01, 78]];
const LEG2: [number, number][] = [[10.01, 78], [10.015, 78.002], [10.02, 78]];

/** Three recorded points `t` minutes apart with two matched, joined road legs. */
const route = (t0: number, t1: number, t2: number) => withRoadPath([pt(t0, 10), pt(t1, 10.01), pt(t2, 10.02)], [road(t0, t1, LEG1), road(t1, t2, LEG2)]);

test("replay starts at the first loaded road point and ends at the last; progress is metres along the road lines", () => {
  const m = buildReplayModel([{ color: "#2563EB", points: route(0, 10, 20) }]);
  assert.equal(m.runs.length, 1); // two legs that meet = one continuous line
  assert.ok(Math.abs(m.totalM - (len(LEG1) + len(LEG2))) < 1);
  near(positionAt(m, 0)!, { lat: 10, lng: 78 });
  near(positionAt(m, m.totalM)!, { lat: 10.02, lng: 78 });
  near(positionAt(m, len(LEG1))!, { lat: 10.01, lng: 78 }); // the junction vertex is passed, not skipped
  assert.equal(positionAt(m, -50)!.lat, positionAt(m, 0)!.lat); // clamped
  assert.deepEqual(endpointsOf(m)!.start, { lat: 10, lng: 78 });
  assert.deepEqual(endpointsOf(m)!.end, { lat: 10.02, lng: 78 });
});

test("route-only: recorded time never enters the animation (10-min samples, 1-min samples, 29-min samples give the same replay)", () => {
  const a = buildReplayModel([{ color: "#f00", points: route(0, 10, 20) }]);
  const b = buildReplayModel([{ color: "#f00", points: route(0, 1, 2) }]);
  const c = buildReplayModel([{ color: "#f00", points: route(0, 29, 58) }]);
  assert.equal(a.totalM, b.totalM); assert.equal(a.totalM, c.totalM);
  assert.deepEqual(a.runs.map((r) => r.cum), b.runs.map((r) => r.cum));
  assert.equal(replayDurationMs(a.totalM), replayDurationMs(b.totalM)); // the animation length depends on the route length only
  assert.ok(!JSON.stringify(a).includes("2026-12")); // no timestamp is stored in the model
});

test("stationary waiting adds no distance and no pause (an idle pair is not part of the replay)", () => {
  const pts = withRoadPath([pt(0, 10), pt(10, 10.01), pt(20, 10.01), pt(30, 10.02)], [road(0, 10, LEG1), stationary(10, 20), road(20, 30, LEG2)]);
  const m = buildReplayModel([{ color: "#f00", points: pts }]);
  assert.ok(Math.abs(m.totalM - (len(LEG1) + len(LEG2))) < 1);
  assert.equal(m.runs.length, 2); // the idle pair breaks the line: nothing drawn, nothing animated
});

test("GPS gap: never a connector; the marker continues at the next solid line at zero distance", () => {
  const pts = withRoadPath([pt(0, 10), pt(10, 10.01), pt(70, 10.5), pt(80, 10.51)], [road(0, 10, LEG1), road(70, 80, [[10.5, 78], [10.505, 78.001], [10.51, 78]])]);
  const m = buildReplayModel([{ color: "#f00", points: pts }]);
  assert.equal(m.runs.length, 2);
  const leg3 = len([[10.5, 78], [10.505, 78.001], [10.51, 78]]);
  assert.ok(Math.abs(m.totalM - (len(LEG1) + leg3)) < 1); // the ~55 km straight line across the 60-min gap is not counted
  near(positionAt(m, len(LEG1))!, { lat: 10.01, lng: 78 });
  near(positionAt(m, len(LEG1) + 1)!, { lat: 10.5, lng: 78 }, 3); // 1 m later it is already at the start of the next line
});

test("unmatched intervals: a sampled chord is hidden, not animated; the roads on either side are never joined", () => {
  const pts = withRoadPath([pt(0, 10), pt(10, 10.01), pt(20, 10.02), pt(30, 10.03)], [road(0, 10, LEG1), unresolved(10, 20), road(20, 30, [[10.02, 78], [10.025, 78.001], [10.03, 78]])]);
  const m = buildReplayModel([{ color: "#f00", points: pts }]);
  assert.equal(m.runs.length, 2);
  assert.ok(m.totalM < len(LEG1) + len([[10.02, 78], [10.025, 78.001], [10.03, 78]]) + 1);
  const second = m.runs[1]!;
  near(second.pts[0]!, { lat: 10.02, lng: 78 });
  assert.equal(buildReplayModel([{ color: "#f00", points: withRoadPath([pt(0, 10), pt(10, 10.01)], []) }]).runs.length, 0); // nothing loaded = nothing to replay
});

test("direction: the replay and the arrows follow recorded order, so the same road travelled back is the opposite direction", () => {
  const fwd = buildReplayModel([{ color: "#f00", points: withRoadPath([pt(0, 10), pt(10, 10.01)], [road(0, 10, LEG1)]) }]);
  const back = buildReplayModel([{ color: "#f00", points: withRoadPath([pt(0, 10.01), pt(10, 10)], [road(0, 10, [...LEG1].reverse())]) }]);
  near(positionAt(fwd, 0)!, positionAt(back, back.totalM)!);
  near(positionAt(fwd, fwd.totalM)!, positionAt(back, 0)!);
  assert.deepEqual(back.runs[0]!.pts, [...fwd.runs[0]!.pts].reverse());
  assert.ok(Math.abs(fwd.totalM - back.totalM) < 1);
});

test("curves, turns and a U-turn are kept vertex by vertex (no straightening, no skipped turn)", () => {
  const U: [number, number][] = [[10, 78], [10.01, 78], [10.0099, 78.0002], [10.0001, 78.0002]]; // out, turn, back on the parallel lane
  const m = buildReplayModel([{ color: "#f00", points: withRoadPath([pt(0, 10), pt(10, 10.0001, 78.0002)], [road(0, 10, U)]) }]);
  assert.equal(m.runs[0]!.pts.length, 4);
  assert.ok(m.totalM > haversineM({ lat: 10, lng: 78 }, { lat: 10.0001, lng: 78.0002 }) * 10); // far longer than the straight line between the endpoints
  const apex = len(U.slice(0, 2));
  near(positionAt(m, apex)!, { lat: 10.01, lng: 78 });
  assert.ok(positionAt(m, apex + 40)!.lat < 10.01); // already heading back
});

test("direction arrows: only on solid matched lines, white, every fixed number of screen pixels; dashed variants and unmatched lines keep the dash", () => {
  const arrow = lineIcons({ dashed: false, arrows: true, faded: false, arrowPath: 1 });
  assert.equal(arrow.length, 1);
  assert.equal(arrow[0]!.icon.path, 1);
  assert.equal(arrow[0]!.icon.fillColor, "#FFFFFF");
  assert.equal(arrow[0]!.repeat, `${ARROW_REPEAT_PX}px`);
  assert.equal(arrow[0]!.offset, `${ARROW_FIRST_PX}px`);
  assert.ok(ARROW_REPEAT_PX >= 80); // not at every vertex: spacing is in pixels, the same at every zoom
  assert.equal(lineIcons({ dashed: true, arrows: false, faded: false, arrowPath: 1 }).length, 1); // unmatched chord: dash only, no arrow
  const both = lineIcons({ dashed: true, arrows: true, faded: false, arrowPath: 1 });
  assert.deepEqual(both.map((i) => i.repeat), ["12px", `${ARROW_REPEAT_PX}px`]);
  assert.deepEqual(lineIcons({ dashed: false, arrows: false, faded: false, arrowPath: 1 }), []);
  assert.ok((lineIcons({ dashed: false, arrows: true, faded: true, arrowPath: 1 })[0]!.icon.fillOpacity as number) < 1);
});

test("replay length: about 1 s per km, never under 4 s or over 25 s, independent of elapsed time", () => {
  assert.equal(replayDurationMs(0), REPLAY_MIN_MS);
  assert.equal(replayDurationMs(800), REPLAY_MIN_MS);
  assert.equal(replayDurationMs(10_000), 10_000);
  assert.equal(replayDurationMs(72_300), 25_000);
  assert.equal(replayDurationMs(900_000), REPLAY_MAX_MS);
  assert.equal(replayDurationMs(-5), REPLAY_MIN_MS);
});

test("labels: session time never wraps past 24 h; date ranges follow the IST day keys", () => {
  assert.equal(durationHms(4 * 3600_000 + 15 * 60_000), "04:15:00");
  assert.equal(durationHms(30 * 3600_000), "30:00:00");
  assert.equal(durationHms(244 * 3600_000 + 49 * 60_000 + 48_000), "244:49:48");
  assert.equal(durationHms(-5), "00:00:00");
  assert.equal(dateRangeLabel(["2026-12-23"]), "23 Dec 2026");
  assert.equal(dateRangeLabel(["2026-12-24", "2026-12-23", "2026-12-23"]), "23–24 Dec 2026");
  assert.equal(dateRangeLabel(["2026-12-01", "2026-12-02"]), "01–02 Dec 2026");
  assert.equal(dateRangeLabel(["2026-11-30", "2026-12-01"]), "30 Nov – 01 Dec 2026");
  assert.equal(dateRangeLabel(["2026-12-31", "2027-01-02"]), "31 Dec 2026 – 02 Jan 2027");
});

/* ------------------------------------------------ Loaded Routes rows ------------------------------------------------ */

type S = SelSession & { drawn: ReturnType<typeof route> };
const karthi = { id: "u-k", name: "Karthi", type: "IN_HOUSE" as const };
// One session across IST midnight: 23:30 -> 23:50 (12 Dec) and 23:50 -> 00:10 (13 Dec).  04:00Z = 09:30 IST, so shift by 14 h.
const base = 14 * 60;
const night = withRoadPath([pt(base, 10), pt(base + 20, 10.01), pt(base + 40, 10.02)], [road(base, base + 20, LEG1), road(base + 20, base + 40, LEG2)]);
const sess: S = { id: "s1", number: 1, person: karthi, startedAt: at(base), drawn: night };

test("one session on two dates = ONE row; the replay runs both days in order, in each day's colour, without a pause or a restart at midnight", () => {
  const groups = routeGroups([sess], (s) => s.drawn, "");
  assert.equal(groups.length, 2);
  const colors = ["#2563EB", "#0D9488"];
  const row = loadedRow({ sessionId: "s1", personName: "Karthi", sessionLabel: "Session 1", status: "ENDED", durationMs: 4 * 3600_000 + 15 * 60_000, travelM: 72_300, travelApproximate: false,
    groups: groups.map((g, i) => ({ key: g.key, day: g.day, color: colors[i]!, dashed: false, points: g.points })), road: { metres: len(LEG1) + len(LEG2), roadPairs: 2, movingPairs: 2, complete: true }, dayFiltered: false });
  assert.equal(row.dates.length, 2);
  assert.deepEqual(row.dates.map((d) => [d.key, d.color]), [["2026-12-12", "#2563EB"], ["2026-12-13", "#0D9488"]]);
  assert.equal(row.dateText, "12–13 Dec 2026");
  assert.equal(row.model.runs.length, 2);
  assert.deepEqual(row.model.runs.map((r) => r.color), ["#2563EB", "#0D9488"]);
  assert.ok(Math.abs(row.model.totalM - (len(LEG1) + len(LEG2))) < 1); // continuous: day 2 starts where day 1 ended, nothing added or repeated
  const boundary = row.model.runs[1]!.startM;
  near(positionAt(row.model, boundary - 0.5)!, positionAt(row.model, boundary + 0.5)!, 2);
  assert.equal(positionAt(row.model, boundary - 5)!.color, "#2563EB");
  assert.equal(positionAt(row.model, boundary + 5)!.color, "#0D9488");
  assert.equal(row.playable, true);
  assert.equal(row.roadNote, `Road estimate ${((len(LEG1) + len(LEG2)) / 1000).toFixed(1)} km`);
  assert.equal(row.partial, false);
  assert.equal(row.durationMs, 15_300_000); // session time = the recorded session, untouched by the replay model
});

test("partial road coverage is stated (never presented as the whole travel); full-session time is flagged when a day is chosen", () => {
  const groups = routeGroups([sess], (s) => s.drawn, "2026-12-12");
  const row = loadedRow({ sessionId: "s1", personName: "Karthi", sessionLabel: "Session 1", status: "ACTIVE", durationMs: 99 * 3600_000, travelM: 15_000, travelApproximate: true,
    groups: groups.map((g) => ({ key: g.key, day: g.day, color: "#F97316", dashed: false, points: g.points })), road: { metres: 12_100, roadPairs: 3, movingPairs: 8, complete: false }, dayFiltered: true });
  assert.equal(row.partial, true);
  assert.equal(row.roadNote, "Road matched 12.1 km · Partial");
  assert.equal(row.travelM, 15_000); // the existing GPS-derived metric stays the primary figure
  assert.equal(row.travelApproximate, true);
  assert.equal(row.fullSessionNote, true);
  assert.equal(row.status, "ACTIVE");
  assert.equal(durationHms(row.durationMs), "99:00:00");
});

test("zero-match and no-data rows: loaded but nothing to replay; Start has no geometry", () => {
  const none = loadedRow({ sessionId: "s2", personName: "Anand", sessionLabel: "Session 1", status: "ENDED", durationMs: 1000, travelM: 0, travelApproximate: false,
    groups: [{ key: "k", day: "2026-12-12", color: "#f00", dashed: false, points: withRoadPath([pt(0, 10), pt(10, 10.01)], [unresolved(0, 10)]) }], road: { metres: 0, roadPairs: 0, movingPairs: 1, complete: false }, dayFiltered: false });
  assert.equal(none.playable, false);
  assert.equal(none.endpoints, null);
  assert.equal(none.partial, true);
  assert.equal(positionAt(none.model, 0), null);
  const empty = loadedRow({ sessionId: "s3", personName: "X", sessionLabel: "Session 1", status: "ENDED", durationMs: 0, travelM: 0, travelApproximate: false, groups: [], road: null, dayFiltered: false });
  assert.equal(empty.dateText, "-"); assert.equal(empty.playable, false); assert.equal(empty.roadNote, null);
});

test("totals add every session once: a session on several dates is one row, so its time is not doubled", () => {
  const row = (id: string, travelM: number, durationMs: number) => loadedRow({ sessionId: id, personName: id, sessionLabel: "Session 1", status: "ENDED", durationMs, travelM, travelApproximate: false,
    groups: routeGroups([sess], (s) => s.drawn, "").map((g, i) => ({ key: `${id}${i}`, day: g.day, color: "#f00", dashed: false, points: g.points })), road: null, dayFiltered: false });
  const t = loadedTotals([row("a", 72_300, 15_300_000), row("b", 64_100, 17_100_000), row("c", 50_000, 12_600_000)]);
  assert.equal(t.travelM, 186_400);
  assert.equal(durationHms(t.durationMs), "12:30:00");
  assert.equal(loadedTotals([]).durationMs, 0);
});

test("identity: each row keeps its own person, session and colours when several people are loaded", () => {
  const mk = (id: string, person: string, color: string) => loadedRow({ sessionId: id, personName: person, sessionLabel: "Session 1", status: "ENDED", durationMs: 1, travelM: 1, travelApproximate: false,
    groups: [{ key: `${person}|${id}|2026-12-12`, day: "2026-12-12", color, dashed: false, points: route(0, 10, 20) }], road: null, dayFiltered: false });
  const rows = [mk("s1", "Karthi", "#2563EB"), mk("s2", "Anand", "#F97316")];
  assert.deepEqual(rows.map((r) => [r.person, r.session, r.dates[0]!.color]), [["Karthi", "Session 1", "#2563EB"], ["Anand", "Session 1", "#F97316"]]);
  assert.notEqual(rows[0]!.id, rows[1]!.id);
  assert.deepEqual(rows[0]!.model.runs.map((r) => r.color), ["#2563EB"]);
  assert.deepEqual(rows[1]!.model.runs.map((r) => r.color), ["#F97316"]); // another person's route is never part of this row's replay
});

/* ------------------------------------------------ read-only guarantee (source level) ------------------------------------------------ */

test("playback is local and read-only: no request, no session / attendance / tracking API, no road loading in its source", () => {
  for (const f of ["components/project-tracking/loaded-routes.tsx", "lib/route-replay.ts"]) {
    const src = readFileSync(f, "utf8");
    for (const bad of ["fetch(", "api(", "api<", "apiBlob", "apiPage", "useMutation", "useQuery", "useRoadScope", "loadRoads", "/lifecycle", "/recce/", "complete-end", "force-end", "tracking/fixes", "device-fixes", "/sessions/"]) {
      assert.ok(!src.includes(bad), `${f} must not contain ${bad}`);
    }
  }
  const map = readFileSync("components/project-tracking/tracking-map.tsx", "utf8");
  assert.ok(!map.includes("fetch(") && !map.includes("useRoadScope")); // arrows / markers are drawing only
});

import { entryTotals, routeEntry } from "@/lib/route-replay";
test("entry totals: distance of every entry once, each session's time once (two days of one session)", () => {
  const t = entryTotals([
    { sessionId: "a", travelM: 1000, durationMs: 3_600_000 },
    { sessionId: "a", travelM: 2000, durationMs: 3_600_000 },
    { sessionId: "b", travelM: 500, durationMs: 1_800_000 },
  ]);
  assert.equal(t.travelM, 3500);
  assert.equal(t.durationMs, 5_400_000);
  assert.equal(t.sessions, 2);
});
test("routeEntry: cleaned entry is playable from its solid line and has no road note", () => {
  const p = (i: number, lat: number) => ({ at: new Date(Date.UTC(2026, 11, 14, 4, i * 10)).toISOString(), lat, lng: 78.1 });
  const e = routeEntry({ id: "k", groupKey: "k", sessionId: "s", dayKey: "2026-12-14", personName: "A", sessionLabel: "Session 1", status: "ENDED", durationMs: 1, routeType: "Cleaned GPS", color: "#111", dashed: false, mode: "CLEANED", travelM: 10, travelApproximate: false, road: null, points: [p(0, 9.9), p(1, 9.91), p(2, 9.92)], startAt: null, endAt: null });
  assert.equal(e.playable, true);
  assert.equal(e.roadNote, null);
  assert.equal(e.dateLabel, "14 Dec 2026");
});
