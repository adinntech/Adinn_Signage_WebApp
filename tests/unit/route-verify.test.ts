import { test } from "node:test";
import assert from "node:assert/strict";
import { apiStatusText, distanceRows, gapNeedsReview, gapReviewBody, gapReviewProblem, km } from "@/lib/route-verify";

test("distances stay separate and show Not requested for Google results never fetched", () => {
  const rows = distanceRows({ distances: { rawGpsM: 12345, unverifiedGapM: 2000, opsApprovedM: 13345, approvedGapM: 1000, stationaryMs: 90 * 60000, excludedStayUpdates: 3, roadMatchedM: null, roadMatchedAt: null, estimatedM: 15000, estimatedAt: null } });
  const by = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  assert.equal(by.raw, "12.35 km");
  assert.equal(by.roads, "Not requested");
  assert.equal(by.estimate, "15.00 km");
  assert.equal(by.gap, "2.00 km");
  assert.equal(by.approved, "13.35 km");
  assert.equal(by.stationary, "1 h 30 min");
  assert.equal(km(null), "Not available");
});

test("configuration wording never needs a key value", () => {
  assert.equal(apiStatusText({ mode: "GOOGLE", status: "CONFIGURATION_REQUIRED", dailyRequests: 200, setup: "Set GOOGLE_ROADS_API_KEY ..." }).setup, "Set GOOGLE_ROADS_API_KEY ...");
  assert.equal(apiStatusText({ mode: "OFF", status: "DISABLED", dailyRequests: 200, setup: null }).tone, "off");
  assert.match(apiStatusText({ mode: "MOCK", status: "MOCK", dailyRequests: 200, setup: null }).label, /not Google/);
});

test("gap review mirrors the server rules", () => {
  assert.equal(gapReviewProblem({ status: "", distanceKm: "", note: "" }), "Choose a decision.");
  assert.match(gapReviewProblem({ status: "NOT_TRAVEL", distanceKm: "", note: "abc" })!, /5 characters/);
  assert.match(gapReviewProblem({ status: "VERIFIED_TRAVEL", distanceKm: "", note: "drove to shop" })!, /distance/);
  assert.match(gapReviewProblem({ status: "VERIFIED_TRAVEL", distanceKm: "-1", note: "drove to shop" })!, /between/);
  assert.equal(gapReviewProblem({ status: "VERIFIED_TRAVEL", distanceKm: "3.25", note: "drove to shop" }), null);
  assert.deepEqual(gapReviewBody({ status: "VERIFIED_TRAVEL", distanceKm: "3.25", note: " drove to shop " }), { status: "VERIFIED_TRAVEL", distanceM: 3250, note: "drove to shop" });
  assert.deepEqual(gapReviewBody({ status: "NOT_TRAVEL", distanceKm: "9", note: "phone at shop" }), { status: "NOT_TRAVEL", note: "phone at shop" });
  assert.equal(gapNeedsReview({ reason: "STATIONARY", status: "UNREVIEWED" }), false);
  assert.equal(gapNeedsReview({ reason: "NO_EVIDENCE", status: "UNRESOLVED" }), true);
  assert.equal(gapNeedsReview({ reason: "NO_EVIDENCE", status: "NOT_TRAVEL" }), false);
});

test("raw route is cut at each gap and never bridged", async () => {
  const { rawRuns } = await import("@/lib/route-verify");
  const t = (m: number) => new Date(Date.UTC(2026, 11, 28, 9, m)).toISOString();
  const pts = [0, 1, 2, 40, 41, 80].map((m) => ({ at: t(m) }));
  const runs = rawRuns(pts, [{ from: t(2), to: t(40) }, { from: t(45), to: t(80) }]);
  assert.deepEqual(runs.map((r) => r.length), [3, 2, 1]);
  assert.deepEqual(rawRuns(pts, []).map((r) => r.length), [6]);
});

test("petrol approved distance: odometer by default, a different figure needs a reason", async () => {
  const { approvedDistanceInput } = await import("@/lib/petrol-distance");
  assert.deepEqual(approvedDistanceInput(27, "27.00", ""), { ok: true, changed: false, km: 27, problem: null });
  assert.equal(approvedDistanceInput(27, "25.5", "").ok, false);
  assert.equal(approvedDistanceInput(27, "25.5", "gap not travelled").ok, true);
  assert.equal(approvedDistanceInput(27, "25.555", "reason ok").ok, false);
  assert.equal(approvedDistanceInput(27, "", "").ok, false);
  assert.equal(approvedDistanceInput(27, "6000", "too much").ok, false);
});

test("automatic road match status in words; never queued = Not requested", async () => {
  const { autoMatchText } = await import("@/lib/route-verify");
  assert.equal(autoMatchText(null), "Not requested");
  assert.equal(autoMatchText({ state: "QUEUED" }), "Waiting for road matching");
  assert.match(autoMatchText({ state: "BUDGET_DEFERRED", attempts: 0 }), /limit reached/);
  assert.match(autoMatchText({ state: "RETRY_PENDING", attempts: 2, lastRunAt: "2026-12-29T04:30:00Z" }), /attempt 2 · .*10:00.*IST/i);
});

test("route-match polling only for active states; event filter is per session; expired text", async () => {
  const { matchPollInterval, isMatchEventFor } = await import("@/lib/route-verify");
  const { autoMatchText } = await import("@/lib/route-verify");
  for (const s of ["QUEUED", "PROCESSING", "RETRY_PENDING"]) assert.equal(matchPollInterval({ autoMatch: { state: s } }), 30_000);
  for (const s of ["COMPLETED", "PARTIAL", "FAILED", "BUDGET_DEFERRED", "NO_MOVEMENT", "DISABLED"]) assert.equal(matchPollInterval({ autoMatch: { state: s } }), false);
  assert.equal(matchPollInterval(undefined), false);
  assert.equal(matchPollInterval({ autoMatch: null }), false);
  assert.equal(isMatchEventFor({ v: 1, projectId: "p", sessionId: "s", state: "COMPLETED" }, "p", "s"), true);
  assert.equal(isMatchEventFor({ v: 1, projectId: "p", sessionId: "other" }, "p", "s"), false);
  assert.equal(isMatchEventFor({ v: 2, projectId: "p", sessionId: "s" }, "p", "s"), false);
  assert.equal(isMatchEventFor(null, "p", "s"), false);
  const t = autoMatchText({ state: "COMPLETED", expired: true });
  assert.match(t, /expired after 30 days/);
  assert.match(t, /Recorded GPS is still available/);
});
