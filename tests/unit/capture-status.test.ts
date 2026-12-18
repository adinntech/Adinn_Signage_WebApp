import { test } from "node:test";
import assert from "node:assert/strict";
import { captureButton, captureMessage, failureText, isOpen, manualTitle, type CaptureRequestView } from "@/lib/capture-status";

const base: CaptureRequestView = { id: "r1", status: "PENDING", reason: null, requestedAt: "2026-12-18T10:59:00.000Z", expiresAt: "2026-12-18T11:01:00.000Z", deliveredAt: null, capturedAt: null, syncedAt: null, source: "ON_DEMAND", result: null };
const at = (iso: string) => iso.slice(11, 16);

test("button states follow the request: ready -> requesting -> capturing -> captured", () => {
  assert.deepEqual(captureButton(null, false), { label: "Current Location", disabled: false, tone: "ready" });
  assert.equal(captureButton(null, true).label, "Requesting Location...");
  assert.equal(captureButton(base, false).disabled, true);
  assert.equal(captureButton({ ...base, status: "DELIVERED" }, false).label, "Requesting Location...");
  assert.equal(captureButton({ ...base, status: "CAPTURING" }, false).label, "Capturing GPS...");
  assert.equal(captureButton({ ...base, status: "SYNCED" }, false).label, "Location Captured");
});

test("repeated clicks are blocked only while a request is open; terminal states allow a new one", () => {
  for (const s of ["PENDING", "DELIVERED", "CAPTURING"] as const) { assert.equal(isOpen({ ...base, status: s }), true); assert.equal(captureButton({ ...base, status: s }, false).disabled, true); }
  for (const s of ["SYNCED", "FAILED", "EXPIRED"] as const) { assert.equal(isOpen({ ...base, status: s }), false); assert.equal(captureButton({ ...base, status: s }, false).disabled, false); }
});

test("success is claimed only for a stored reading; expiry and failures show the real reason", () => {
  assert.equal(captureMessage({ ...base, status: "CAPTURING" }, at)?.includes("Manual GPS captured"), false);
  const ok = captureMessage({ ...base, status: "SYNCED", capturedAt: "2026-12-18T10:59:30.000Z", result: { lat: 1, lng: 2, accuracy: 18, quality: "PREFERRED", provider: "gps", syncStatus: "ON_TIME" } }, at)!;
  assert.match(ok, /Manual GPS captured 10:59 IST/);
  assert.match(ok, /±18 m/);
  assert.match(captureMessage({ ...base, status: "EXPIRED", reason: "REQUEST_EXPIRED" }, at)!, /Device Offline \/ Request Not Delivered/);
  assert.match(captureMessage({ ...base, status: "FAILED", reason: "LOCATION_DISABLED" }, at)!, /Location Disabled/);
  assert.match(captureMessage({ ...base, status: "FAILED", reason: "SESSION_ENDED" }, at)!, /Session Ended/);
  assert.equal(failureText("PERMISSION_DENIED"), "Permission Denied");
  assert.equal(failureText("CAPTURE_TIMEOUT"), "Capture Timeout");
  assert.equal(failureText("nonsense"), "Device Unavailable");
});

test("manual marker title carries the Manual GPS source label", () => {
  assert.match(manualTitle({ at: "2026-12-18T10:59:30.000Z", accuracy: 18 }, "Deva", at), /^Manual GPS · Deva · 10:59 IST · ±18 m$/);
});
