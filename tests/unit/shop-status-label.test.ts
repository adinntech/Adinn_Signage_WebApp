import assert from "node:assert/strict";
import { test } from "node:test";
import { shopStatusLabel as label } from "@/lib/shop-visit";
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
