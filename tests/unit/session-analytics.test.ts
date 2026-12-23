import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AVAILABILITY_TEXT, CONFIDENCE_TEXT, kmText } from "@/lib/session-analytics";

test("unavailable distance is never shown as 0 km; a real 0 is", () => {
  assert.equal(kmText(null), "Not available");
  assert.equal(kmText(undefined), "Not available");
  assert.equal(kmText(0), "0.00 km");
  assert.equal(kmText(12345), "12.35 km");
});
test("wording never claims an exact / verified road", () => {
  for (const v of [...Object.values(CONFIDENCE_TEXT), ...Object.values(AVAILABILITY_TEXT)]) assert.doesNotMatch(v, /verified|actual|exact/i);
});
test("cards and popup read only the analytics API (no coordinates, no road request)", () => {
  const src = readFileSync("components/project-tracking/session-analytics.tsx", "utf8") + readFileSync("components/project-tracking/recce-sessions.tsx", "utf8");
  assert.match(src, /Total Travel Distance/);
  assert.match(src, /Active Persons/);
  assert.doesNotMatch(src, /road-route|useRoadScope|\.lat\b.*analytics/);
});
