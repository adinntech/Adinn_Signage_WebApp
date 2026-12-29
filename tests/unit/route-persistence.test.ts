import { test } from "node:test";
import assert from "node:assert/strict";
import { gapChords, gapRows, persistenceLabel, pickRoadAnswer, type RoutePersistence } from "@/lib/route-persistence";

const P = (status: RoutePersistence["status"], extra: Partial<RoutePersistence> = {}): RoutePersistence => ({ routeType: "ESTIMATED", status, loadedFromCache: status === "SAVED", savedPairs: 2, newlySaved: 0, generatedAt: null, expiresAt: null, isStale: status === "STALE", ...extra });

test("status labels: saved, generated, stale, expired, processing, failed, none, disabled, loading", () => {
  assert.equal(persistenceLabel(P("SAVED"), { enabled: true }).text, "Saved route loaded.");
  assert.equal(persistenceLabel(P("GENERATED", { newlySaved: 3 }), { enabled: true }).text, "Route saved successfully.");
  assert.match(persistenceLabel(P("STALE"), { enabled: true }).text, /source GPS changed/);
  assert.equal(persistenceLabel(P("STALE"), { enabled: true }).tone, "warn");
  assert.match(persistenceLabel(P("EXPIRED"), { enabled: true }).text, /Route expired/);
  assert.match(persistenceLabel(P("PROCESSING"), { enabled: true }).text, /Generating route/);
  assert.match(persistenceLabel(P("FAILED"), { enabled: true }).text, /failed/);
  assert.match(persistenceLabel(null, { enabled: true }).text, /No route available/);
  assert.match(persistenceLabel(P("NONE"), { enabled: true }).text, /No route available/);
  assert.match(persistenceLabel(P("SAVED"), { enabled: false }).text, /disabled on server/);
  assert.match(persistenceLabel(null, { enabled: true, loading: true }).text, /Generating route/);
  assert.match(persistenceLabel(P("SAVED"), { enabled: true, failed: true }).text, /failed/);
});

test("never shows another session's or another day's saved route; a loaded answer wins", () => {
  const saved = { sessionId: "s1", day: "2026-12-20", segments: [{}], persistence: P("SAVED") };
  assert.equal(pickRoadAnswer(undefined, saved, "s1", "2026-12-20"), saved);
  assert.equal(pickRoadAnswer(undefined, saved, "s2", "2026-12-20"), undefined);
  assert.equal(pickRoadAnswer(undefined, saved, "s1", "2026-12-21"), undefined);
  assert.equal(pickRoadAnswer(undefined, saved, "s1", null), undefined);
  assert.equal(pickRoadAnswer(undefined, { ...saved, segments: [] }, "s1", "2026-12-20"), undefined);
  const loaded = { sessionId: "s1", day: "2026-12-20", segments: [{}, {}] };
  assert.equal(pickRoadAnswer(loaded, saved, "s1", "2026-12-20"), loaded);
});

test("gap rows: duration and server reason; empty reason = Reason unavailable", () => {
  const rows = gapRows([{ fromAt: "2026-12-20T04:00:00.000Z", toAt: "2026-12-20T04:45:00.000Z", durationMs: 45 * 60_000, reasonCode: null, reason: "" },
    { fromAt: "2026-12-20T05:00:00.000Z", toAt: "2026-12-20T06:30:00.000Z", durationMs: 90 * 60_000, reasonCode: "TRACKING_INTERRUPTED", reason: "Tracking interrupted" }], (x) => x);
  assert.equal(rows[0].duration, "45 min");
  assert.equal(rows[0].reason, "Reason unavailable");
  assert.equal(rows[1].duration, "1 h 30 min");
  assert.equal(rows[1].reason, "Tracking interrupted");
  assert.deepEqual(gapRows(undefined, (x) => x), []);
});

test("gap chords join only the two real bounding points; no invented point; missing endpoints skipped", () => {
  const pts = [{ at: "2026-12-20T04:00:00.000Z", lat: 1, lng: 1 }, { at: "2026-12-20T04:45:00.000Z", lat: 2, lng: 2 }, { at: "2026-12-20T04:46:00.000Z", lat: 3, lng: 3 }];
  const c = gapChords(pts, [{ fromAt: "2026-12-20T04:00:00.000Z", toAt: "2026-12-20T04:45:00.000Z", durationMs: 1, reasonCode: null, reason: "Reason unavailable" },
    { fromAt: "2026-12-20T07:00:00.000Z", toAt: "2026-12-20T08:00:00.000Z", durationMs: 1, reasonCode: null, reason: "Reason unavailable" }]);
  assert.equal(c.length, 1);
  assert.equal(c[0].from, pts[0]);
  assert.equal(c[0].to, pts[1]);
});
