import assert from "node:assert/strict";
import { test } from "node:test";
import { durationText, istTime, sortedVisits, visitRows, visitState, type ShopVisitRow } from "@/lib/shop-visit";

const v = (o: Partial<ShopVisitRow>): ShopVisitRow => ({ sessionId: "s1", person: { id: "p1", name: "Deva", type: "IN_HOUSE" }, openedAt: "2026-12-17T09:42:00.000Z", closedAt: "2026-12-17T10:07:00.000Z", exitKnown: true, interactionMs: 25 * 60_000, unknownSegments: 0, active: false, ...o });

test("A completed visit: arrival, departure and total (03:12 PM IST to 03:37 PM IST = 25 min)", () => {
  const r = visitRows(v({}));
  assert.equal(r.state, "COMPLETED");
  assert.equal(r.arrival, "17 Dec 2026, 03:12 PM");
  assert.equal(r.departure, "17 Dec 2026, 03:37 PM");
  assert.equal(r.total, "25 min");
  assert.equal(r.totalHighlight, true);
});

test("B active interaction: departure In progress, duration labelled as elapsed so far (never final)", () => {
  const r = visitRows(v({ closedAt: null, exitKnown: false, interactionMs: 0, active: true }), 12 * 60_000);
  assert.equal(r.state, "ACTIVE");
  assert.equal(r.departure, "In progress");
  assert.equal(r.total, "Active · 12 min so far");
  assert.equal(r.totalHighlight, false);
});

test("C unknown departure: Not recorded / Unknown, no invented time and no zero minutes", () => {
  const r = visitRows(v({ closedAt: null, exitKnown: false, interactionMs: 0, active: false }));
  assert.equal(r.state, "UNKNOWN_EXIT");
  assert.equal(r.departure, "Not recorded");
  assert.equal(r.total, "Unknown");
  assert.ok(!r.total.includes("0"));
});

test("D no event data: nothing to show (the card prints 'Visit timing not available')", () => {
  assert.deepEqual(sortedVisits(undefined), []);
  assert.deepEqual(sortedVisits(null), []);
  assert.deepEqual(sortedVisits([v({ openedAt: "garbage" })]), []);
});

test("E several visits: newest first, each keeps its own person / session and times", () => {
  const a = v({ openedAt: "2026-12-17T05:00:00.000Z", sessionId: "a", person: { id: "1", name: "Arun", type: "VENDOR" } });
  const b = v({ openedAt: "2026-12-17T09:00:00.000Z", sessionId: "b" });
  const list = sortedVisits([a, b]);
  assert.equal(list[0]!.sessionId, "b");
  assert.equal(list[1]!.person.name, "Arun");
  assert.equal(visitState(list[1]!), "COMPLETED");
});

test("a part of the visit without an exit is called out; formatting helpers", () => {
  assert.ok(visitRows(v({ unknownSegments: 1 })).note);
  assert.equal(durationText(30_000), "less than 1 min");
  assert.equal(durationText(65 * 60_000), "1 h 5 min");
  assert.equal(istTime("2026-12-17T18:30:00.000Z"), "18 Dec 2026, 12:00 AM");
});
