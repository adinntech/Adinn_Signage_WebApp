import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRouteJobEvent, emptyJobSeqs, JOB_STATUS_TEXT, parseRouteJobEvent } from "@/lib/route-state";
import { applyTrackingFilters, CAPTURE_LABEL, captureModeOf, dashboardSummary, distanceFromLastAccepted, jobsOf, manualNote, NO_TRACKING_FILTERS, serverHealthOf, stationaryNow, timelineSourceText } from "@/lib/tracking-dashboard";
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
  assert.deepEqual(s, { activePersons: 2, vendorPersons: 1, inHousePersons: 1, acceptedPoints: 25, pendingUploads: null, stateCounts: null, pendingBatches: 3, failedBatches: 2, lastServerUpdate: at });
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

// ------------------------------------------------ Phase 3e: capture mode, Route & Travel wording, server health

test("capture mode: the phone's own report wins, then the stored grant mode, else legacy (never guessed)", () => {
  const t = (o: Record<string, unknown>) => ({ tracking: { health: "TRACKING", lastFixAt: at, failure: null, ...o } }) as unknown as OverallSession;
  assert.deepEqual(captureModeOf(t({ captureMode: "MOTION", grantCaptureMode: "INTERVAL" })), { mode: "MOTION", source: "DEVICE" });
  assert.deepEqual(captureModeOf(t({ captureMode: null, grantCaptureMode: "INTERVAL" })), { mode: "INTERVAL", source: "GRANT" });
  assert.deepEqual(captureModeOf(t({})), { mode: null, source: null }); // older server / legacy grant
  assert.deepEqual(captureModeOf(t({ captureMode: "FAST", grantCaptureMode: "X" })), { mode: null, source: null });
  assert.match(CAPTURE_LABEL.MOTION, /30 sec.*50m/);
  assert.match(CAPTURE_LABEL.INTERVAL, /10-minute/);
  // the capture filter uses the same rule as the label
  const list = [sess({ id: "g", tracking: { health: "TRACKING", lastFixAt: at, failure: null, captureMode: null, grantCaptureMode: "INTERVAL" } }), sess({ id: "l", tracking: { health: "TRACKING", lastFixAt: at, failure: null } })];
  assert.deepEqual(applyTrackingFilters(list, { ...NO_TRACKING_FILTERS, capture: "INTERVAL" }).map((s) => s.id), ["g"]);
  assert.deepEqual(applyTrackingFilters(list, { ...NO_TRACKING_FILTERS, capture: "UNKNOWN" }).map((s) => s.id), ["l"]);
});

test("Route & Travel wording follows the capture mode; interval keeps the original text; manual captures named apart", () => {
  assert.match(timelineSourceText([{ captureMode: "MOTION" }]), /^Accepted GPS points are recorded after validated movement\. Stationary heartbeat is not a GPS point\./);
  assert.match(timelineSourceText([{ captureMode: "INTERVAL" }]), /^Derived from the accepted 10-minute GPS samples: a place$/);
  assert.match(timelineSourceText([{}]), /10-minute/); // not reported: existing wording
  assert.match(timelineSourceText([{ captureMode: "MOTION" }, { captureMode: "INTERVAL" }]), /^Mixed capture modes/);
  assert.equal(manualNote([{ manualPoints: 0 }]), "");
  assert.match(manualNote([{ manualPoints: 2 }, {}]), /Manual GPS capture .*2 reading\(s\).*not counted/);
});

test("server health: only facts the server holds; a fault older than the newest point no longer counts", () => {
  const h = (tr: Record<string, unknown>, o: Partial<OverallSession> = {}) => serverHealthOf(sess({ id: "h", tracking: { health: "TRACKING", lastFixAt: at, failure: null, ...tr } as OverallSession["tracking"], ...o }));
  const later = "2026-12-22T05:10:00.000Z", earlier = "2026-12-22T04:50:00.000Z";
  assert.equal(h({}, { status: "ENDED", endedAt: later } as Partial<OverallSession>), "ENDED");
  assert.equal(h({ failure: { reason: "PERMISSION_DENIED", at: later } }), "LOCATION_PERMISSION_REQUIRED");
  assert.equal(h({ failure: { reason: "GPS_DISABLED", at: later } }), "LOCATION_UNAVAILABLE");
  assert.equal(h({ failure: { reason: "GPS_DISABLED", at: earlier }, lastSyncAt: at }), "SERVER_SYNCED"); // newer point after the fault
  assert.equal(h({ health: "INTERRUPTED" }), "MONITORING_INTERRUPTED");
  assert.equal(h({ motionState: "STATIONARY", lastHeartbeatAt: later, lastSyncAt: later }), "STATIONARY");
  assert.equal(h({ motionState: "STATIONARY", lastHeartbeatAt: earlier, lastSyncAt: at }), "SERVER_SYNCED"); // a newer point beats an old heartbeat
  assert.equal(h({}), "MONITORING_ACTIVE");
});

test("server health: a GPS monitoring stall is shown even with a fresh heartbeat; an older server (no flag) is unchanged", () => {
  const h = (tr: Record<string, unknown>) => serverHealthOf(sess({ id: "st", tracking: { health: "INTERRUPTED", lastFixAt: at, failure: null, ...tr } as OverallSession["tracking"] }));
  const fresh = "2026-12-22T05:10:00.000Z";
  assert.equal(h({ monitoringStalled: true, motionState: "STATIONARY", lastHeartbeatAt: fresh }), "MONITORING_STALLED");
  assert.equal(h({ monitoringStalled: false }), "MONITORING_INTERRUPTED");
  assert.equal(h({}), "MONITORING_INTERRUPTED"); // older server: field absent
  // A real device fault still explains the gap first.
  assert.equal(h({ monitoringStalled: true, failure: { reason: "PERMISSION_DENIED", at: fresh } }), "LOCATION_PERMISSION_REQUIRED");
});
