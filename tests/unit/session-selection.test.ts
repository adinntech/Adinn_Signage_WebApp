import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { loadRoads, roadKey, type RoadAnswer } from "@/lib/road-scope";
import { withRoadPath, splitRuns, segmentsOf, GAP_MS } from "@/lib/tracking-playback";
import {
  advanceQueue, liveQueryFilters, ALL, assignColors, cancelQueue, dayOptions, EMPTY_SELECTION, EVERYONE, GROUP_COLORS, groupKeysOldestFirst, normalizeSelection, peopleOf,
  personKeyOf, personOptions, queuePerson, queueValid, routeGroups, scopedSessions, sessionOfGroup, sessionOptions, startQueue, type SelSession,
} from "@/lib/session-selection";

/* Fixture: Karthi (in-house, 2 sessions), Anand (in-house, 1 session), two vendor employees of ONE company both named "Ravi". */
type S = SelSession & { pts: { at: string; lat: number; lng: number }[] };
const pt = (at: string, lat = 10, lng = 78) => ({ at, lat, lng });
const karthi = { id: "u-karthi", name: "Karthi", type: "IN_HOUSE" as const };
const anand = { id: "u-anand", name: "Anand", type: "IN_HOUSE" as const };
const ravi1 = { id: "u-ravi-0001", name: "Ravi", type: "VENDOR" as const, vendorName: "GP Ent" };
const ravi2 = { id: "u-ravi-0002", name: "Ravi", type: "VENDOR" as const, vendorName: "GP Ent" };
const S1: S = { id: "s-k1", number: 1, person: karthi, startedAt: "2026-12-12T04:00:00Z", pts: [pt("2026-12-12T04:00:00Z"), pt("2026-12-12T04:10:00Z", 10.01)] };
// Karthi session 2 crosses IST midnight: 23:50 IST (12 Dec) -> 00:10 IST (13 Dec).
const S2: S = { id: "s-k2", number: 2, person: karthi, startedAt: "2026-12-12T18:00:00Z", pts: [pt("2026-12-12T18:00:00Z"), pt("2026-12-12T18:20:00Z", 10.02), pt("2026-12-12T18:40:00Z", 10.03)] };
const S3: S = { id: "s-a1", number: 1, person: anand, startedAt: "2026-12-14T05:00:00Z", pts: [pt("2026-12-14T05:00:00Z"), pt("2026-12-14T05:15:00Z", 10.05)] };
const S4: S = { id: "s-r1", number: 1, person: ravi1, startedAt: "2026-12-13T05:00:00Z", pts: [pt("2026-12-13T05:00:00Z")] };
const S5: S = { id: "s-r2", number: 1, person: ravi2, startedAt: "2026-12-13T06:00:00Z", pts: [pt("2026-12-13T06:00:00Z")] };
const ALLS = [S1, S2, S3, S4, S5];
const pointsOf = (s: S) => s.pts;

test("Name options: one per person id (never by name); same-named vendor employees stay two people and are told apart", () => {
  const o = personOptions(ALLS);
  assert.equal(o.length, 4);
  const ravis = o.filter((x) => x.name === "Ravi");
  assert.equal(ravis.length, 2);
  assert.notEqual(ravis[0]!.label, ravis[1]!.label);
  assert.ok(ravis.every((r) => r.label.includes("Vendor")));
  assert.deepEqual(new Set(o.map((x) => x.key)), new Set(["IN_HOUSE:u-karthi", "IN_HOUSE:u-anand", "VENDOR:u-ravi-0001", "VENDOR:u-ravi-0002"]));
});

test("Sessions: only the chosen person's (server numbers kept); Everyone = person-qualified, two 'Session 1' never merged", () => {
  assert.deepEqual(sessionOptions(ALLS, personKeyOf(karthi)).map((x) => [x.id, x.label]), [["s-k1", "Session 1"], ["s-k2", "Session 2"]]);
  assert.deepEqual(sessionOptions(ALLS, personKeyOf(anand)).map((x) => x.id), ["s-a1"]);
  const every = sessionOptions(ALLS, EVERYONE);
  assert.equal(every.length, 5);
  assert.ok(every.some((x) => x.label === "Anand — Session 1") && every.some((x) => x.label === "Karthi — Session 1"));
  assert.equal(new Set(every.map((x) => x.id)).size, 5);
});

test("scope: a chosen person excludes everyone else; a session id of another person never matches", () => {
  assert.deepEqual(scopedSessions(ALLS, { person: personKeyOf(karthi), session: ALL }).map((s) => s.id), ["s-k1", "s-k2"]);
  assert.deepEqual(scopedSessions(ALLS, { person: personKeyOf(anand), session: "s-k1" }), []);
  assert.deepEqual(peopleOf(scopedSessions(ALLS, EMPTY_SELECTION)).length, 4);
});

test("Days: IST, END-point rule; a cross-midnight session offers both days; options follow the person / session", () => {
  assert.deepEqual(dayOptions([S2], pointsOf).map((d) => d.key), ["2026-12-12", "2026-12-13"]);
  assert.deepEqual(dayOptions([S2], pointsOf).map((d) => d.label), ["12 Dec 2026", "13 Dec 2026"]);
  assert.deepEqual(dayOptions(scopedSessions(ALLS, { person: personKeyOf(anand), session: ALL }), pointsOf).map((d) => d.key), ["2026-12-14"]);
});

test("invalid values reset safely: gone person -> Everyone, other person's session -> All sessions, empty day -> All days", () => {
  assert.deepEqual(normalizeSelection({ person: "IN_HOUSE:u-gone", session: "s-k1", day: "2026-12-12" }, ALLS, pointsOf), { person: EVERYONE, session: "s-k1", day: "2026-12-12" });
  assert.deepEqual(normalizeSelection({ person: personKeyOf(anand), session: "s-k1", day: ALL }, ALLS, pointsOf), { person: personKeyOf(anand), session: ALL, day: ALL });
  assert.deepEqual(normalizeSelection({ person: personKeyOf(anand), session: ALL, day: "2026-12-12" }, ALLS, pointsOf), { person: personKeyOf(anand), session: ALL, day: ALL });
  const ok = { person: personKeyOf(karthi), session: "s-k2", day: "2026-12-13" };
  assert.equal(normalizeSelection(ok, ALLS, pointsOf), ok); // unchanged object: no re-render loop
});

test("route groups: person | session | IST day; a cross-midnight segment belongs only to its END day", () => {
  const all = routeGroups([S2], pointsOf, ALL);
  assert.deepEqual(all.map((g) => g.day), ["2026-12-12", "2026-12-13"]);
  assert.equal(sessionOfGroup(all[0]!.key), "s-k2");
  assert.deepEqual(all[0]!.points.map((p) => p.at), ["2026-12-12T18:00:00Z", "2026-12-12T18:20:00Z"]); // 23:30 -> 23:50 IST
  assert.deepEqual(all[1]!.points.map((p) => p.at), ["2026-12-12T18:20:00Z", "2026-12-12T18:40:00Z"]); // 23:50 -> 00:10 IST: only on 13 Dec, from its real start sample
  assert.deepEqual(all.map((g) => g.lastOfSession), [false, true]);
  assert.deepEqual(routeGroups([S2], pointsOf, "2026-12-13").map((g) => g.day), ["2026-12-13"]);
  assert.deepEqual(routeGroups([S1, S3], pointsOf, "2026-12-14").map((g) => g.sessionId), ["s-a1"]); // one person + all sessions + one day
});

test("colours: distinct, deterministic, and appending a person / day never recolours an existing group", () => {
  const keys = groupKeysOldestFirst(ALLS, pointsOf);
  const a = assignColors(new Map(), keys), b = assignColors(new Map(), [...keys]);
  assert.deepEqual([...a.entries()], [...b.entries()]);
  assert.equal(new Set([...a.values()].map((v) => `${v.color}|${v.dashed}`)).size, keys.length);
  const fewer = assignColors(new Map(), groupKeysOldestFirst([S1, S2], pointsOf));
  for (const [k, v] of fewer) assert.deepEqual(a.get(k), v, `${k} kept its colour when more people were added`);
  const many = assignColors(new Map(), Array.from({ length: GROUP_COLORS.length * 2 + 3 }, (_, i) => `k${i}`));
  assert.equal(new Set([...many.values()].slice(0, GROUP_COLORS.length * 2).map((v) => `${v.color}|${v.dashed}`)).size, GROUP_COLORS.length * 2); // solid + dashed before any repeat
  assert.ok([...a.values()].every((v) => GROUP_COLORS.includes(v.color)));
});

test("queue: one confirmation per person, skip / late answer / cancel / changed selection", () => {
  const people = peopleOf(ALLS);
  let q = startQueue(1, "scope-A", people);
  assert.equal(queuePerson(q), people[0]);
  q = advanceQueue(q, 1, people[0]!, "LOADED");
  assert.equal(queuePerson(q), people[1]); // never auto-approved: waits on the next person
  assert.equal(advanceQueue(q, 1, people[0]!, "LOADED"), q); // late duplicate answer for the previous person: ignored
  assert.equal(advanceQueue(q, 99, people[1]!, "LOADED"), q); // answer of an older queue: ignored
  q = advanceQueue(q, 1, people[1]!, "SKIPPED");
  q = cancelQueue(q);
  assert.equal(queuePerson(q), null);
  assert.equal(advanceQueue(q, 1, people[2]!, "LOADED"), q); // nothing after cancel
  assert.deepEqual(q!.outcomes, { [people[0]!]: "LOADED", [people[1]!]: "SKIPPED" }); // completed results stay
  assert.equal(queueValid(q, "scope-B"), false);
  assert.equal(startQueue(2, "s", []), null);
  assert.equal(queuePerson(startQueue(3, "s", [people[2]!])), people[2]); // a single remaining person is still asked first
});

test("person-by-person loading requests only that person's sessions; skip requests nothing; results accumulate", async () => {
  const qc = new QueryClient(); const calls: string[] = [];
  const f = async (id: string, day: string | null): Promise<RoadAnswer> => { calls.push(`${id}|${day ?? "ALL"}`); return { sessionId: id, day, enabled: true, segments: [], gaps: [] }; };
  const day = "2026-12-12";
  const karthiIds = scopedSessions(ALLS, { person: personKeyOf(karthi), session: ALL }).map((s) => s.id);
  await loadRoads(qc, "p", karthiIds, day, f); // Karthi confirmed
  // Anand skipped: no call. Ravi confirmed:
  await loadRoads(qc, "p", ["s-r1"], day, f);
  assert.deepEqual(calls, ["s-k1|2026-12-12", "s-k2|2026-12-12", "s-r1|2026-12-12"]);
  for (const id of ["s-k1", "s-k2", "s-r1"]) assert.ok(qc.getQueryData(roadKey("p", id, day)), `${id} still loaded`);
  assert.equal(qc.getQueryData(roadKey("p", "s-a1", day)), undefined);
  await loadRoads(qc, "p", karthiIds, day, f); // same scope again: reused, no request
  assert.equal(calls.length, 3);
  qc.clear();
});

test("drawing after the redesign: road vertices from accepted geometry only, gaps and hidden chords stay open", () => {
  const p = [pt("2026-12-12T04:00:00Z", 10, 78), pt("2026-12-12T04:10:00Z", 10.01, 78), pt("2026-12-12T05:00:00Z", 10.02, 78)];
  const drawn = withRoadPath(p, [
    { fromAt: p[0]!.at, toAt: p[1]!.at, kind: "ROAD", roadM: 1200, path: [[10.0001, 78.0001], [10.005, 78.002], [10.0099, 78.0001]] },
    { fromAt: p[1]!.at, toAt: p[2]!.at, kind: "UNRESOLVED", roadM: null, path: null },
  ]);
  const runs = segmentsOf(drawn, GAP_MS);
  assert.equal(runs.length, 2); // 50 min gap: never joined
  const lines = runs.flatMap((r) => splitRuns(r as (typeof r[number] & { sampled?: boolean; break?: boolean })[], () => "#F97316", true));
  assert.ok(lines.every((l) => !l.sampled));
  assert.ok(lines[0]!.pts.every((x) => (x as { estimated?: boolean }).estimated)); // no raw GPS endpoint inserted into the road line
});

test("Live Track asks for ACTIVE sessions with the person only: session / date / status / type filters never travel", () => {
  assert.deepEqual(liveQueryFilters(EVERYONE), { status: "ACTIVE" });
  assert.deepEqual(liveQueryFilters(EVERYONE, null), { status: "ACTIVE" });
  assert.deepEqual(liveQueryFilters("IN_HOUSE:507f1f77bcf86cd799439011"), { status: "ACTIVE", personId: "507f1f77bcf86cd799439011" });
  assert.deepEqual(liveQueryFilters("VENDOR:abc"), { status: "ACTIVE", personId: "abc" }); // one vendor login, never the company
  assert.deepEqual(liveQueryFilters(EVERYONE, "507f1f77bcf86cd799439012"), { status: "ACTIVE", personId: "507f1f77bcf86cd799439012" }); // page person filter still Everyone in the view
  assert.deepEqual(liveQueryFilters("IN_HOUSE:aaa", "bbb"), { status: "ACTIVE", personId: "aaa" }); // the view's person wins
  const keys = Object.keys(liveQueryFilters("IN_HOUSE:aaa"));
  for (const bad of ["from", "to", "type", "page", "limit", "session", "day"]) assert.ok(!keys.includes(bad));
});

import { sessionsOfPerson, EVERYONE as EVERY, ALL as ALLSEL, normalizeSelection as norm, personKeyOf as pk } from "@/lib/session-selection";
test("Session dropdown options do not shrink when a session is selected; person filter narrows them; stale selection falls back", () => {
  const mk = (id: string, pid: string, name: string) => ({ id, person: { id: pid, name, type: "VENDOR" as const, vendorName: null } });
  const list = [mk("s1", "p1", "PRANATHI"), mk("s2", "p2", "Deva"), mk("s3", "p2", "Deva")];
  const ids = (sel: { person: string }) => sessionsOfPerson(list as never, sel).map((s) => s.id);
  assert.deepEqual(ids({ person: EVERY }), ["s1", "s2", "s3"]); // independent of which session is selected
  assert.deepEqual(ids({ person: pk(list[1]!.person) }), ["s2", "s3"]); // two sessions of one person stay separate
  assert.deepEqual(ids({ person: pk(list[0]!.person) }), ["s1"]);
  // selecting one session keeps the person at Everyone, so the others stay selectable
  const sel = norm({ person: EVERY, session: "s1", day: ALLSEL }, list as never, () => []);
  assert.equal(sel.session, "s1");
  assert.deepEqual(ids(sel), ["s1", "s2", "s3"]);
  // a stale session id (gone from the list) falls back to All
  assert.equal(norm({ person: EVERY, session: "gone", day: ALLSEL }, list as never, () => []).session, ALLSEL);
});
