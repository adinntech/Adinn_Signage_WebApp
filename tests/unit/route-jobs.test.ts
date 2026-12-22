import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobsWaiting, parseRouteJobs } from "@/lib/route-state";

const jobs = { pending: 1, processing: 1, ready: 2, retryPending: 1, failed: 1, finalized: 3, lastProcessedAt: "2026-12-22T05:00:00.000Z", lastRequestAt: null, finalization: "FINALIZING" };

test("jobs parsed only when the server says route jobs are on", () => {
  assert.equal(parseRouteJobs(null), null);
  assert.equal(parseRouteJobs({ sessionId: "s", enabled: false }), null); // older server: no jobs
  assert.equal(parseRouteJobs({ jobsEnabled: false, jobs }), null);
  const j = parseRouteJobs({ jobsEnabled: true, jobs })!;
  assert.deepEqual(j, { ...jobs });
  assert.equal(jobsWaiting(j), 3);
});

test("bad values never invent counts, times or states", () => {
  const j = parseRouteJobs({ jobsEnabled: true, jobs: { pending: -2, processing: "x", ready: Number.NaN, failed: 2.7, lastProcessedAt: "nope", finalization: "DONE" } })!;
  assert.equal(j.pending, 0); assert.equal(j.processing, 0); assert.equal(j.ready, 0); assert.equal(j.failed, 2);
  assert.equal(j.lastProcessedAt, null); assert.equal(j.finalization, "SESSION_ACTIVE");
});

test("job status UI makes no road request and no mutation", () => {
  const src = readFileSync(new URL("../../components/project-tracking/route-generation.tsx", import.meta.url), "utf8");
  for (const bad of ["fetch(", "useMutation", "road-route", "api<", "useQuery"]) assert.equal(src.includes(bad), false, bad);
});
