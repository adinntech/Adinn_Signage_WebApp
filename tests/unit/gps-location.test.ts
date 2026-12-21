import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCURACY_CIRCLE_STYLE, accuracyCircleRadius, accuracyLabel, actualFix, ageText, classifyAccuracy, gpsFreshness, manualIsRecent, newestPerPerson,
  pickLocation, PRODUCTION_CAPTURE_INTERVAL_MS, RAW_STATE_TEXT, STATIONARY_CIRCLE_STYLE, UNVERIFIED_COLOR,
} from "@/lib/gps-location";

const NOW = "2026-12-21T10:50:00.000Z";
const at = (minAgo: number) => new Date(Date.parse(NOW) - minAgo * 60_000).toISOString();

/* ---------------- classification (approved thresholds) ---------------- */
test("accuracy classes: 0-50 inclusive VALID, above 50 to 200 inclusive LOW, above 200 UNTRUSTED", () => {
  assert.equal(classifyAccuracy(0), "VALID");
  assert.equal(classifyAccuracy(25), "VALID");
  assert.equal(classifyAccuracy(50), "VALID");
  assert.equal(classifyAccuracy(50.1), "LOW_ACCURACY");
  assert.equal(classifyAccuracy(100), "LOW_ACCURACY");
  assert.equal(classifyAccuracy(200), "LOW_ACCURACY");
  assert.equal(classifyAccuracy(200.1), "UNTRUSTED_FOR_ROUTE");
});
test("missing or invalid accuracy is UNKNOWN, never a number", () => {
  for (const v of [undefined, null, NaN, Infinity, -1, "20" as unknown as number]) assert.equal(classifyAccuracy(v), "UNKNOWN");
  assert.equal(accuracyLabel(undefined), "Accuracy unavailable");
  assert.equal(accuracyLabel(19.7), "±20 m");
});

/* ---------------- freshness (capture time vs server time) ---------------- */
test("10-minute production interval: fresh <= 12 min, delayed <= 20 min, stale beyond", () => {
  assert.equal(PRODUCTION_CAPTURE_INTERVAL_MS, 600_000);
  assert.equal(gpsFreshness(at(3), NOW).status, "FRESH");
  assert.equal(gpsFreshness(at(12), NOW).status, "FRESH");
  assert.equal(gpsFreshness(at(13), NOW).status, "DELAYED");
  assert.equal(gpsFreshness(at(20), NOW).status, "DELAYED");
  assert.equal(gpsFreshness(at(21), NOW).status, "STALE");
  assert.equal(gpsFreshness(at(8), NOW).ageMs, 8 * 60_000);
});
test("a 30-second interval is used only when supplied", () => {
  assert.equal(gpsFreshness(at(2), NOW, 30_000).status, "FRESH"); // 30 s + 2 min = 2.5 min
  assert.equal(gpsFreshness(at(3), NOW, 30_000).status, "STALE"); // above 2 x 30 s
  assert.equal(gpsFreshness(at(3), NOW).status, "FRESH"); // default stays 10 min
});
test("missing, malformed and future timestamps are handled without inventing an age", () => {
  assert.deepEqual(gpsFreshness(null, NOW), { status: "UNKNOWN_TIME", ageMs: null });
  assert.deepEqual(gpsFreshness("not-a-date", NOW), { status: "UNKNOWN_TIME", ageMs: null });
  assert.deepEqual(gpsFreshness(at(1), null), { status: "UNKNOWN_TIME", ageMs: null });
  assert.equal(gpsFreshness(at(-1), NOW).status, "FRESH"); // within the 2-minute clock tolerance
  assert.equal(gpsFreshness(at(-1), NOW).ageMs, 0);
  assert.equal(gpsFreshness(at(-3), NOW).status, "CLOCK_AHEAD"); // clock suspect: never fresh
  assert.equal(ageText(null), "age unknown");
  assert.equal(ageText(90 * 60_000), "1 h 30 min ago");
});

/* ---------------- marker selection ---------------- */
const pt = (minAgo: number, accuracy: number, lat = 13, lng = 80) => ({ at: at(minAgo), lat, lng, accuracy });
test("raw latest = validated latest -> SAME, one trusted marker", () => {
  const p = pt(1, 20);
  const r = pickLocation({ lastLocation: { ...p }, points: [pt(11, 18, 13.001), p] });
  assert.equal(r.rawState, "SAME");
  assert.deepEqual(r.trusted, { lat: 13, lng: 80, accuracy: 20, at: p.at });
  assert.equal(RAW_STATE_TEXT[r.rawState], null);
});
test("newer low-accuracy raw reading keeps the trusted marker on the validated point", () => {
  const good = pt(11, 18, 13.001);
  const r = pickLocation({ lastLocation: { lat: 13.01, lng: 80.01, accuracy: 100, at: at(1) }, points: [good, pt(1, 100, 13.01, 80.01)] });
  assert.equal(r.rawState, "NEWER_LOW");
  assert.equal(r.trusted?.lat, 13.001);
  assert.equal(r.raw?.accuracy, 100);
});
test("newer untrusted (> 200 m) raw reading is never the trusted marker", () => {
  const r = pickLocation({ lastLocation: { lat: 13.05, lng: 80.05, accuracy: 320, at: at(1) }, points: [pt(11, 18)] });
  assert.equal(r.rawState, "NEWER_UNTRUSTED");
  assert.equal(r.trusted?.accuracy, 18);
});
test("a newer 'good' reading the server route rules left out (jump) stays unverified", () => {
  const r = pickLocation({ lastLocation: { lat: 14, lng: 81, accuracy: 10, at: at(1) }, points: [pt(11, 18)] });
  assert.equal(r.rawState, "NEWER_UNVERIFIED");
  assert.equal(r.trusted?.lat, 13);
});
test("no validated location: trusted is null, raw stays unverified", () => {
  const r = pickLocation({ lastLocation: { lat: 13, lng: 80, accuracy: 120, at: at(1) }, points: [pt(1, 120), pt(11, 75)] });
  assert.equal(r.trusted, null);
  assert.equal(r.rawState, "NEWER_LOW");
});
test("missing location: nothing to show; points are sorted by time, not array order", () => {
  assert.deepEqual(pickLocation({ lastLocation: null, points: [] }), { raw: null, trusted: null, rawState: "NONE" });
  const r = pickLocation({ lastLocation: null, points: [pt(1, 30, 13.5), pt(20, 10, 13.2)] }); // newest listed first
  assert.equal(r.trusted?.lat, 13.5);
  assert.equal(r.rawState, "SAME");
  const bad = pickLocation({ lastLocation: { lat: 0, lng: 0, accuracy: 5, at: at(1) }, points: [pt(5, 10)] });
  assert.equal(bad.raw?.lat, 13); // (0,0) is not plottable: falls back to the newest route point
});
test("multiple sessions: one marker per person (newest), different people never combined", () => {
  const mk = (personKey: string, id: string, minAgo: number) => ({ id, personKey, pick: pickLocation({ lastLocation: null, points: [pt(minAgo, 10)] }) });
  const out = newestPerPerson([mk("IN_HOUSE:deva", "s1", 2880), mk("IN_HOUSE:deva", "s2", 5), mk("VENDOR:ravi", "s3", 30)]);
  assert.deepEqual(out.map((r) => r.id), ["s2", "s3"]);
});
test("old manual markers are history, recent ones current (by capture time vs server time)", () => {
  assert.equal(manualIsRecent(at(10), NOW), true);
  assert.equal(manualIsRecent(at(45), NOW), false);
  assert.equal(manualIsRecent(at(-10), NOW), false); // phone clock ahead
  assert.equal(manualIsRecent(null, NOW), false);
});

/* ---------------- map display ---------------- */
test("accuracy circle radius = reported accuracy; unknown accuracy draws no circle", () => {
  assert.equal(accuracyCircleRadius(19.7), 19.7);
  assert.equal(accuracyCircleRadius(320), 320);
  assert.equal(accuracyCircleRadius(undefined), null);
  assert.equal(accuracyCircleRadius(NaN), null);
  assert.equal(accuracyCircleRadius(0), null);
});
test("stationary circle style is visibly different from the GPS accuracy circle; unverified is not green/blue", () => {
  assert.notEqual(STATIONARY_CIRCLE_STYLE.fillOpacity, ACCURACY_CIRCLE_STYLE.fillOpacity);
  assert.ok(STATIONARY_CIRCLE_STYLE.fillOpacity < ACCURACY_CIRCLE_STYLE.fillOpacity);
  assert.ok(STATIONARY_CIRCLE_STYLE.strokeWeight < ACCURACY_CIRCLE_STYLE.strokeWeight);
  assert.ok(!["#16A34A", "#2563EB"].includes(UNVERIFIED_COLOR));
});
test("End / Start marker uses the actual recorded fix, not the stationary centre", () => {
  const raw = [{ at: at(5), lat: 13.0003, lng: 80.0002 }, { at: at(1), lat: 13.0004, lng: 80.0001 }];
  const centre = { at: at(1), lat: 13.0001, lng: 80.0001, episodeId: "e1" };
  assert.deepEqual(actualFix(centre, raw), { ...centre, lat: 13.0004, lng: 80.0001 });
  assert.deepEqual(actualFix({ at: at(99), lat: 1, lng: 2 }, raw), { at: at(99), lat: 1, lng: 2 }); // thinned away: unchanged
  assert.equal(actualFix(null, raw), null);
});
test("the location marker never uses road geometry (source check)", () => {
  const lib = readFileSync(new URL("../../lib/gps-location.ts", import.meta.url), "utf8");
  assert.ok(!/road|withRoadPath|segments/i.test(lib.replace(/\/\*\*[\s\S]*?\*\//g, "")));
});
