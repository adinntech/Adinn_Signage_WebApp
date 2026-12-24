import { test } from "node:test";
import assert from "node:assert/strict";
import { placeBasis, placeLabel, placeLetter } from "@/lib/tracking-places";

test("no place (or an older server without the field) = plain stationary location, never a guess", () => {
  assert.equal(placeLabel(null), "Stationary location");
  assert.equal(placeLabel(undefined), "Stationary location");
  assert.equal(placeLetter(undefined), "P");
  assert.equal(placeBasis(null), null);
});
test("ADINN Factory / Head Office show their names", () => {
  assert.equal(placeLabel({ kind: "FACTORY", id: "ADINN_FACTORY", name: "ADINN FACTORY", distanceM: 12 }), "ADINN FACTORY");
  assert.equal(placeLetter({ kind: "HEAD_OFFICE", id: "ADINN_HEAD_OFFICE", name: "ADINN HEAD OFFICE", distanceM: 3 }), "H");
});
test("shop: name with code, basis says how it was decided", () => {
  const p = { kind: "SHOP", siteId: "s1", name: "Ravi Stores", code: "SGN-1-S001", distanceM: 18, basis: "APP_OPEN" } as const;
  assert.equal(placeLabel(p), "Ravi Stores (SGN-1-S001)");
  assert.match(placeBasis(p)!, /open in the app/);
  assert.equal(placeLabel({ ...p, code: null }), "Ravi Stores");
});
test("ambiguous shows the count and never a shop name", () => {
  assert.equal(placeLabel({ kind: "AMBIGUOUS", candidates: 2 }), "Ambiguous · 2 shops nearby");
  assert.equal(placeLetter({ kind: "AMBIGUOUS", candidates: 2 }), "?");
});
