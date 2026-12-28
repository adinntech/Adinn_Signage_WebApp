import { test } from "node:test";
import assert from "node:assert/strict";
import { stateView, syncView, STATE_TEXT } from "@/lib/tracking-state";
import { captureLabelFor, dashboardSummary } from "@/lib/tracking-dashboard";

test("state wording comes only from the server state; older servers (no state) give null", () => {
  assert.equal(stateView({ state: "GPS_WEAK", stateReason: "NO_USABLE_FIX" })?.label, "GPS weak");
  assert.match(stateView({ state: "GPS_WEAK", stateReason: "NO_USABLE_FIX" })!.hint, /no reading at all/);
  assert.equal(stateView({ state: "STATIONARY_ACTIVE" })?.label, "Stationary");
  assert.equal(stateView({}), null);
  assert.equal(stateView({ state: "SOMETHING_NEW" as never }), null);
  assert.equal(Object.keys(STATE_TEXT).length, 7);
});

test("sync wording uses the server numbers only", () => {
  assert.deepEqual(syncView({ sync: { state: "PENDING_SYNC", pending: 4, missing: 2, reportedAt: null } }), { label: "Pending sync · 4 waiting on the phone · 2 missing in the received sequence", tone: "warn" });
  assert.deepEqual(syncView({ sync: { state: "SYNCED", pending: 0, missing: 0, reportedAt: null } }), { label: "Synced", tone: "ok" });
  assert.equal(syncView({ sync: { state: "UNKNOWN", pending: null, missing: 0, reportedAt: null } })?.tone, "unknown");
  assert.equal(syncView({}), null);
});

test("capture wording follows the session's config version", () => {
  assert.match(captureLabelFor("MOTION", 3), /10 sec.*30 sec.*25m/);
  assert.match(captureLabelFor("MOTION", 2), /25m/);
  assert.match(captureLabelFor("MOTION", undefined), /50m/);
  assert.match(captureLabelFor("INTERVAL", 3), /10-minute/);
});

test("dashboard counts states and phone-reported pending uploads of active sessions only", () => {
  const base = { person: { type: "VENDOR", id: "p1", name: "A" }, acceptedPoints: 1 };
  const list = [
    { ...base, id: "s1", status: "ACTIVE", tracking: { health: "TRACKING", state: "GPS_WEAK", pendingReported: 3 } },
    { ...base, id: "s2", status: "ACTIVE", person: { type: "IN_HOUSE", id: "p2", name: "B" }, tracking: { health: "TRACKING", state: "GPS_WEAK", pendingReported: 2 } },
    { ...base, id: "s3", status: "ENDED", tracking: { health: "STOPPED", state: null, pendingReported: 9 } },
  ] as never;
  const s = dashboardSummary(list, null);
  assert.equal(s.pendingUploads, 5);
  assert.deepEqual(s.stateCounts, { GPS_WEAK: 2 });
});
