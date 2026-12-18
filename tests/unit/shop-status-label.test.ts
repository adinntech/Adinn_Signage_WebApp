import assert from "node:assert/strict";
import { test } from "node:test";
import { shopStatusLabel as label, shopTone } from "@/lib/shop-visit";
const FB = { SUBMITTED: "Submitted / Completed", REWORK: "Rework Required", PENDING: "Pending" } as const;
const shopStatusLabel = (s: { status: keyof typeof FB; recceStatus?: string | null }) => label(s, FB[s.status]);

test("approved = Completed, submitted / under review = Submitted, older server keeps the old label, other states unchanged", () => {
  assert.equal(shopStatusLabel({ status: "SUBMITTED", recceStatus: "APPROVED" }), "Completed");
  assert.equal(shopStatusLabel({ status: "SUBMITTED", recceStatus: "SUBMITTED" }), "Submitted");
  assert.equal(shopStatusLabel({ status: "SUBMITTED", recceStatus: "UNDER_REVIEW" }), "Submitted");
  assert.equal(shopStatusLabel({ status: "SUBMITTED" }), "Submitted / Completed");
  assert.equal(shopStatusLabel({ status: "REWORK", recceStatus: "REWORK_REQUIRED" }), "Rework Required");
  assert.equal(shopStatusLabel({ status: "PENDING", recceStatus: "IN_PROGRESS" }), "Pending");
});

test("section colour: approved green; any rework or not submitted red; submitted and waiting for review light orange", () => {
  assert.equal(shopTone({ status: "SUBMITTED", recceStatus: "APPROVED" }), "green");
  assert.equal(shopTone({ status: "SUBMITTED", recceStatus: "SUBMITTED", reworkUnits: 0 }), "orange");
  assert.equal(shopTone({ status: "SUBMITTED", recceStatus: "UNDER_REVIEW" }), "orange");
  assert.equal(shopTone({ status: "SUBMITTED", recceStatus: "UNDER_REVIEW", reworkUnits: 1 }), "red"); // one unit sent back, others still to review
  assert.equal(shopTone({ status: "REWORK", recceStatus: "REWORK_REQUIRED" }), "red");
  assert.equal(shopTone({ status: "PENDING" }), "red");
  assert.equal(shopTone({ status: "NOT_STARTED" }), "red");
  assert.equal(shopTone({ status: "SUBMITTED" }), "orange"); // older server: never claimed complete
  assert.equal(label({ status: "SUBMITTED", recceStatus: "UNDER_REVIEW", reworkUnits: 2 }, "x"), "Submitted · Rework on 2 units");
  assert.equal(label({ status: "SUBMITTED", recceStatus: "UNDER_REVIEW", reworkUnits: 1 }, "x"), "Submitted · Rework on 1 unit");
});
