import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRouteJobEvent, emptyJobSeqs, JOB_STATUS_TEXT, parseRouteJobEvent } from "@/lib/route-state";
import { applyTrackingFilters, dashboardSummary, distanceFromLastAccepted, jobsOf, NO_TRACKING_FILTERS, stationaryNow } from "@/lib/tracking-dashboard";
import type { OverallSession } from "@/lib/api/recceSessions";

const P = "p".repeat(24);
const at = "2026-12-22T05:00:00.000Z";
const ev = (o: Record<string, unknown>) => ({ v: 1, projectId: P, sessionId: "s1", requestId: "r1", jobStatus: "PENDING", seq: 1, at, ...o });
const screen = new Set(["s1", "s2"]);

test("job events: newer seq accepted, repeats / older seq ignored, other project / off-screen / malformed refused", () => {
  let st = emptyJobSeqs(P);
  let r = applyRouteJobEvent(st, ev({}), screen); assert.equal(r.outcome, "ACCEPTED"); st = r.state;
  r = applyRouteJobEvent(st, ev({}), screen); assert.equal(r.outcome, "STALE"); // duplicate
  r = applyRouteJobEvent(st, ev({ jobStatus: "READY", seq: 3 }), screen); assert.equal(r.outcome, "ACCEPTED"); st = r.state;
  r = applyRouteJobEvent(st, ev({ jobStatus: "PROCESSING", seq: 2 }), screen); assert.equal(r.outcome, "STALE"); // late, older
  assert.equal(applyRouteJobEvent(st, ev({ requestId: "r2", sessionId: "s2" }), screen).outcome, "ACCEPTED"); // another job: own seq
  assert.equal(applyRouteJobEvent(st, ev({ projectId: "q".repeat(24) }), screen).outcome, "OTHER_PROJECT");
  assert.equal(applyRouteJobEvent(st, ev({ sessionId: "s9" }), screen).outcome, "NOT_ON_SCREEN");
  for (const bad of [null, ev({ v: 2 }), ev({ jobStatus: "DONE" }), ev({ seq: -1 }), ev({ seq: 1.5 }), ev({ at: "x" })]) assert.equal(parseRouteJobEvent(bad), null);
});

test("READY / FINALIZED texts never claim a stored or generated road route", () => {
  assert.match(JOB_STATUS_TEXT.READY, /geometry not stored/);
  assert.match(JOB_STATUS_TEXT.FINALIZED, /not proof of a generated road route/);
});

const sess = (o: Partial<OverallSession> & { id: string }): OverallSession => ({
  number: 1, person: { id: o.id + "u", name: o.id, type: "IN_HOUSE", vendorName: null }, status: "ACTIVE", endKind: null, startedAt: at, endedAt: null,
  durationMs: 0, applicableMs: 0, start: null, end: null, distanceM: 0, acceptedPoints: 10, skippedPoints: 0, skippedBy: { invalid: 0, poorAccuracy: 0, duplicate: 0, jump: 0 },
  stationaryMs: 0, missingIntervals: [], points: [], lastLocation: null, tracking: { health: "TRACKING", lastFixAt: at, failure: null, captureMode: "INTERVAL" }, alerts: [], ...o,
} as OverallSession);
const J0 = { pending: 0, processing: 0, ready: 0, retryPending: 0, failed: 0, finalized: 0 };

test("one filter for every view: capture mode, GPS status, route-job status; fresher REST counts win", () => {
  const list = [
    sess({ id: "a", routeJobs: { ...J0, pending: 1 } }),
    sess({ id: "b", tracking: { health: "INTERRUPTED", lastFixAt: at, failure: null, captureMode: "MOTION" }, routeJobs: { ...J0, failed: 1 } }),
    sess({ id: "c", tracking: { health: "TRACKING", lastFixAt: at, failure: null }, routeJobs: null }),
    sess({ id: "d", routeJobs: { ...J0, ready: 2 } }),
  ];
  const ids = (f: Partial<typeof NO_TRACKING_FILTERS>, fr?: (id: string) => typeof J0 | null) => applyTrackingFilters(list, { ...NO_TRACKING_FILTERS, ...f }, fr).map((s) => s.id);
  assert.deepEqual(ids({}), ["a", "b", "c", "d"]);
  assert.deepEqual(ids({ capture: "MOTION" }), ["b"]);
  assert.deepEqual(ids({ capture: "UNKNOWN" }), ["c"]); // older session: never guessed
  assert.deepEqual(ids({ gps: "INTERRUPTED" }), ["b"]);
  assert.deepEqual(ids({ job: "WAITING" }), ["a"]);
  assert.deepEqual(ids({ job: "FAILED" }), ["b"]);
  assert.deepEqual(ids({ job: "PREPARED" }), ["d"]);
  assert.deepEqual(ids({ job: "NONE" }), ["c"]);
  // REST says a's batch is now READY: a moves from WAITING to PREPARED.
  assert.deepEqual(ids({ job: "PREPARED" }, (id) => (id === "a" ? { ...J0, ready: 1 } : null)), ["a", "d"]);
  assert.deepEqual(jobsOf(list[0]!, null), { ...J0, pending: 1 });
});

test("summary: distinct people per type, active persons, accepted points, batches; unknown stays null (never 0)", () => {
  const list = [
    sess({ id: "a", routeJobs: { ...J0, pending: 1, retryPending: 1 } }),
    sess({ id: "a2", person: { id: "au", name: "a", type: "IN_HOUSE", vendorName: null }, status: "ENDED", routeJobs: { ...J0, failed: 2 } }),
    sess({ id: "v", person: { id: "vu", name: "v", type: "VENDOR", vendorName: "Wi5" }, acceptedPoints: 5, routeJobs: { ...J0, processing: 1 } }),
  ];
  const s = dashboardSummary(list, at);
  assert.deepEqual(s, { activePersons: 2, vendorPersons: 1, inHousePersons: 1, acceptedPoints: 25, pendingUploads: null, pendingBatches: 3, failedBatches: 2, lastServerUpdate: at });
  const off = dashboardSummary([sess({ id: "x" })], null); // older server / jobs off
  assert.equal(off.pendingBatches, null); assert.equal(off.failedBatches, null); assert.equal(off.lastServerUpdate, null);
});

test("person details: distance from the last accepted point and stationary duration are never guessed", () => {
  const t = { lat: 9.9, lng: 78.1, accuracy: 10, at };
  assert.equal(distanceFromLastAccepted({ trusted: t, raw: t, rawState: "SAME" }), 0);
  const d = distanceFromLastAccepted({ trusted: t, raw: { lat: 9.901, lng: 78.1, accuracy: 300, at: "2026-12-22T05:05:00.000Z" }, rawState: "NEWER_UNTRUSTED" })!;
  assert.ok(d > 100 && d < 120);
  assert.equal(distanceFromLastAccepted({ trusted: null, raw: t, rawState: "NEWER_UNVERIFIED" }), null);
  assert.equal(distanceFromLastAccepted({ trusted: t, raw: { ...t, at: "2026-12-22T04:00:00.000Z" }, rawState: "OLDER_OR_EQUAL" }), null);
  const iv = (kind: string) => ({ summary: {}, episodes: [], intervals: [{ kind, from: at, to: at, durationMs: 600_000 }] }) as unknown as OverallSession["analysis"];
  assert.equal(stationaryNow(sess({ id: "s", analysis: iv("STATIONARY") })), 600_000);
  assert.equal(stationaryNow(sess({ id: "s", analysis: iv("TRAVEL") })), null);
  assert.equal(stationaryNow(sess({ id: "s", status: "ENDED", analysis: iv("STATIONARY") })), null);
});

test("job status UI + hook never call the road-route endpoint", async () => {
  const { readFileSync } = await import("node:fs");
  const hook = readFileSync(new URL("../../lib/use-route-jobs.ts", import.meta.url), "utf8");
  assert.equal(/road-route[^/]|fetch\(|api</.test(hook.replace(/\/road-route\/state/g, "")), false);
  const ui = readFileSync(new URL("../../components/project-tracking/tracking-dashboard.tsx", import.meta.url), "utf8");
  for (const bad of ["fetch(", "useMutation", "road-route", "api<"]) assert.equal(ui.includes(bad), false, bad);
});
