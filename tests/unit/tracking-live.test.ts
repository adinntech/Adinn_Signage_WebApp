import { test } from "node:test";
import assert from "node:assert/strict";
import { applyGpsEvent, emptyLive, liveMetaOf, mergeLive, parseGpsEvent, pruneLive, referenceTime, screenOf, type LiveState } from "@/lib/tracking-live";
import { pickLocation } from "@/lib/gps-location";
import type { OverallSession } from "@/lib/api/recceSessions";

const P = "a".repeat(24), P2 = "b".repeat(24), S1 = "1".repeat(24), S2 = "2".repeat(24), S3 = "3".repeat(24), U1 = "u1", U2 = "u2";
const T = (min: number) => new Date(Date.UTC(2026, 11, 21, 10, min)).toISOString();

function session(id: string, person: string, o: Partial<OverallSession> = {}): OverallSession {
  return {
    id, number: 1, person: { id: person, name: person, type: "VENDOR", vendorName: null }, status: "ACTIVE", endKind: null, startedAt: T(0), endedAt: null,
    durationMs: 0, applicableMs: 0, start: null, end: null, distanceM: 0, acceptedPoints: 1, skippedPoints: 0, skippedBy: { invalid: 0, poorAccuracy: 0, duplicate: 0, jump: 0 },
    stationaryMs: 0, missingIntervals: [], manualPoints: [],
    points: [{ at: T(0), lat: 13, lng: 80, accuracy: 10, source: "START", legM: 0, quality: "PREFERRED", sync: "ON_TIME" }],
    lastLocation: { lat: 13, lng: 80, accuracy: 10, at: T(0), stale: false, live: true },
    tracking: { health: "TRACKING", lastFixAt: T(0), failure: null }, alerts: [], ...o,
  };
}
const ev = (o: Record<string, unknown> = {}) => ({
  v: 1, eventId: "e1", projectId: P, sessionIds: [S1], person: { id: U1 }, source: "PERIODIC", capturedAt: T(1), lat: 13.001, lng: 80.001, accuracy: 12,
  quality: "PREFERRED", sync: "ON_TIME", receivedAt: T(1), motionState: "MOVING", accuracyClass: "VALID", ...o,
});
/** Deep-freezes the REST data: any mutation by the merge throws in strict mode. */
function freeze<T>(x: T): T { if (x && typeof x === "object") { Object.values(x).forEach(freeze); Object.freeze(x); } return x; }
const apply = (state: LiveState, e: unknown, sessions: OverallSession[]) => applyGpsEvent(state, e, screenOf(sessions));

test("payload validation: a well-formed event is accepted, a device id is never carried", () => {
  const p = parseGpsEvent({ ...ev(), deviceId: "dev-1" });
  assert.ok(p);
  assert.equal(p.personId, U1);
  assert.equal("deviceId" in p, false);
  assert.equal(p.capturedMs, Date.parse(T(1)));
});
test("payload validation: broken shapes are ignored", () => {
  const bad = [null, "x", ev({ v: 2 }), ev({ eventId: "" }), ev({ projectId: "nope" }), ev({ sessionIds: [] }), ev({ sessionIds: ["x"] }), ev({ person: null }), ev({ person: { id: "" } }),
    ev({ source: "MANUAL" }), ev({ capturedAt: "not a date" }), ev({ capturedAt: null }), ev({ lat: 0, lng: 0 }), ev({ lat: 91 }), ev({ lng: -181 }), ev({ lat: "13" }),
    ev({ accuracy: -1 }), ev({ accuracy: Number.NaN }), ev({ receivedAt: "garbage" })];
  for (const b of bad) assert.equal(parseGpsEvent(b), null, JSON.stringify(b));
  // Additive fields may be missing (older backend).
  assert.ok(parseGpsEvent(ev({ receivedAt: undefined, motionState: undefined, accuracyClass: undefined })));
});

test("PERIODIC: newer valid reading moves the trusted marker and the raw location", () => {
  const rest = freeze([session(S1, U1)]);
  const r = apply(emptyLive(P), ev(), rest);
  assert.equal(r.outcome, "ACCEPTED");
  const m = mergeLive(rest, r.state);
  assert.notEqual(m, rest);
  assert.equal(m[0]!.points.length, 2);
  assert.equal(m[0]!.lastLocation!.at, T(1));
  const pick = pickLocation(m[0]!);
  assert.equal(pick.trusted!.at, T(1));
  assert.equal(pick.rawState, "SAME");
  assert.equal(rest[0]!.points.length, 1, "REST data not mutated");
  assert.deepEqual(liveMetaOf(r.state, S1), { liveAt: T(1), receivedAt: T(1), motionState: "MOVING", accuracyClass: "VALID", manualAt: null });
});
test("Phase A kept: a newer LOW / UNTRUSTED reading never moves the trusted marker", () => {
  const rest = freeze([session(S1, U1)]);
  const low = mergeLive(rest, apply(emptyLive(P), ev({ accuracy: 120, accuracyClass: "LOW_ACCURACY" }), rest).state);
  assert.equal(pickLocation(low[0]!).trusted!.at, T(0));
  assert.equal(pickLocation(low[0]!).rawState, "NEWER_LOW");
  const bad = mergeLive(rest, apply(emptyLive(P), ev({ accuracy: 450, accuracyClass: "UNTRUSTED_FOR_ROUTE" }), rest).state);
  assert.equal(bad[0]!.points.length, 1, "> 200 m is never a route point");
  assert.equal(pickLocation(bad[0]!).trusted!.at, T(0));
  assert.equal(pickLocation(bad[0]!).rawState, "NEWER_UNTRUSTED");
});
test("START and END readings update the live location like PERIODIC", () => {
  const rest = freeze([session(S1, U1)]);
  for (const source of ["START", "END"]) {
    const m = mergeLive(rest, apply(emptyLive(P), ev({ source, eventId: `lifecycle:${S1}:${source}` }), rest).state);
    assert.equal(m[0]!.lastLocation!.at, T(1));
    assert.equal(m[0]!.points[1]!.source, source);
  }
});
test("ON_DEMAND updates only the manual markers, never the live GPS", () => {
  const rest = freeze([session(S1, U1)]);
  const r = apply(emptyLive(P), ev({ source: "ON_DEMAND", eventId: "ondemand:r1", capturedAt: T(5), receivedAt: T(5) }), rest);
  assert.equal(r.outcome, "ACCEPTED");
  const m = mergeLive(rest, r.state)[0]!;
  assert.equal(m.lastLocation, rest[0]!.lastLocation);
  assert.equal(m.points, rest[0]!.points);
  assert.equal(m.manualPoints!.length, 1);
  assert.equal(m.manualPoints![0]!.requestId, "r1");
  assert.equal(liveMetaOf(r.state, S1)!.manualAt, T(5));
  assert.equal(liveMetaOf(r.state, S1)!.liveAt, null);
  // REST already holds that request: a repeated event is a duplicate.
  const known = freeze([session(S1, U1, { manualPoints: [{ id: "f1", at: T(5), lat: 13, lng: 80, accuracy: 9, quality: null, syncStatus: "ON_TIME", requestId: "r1" }] })]);
  assert.equal(apply(emptyLive(P), ev({ source: "ON_DEMAND", eventId: "ondemand:r1", capturedAt: T(6) }), known).outcome, "DUPLICATE");
});

test("dedupe and ordering: duplicate, older, equal time, tie-break by eventId", () => {
  const rest = freeze([session(S1, U1)]);
  const a = apply(emptyLive(P), ev({ eventId: "e5", capturedAt: T(5) }), rest);
  assert.equal(apply(a.state, ev({ eventId: "e5", capturedAt: T(5) }), rest).outcome, "DUPLICATE");
  assert.equal(apply(a.state, ev({ eventId: "e5", capturedAt: T(5) }), rest).state, a.state, "same object: no re-render");
  assert.equal(apply(a.state, ev({ eventId: "e4", capturedAt: T(4) }), rest).outcome, "OLDER");
  // Equal capture time: the larger eventId is the later one; the smaller is ignored.
  assert.equal(apply(a.state, ev({ eventId: "e6", capturedAt: T(5) }), rest).outcome, "ACCEPTED");
  assert.equal(apply(a.state, ev({ eventId: "e0", capturedAt: T(5) }), rest).outcome, "OLDER");
  // Not newer than REST (equal time = REST already has it) -> ignored.
  assert.equal(apply(emptyLive(P), ev({ capturedAt: T(0) }), rest).outcome, "OLDER");
  // An out-of-order later arrival never goes back in time.
  const b = apply(apply(emptyLive(P), ev({ eventId: "x2", capturedAt: T(9) }), rest).state, ev({ eventId: "x1", capturedAt: T(8) }), rest);
  assert.equal(b.outcome, "OLDER");
  assert.equal(mergeLive(rest, b.state)[0]!.lastLocation!.at, T(9));
});

test("other project, session not on screen, other person: ignored", () => {
  const rest = freeze([session(S1, U1), session(S2, U2)]);
  assert.equal(apply(emptyLive(P), ev({ projectId: P2 }), rest).outcome, "OTHER_PROJECT");
  assert.equal(apply(emptyLive(P), ev({ sessionIds: [S3] }), rest).outcome, "NOT_ON_SCREEN");
  assert.equal(apply(emptyLive(P), ev({ sessionIds: [S2] }), rest).outcome, "PERSON_MISMATCH");
  // Two sessions named: only the one of the event's own person takes it; people are never merged.
  const r = apply(emptyLive(P), ev({ sessionIds: [S1, S2] }), rest);
  assert.equal(r.outcome, "ACCEPTED");
  const m = mergeLive(rest, r.state);
  assert.equal(m[0]!.lastLocation!.at, T(1));
  assert.equal(m[1], rest[1]);
});

test("REST vs socket race: an older REST answer never overwrites newer socket state; a newer one replaces it", () => {
  const rest0 = freeze([session(S1, U1)]);
  const st = apply(emptyLive(P), ev({ eventId: "e3", capturedAt: T(3) }), rest0).state;
  // A delayed REST answer (still only up to T(0)) arrives after the socket event.
  const late = freeze([session(S1, U1)]);
  assert.equal(mergeLive(late, st)[0]!.lastLocation!.at, T(3));
  assert.equal(pruneLive(st, screenOf(late)), st);
  // REST now holds T(3) (or newer): the overlay adds nothing and is pruned.
  const fresh = freeze([session(S1, U1, { lastLocation: { lat: 13.003, lng: 80.003, accuracy: 8, at: T(3), stale: false, live: true } })]);
  assert.equal(mergeLive(fresh, st), fresh);
  assert.deepEqual(pruneLive(st, screenOf(fresh)).sessions, {});
  // A session that left the screen is dropped from the overlay.
  assert.deepEqual(pruneLive(st, []).sessions, {});
});
test("ended sessions are never updated by an overlay; untouched input keeps its identity", () => {
  const rest = freeze([session(S1, U1)]);
  const st = apply(emptyLive(P), ev(), rest).state;
  const ended = freeze([session(S1, U1, { status: "ENDED", endedAt: T(2) })]);
  assert.equal(mergeLive(ended, st), ended);
  assert.equal(mergeLive(rest, emptyLive(P)), rest);
});
test("freshness reference uses server times only (generatedAt, then socket receivedAt)", () => {
  const rest = freeze([session(S1, U1)]);
  assert.equal(referenceTime(T(0), emptyLive(P)), T(0));
  const st = apply(emptyLive(P), ev({ receivedAt: T(7), capturedAt: T(6) }), rest).state;
  assert.equal(referenceTime(T(0), st), T(7));
  assert.equal(referenceTime(T(9), st), T(9));
  assert.equal(referenceTime(null, emptyLive(P)), null);
});
