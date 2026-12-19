import assert from "node:assert/strict";
import { test } from "node:test";
import { edgeZone } from "@/lib/map-scroll-zones";

test("left 10% and right 10% are page-scroll zones, the middle 80% is the map", () => {
  assert.equal(edgeZone(0, 1000), "page-left");
  assert.equal(edgeZone(99, 1000), "page-left");
  assert.equal(edgeZone(100, 1000), "map");
  assert.equal(edgeZone(500, 1000), "map");
  assert.equal(edgeZone(900, 1000), "map");
  assert.equal(edgeZone(901, 1000), "page-right");
  assert.equal(edgeZone(1000, 1000), "page-right");
});

test("degenerate sizes never trap the map and positions outside the box use the nearest edge", () => {
  assert.equal(edgeZone(5, 0), "map");
  assert.equal(edgeZone(-20, 1000), "page-left");
  assert.equal(edgeZone(1300, 1000), "page-right");
  assert.equal(edgeZone(150, 1000, 0.2), "page-left");
});
