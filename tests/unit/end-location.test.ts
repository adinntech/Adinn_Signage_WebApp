import { test } from "node:test";
import assert from "node:assert/strict";
import { endLocationNote, type EndLike } from "@/lib/end-location";

const gps = { lat: 9.92501, lng: 78.09587, accuracy: 20 };
const info = (status: string, extra: object = {}) => ({ status, source: null, capturedAt: "2027-04-02T15:59:55.000Z", receivedAt: null, reason: null, ...extra }) as never;

test("fresh GPS: coordinate + capture time + Fresh GPS", () => {
  const r = endLocationNote({ gps, locationUnavailable: null, locationInfo: info("CAPTURED") });
  assert.equal(r.showGps, true);
  assert.match(r.note!, /^Captured at .*· Fresh GPS$/);
});
test("last known: labelled last known with its own capture time, never as fresh", () => {
  const r = endLocationNote({ gps, locationUnavailable: null, locationInfo: info("LAST_KNOWN") });
  assert.equal(r.showGps, true);
  assert.match(r.note!, /^Last known location · Captured at /);
  assert.doesNotMatch(r.note!, /Fresh/);
});
test("pending sync: no coordinate, pending text", () => {
  const r = endLocationNote({ gps: null, locationUnavailable: { reason: "DEVICE_OFFLINE" }, locationInfo: info("PENDING_SYNC", { reason: "DEVICE_OFFLINE" }) });
  assert.deepEqual([r.showGps, r.fallback, r.note], [false, "Location not available", "Final location pending sync"]);
});
test("unavailable: reason shown (also after a pending sync window closed)", () => {
  for (const [reason, text] of [["PERMISSION_DENIED", "permission denied"], ["DEVICE_OFFLINE", "device offline"], ["GPS_DISABLED", "GPS unavailable"], ["NO_GPS_FIX", "no GPS reading"]] as const) {
    const r = endLocationNote({ gps: null, locationUnavailable: { reason }, locationInfo: info("UNAVAILABLE", { reason }) });
    assert.equal(r.note, `Reason: ${text}`);
    assert.equal(r.showGps, false);
  }
});
test("late location update: the same row switches from pending to captured without touching anything else", () => {
  const before: EndLike = { gps: null, locationUnavailable: { reason: "DEVICE_OFFLINE" }, locationInfo: info("PENDING_SYNC") };
  const after: EndLike = { gps, locationUnavailable: null, locationInfo: info("LAST_KNOWN") };
  assert.equal(endLocationNote(before).showGps, false);
  assert.equal(endLocationNote(after).showGps, true);
});
test("existing rows (manual End / older server, no locationInfo) look as before", () => {
  assert.deepEqual(endLocationNote({ gps, locationUnavailable: null }), { showGps: true, fallback: null, note: null });
  assert.equal(endLocationNote({ gps: null, locationUnavailable: null }).fallback, "Location not available");
});
