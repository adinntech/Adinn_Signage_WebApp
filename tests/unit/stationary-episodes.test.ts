import { test } from "node:test";
import assert from "node:assert/strict";
import { anchorMarkers, endText, episodeDurationMs, episodesInDay, episodeSyncText, pendingRaw, type StationaryEpisode } from "@/lib/stationary-episodes";
import { captureLabelFor } from "@/lib/tracking-dashboard";

const ep = (x: Partial<StationaryEpisode> = {}): StationaryEpisode => ({
  episodeId: "ep-1", startedAt: "2026-12-28T05:00:00.000Z", endedAt: "2026-12-28T07:00:00.000Z", endReason: "DEPARTED", radiusM: 25, state: "ENDED", sync: "SYNCED", anchor: null,
  rawReported: 720, rawReceived: 720, rawPending: 0, checkpoints: 12, checkpointsCaptured: 12, lastCheckpointAt: "2026-12-28T07:00:00.000Z", lastValidGpsAt: "2026-12-28T07:00:00.000Z", ...x,
});
const running = ep({ endedAt: null, endReason: null, state: "ACTIVE_STATIONARY", sync: "ON_PHONE", rawReceived: 0, rawPending: 720 });

test("a finished two-hour stop: duration, end and sync", () => {
  assert.equal(episodeDurationMs(ep(), "2026-12-28T09:00:00.000Z"), 7_200_000);
  assert.equal(endText(ep()), "Moved away");
  assert.equal(episodeSyncText(ep()), "Synced");
});
test("a running stop counts up to now and its readings are on the phone, not lost", () => {
  assert.equal(episodeDurationMs(running, "2026-12-28T05:30:00.000Z"), 1_800_000);
  assert.equal(endText(running), "Ongoing");
  assert.match(episodeSyncText(running), /720 on the phone/);
});
test("an ended stop with missing readings or no end time is shown as such", () => {
  assert.match(episodeSyncText(ep({ sync: "PENDING_SYNC", rawReceived: 300, rawPending: 420 })), /420 not received yet/);
  const open = ep({ endedAt: null, endReason: null });
  assert.equal(episodeDurationMs(open, "2026-12-28T09:00:00.000Z"), null);
  assert.equal(endText(open), "End time not received");
});
test("day filter and pending total", () => {
  assert.equal(episodesInDay([ep(), running], "2026-12-28").length, 2);
  assert.equal(episodesInDay([ep()], "2026-12-29").length, 0);
  assert.equal(episodesInDay([running], "2026-12-29").length, 1);
  assert.equal(pendingRaw([ep(), running]), 720);
});
test("anchor markers: only a known anchor is drawn, the circle follows its own switch", () => {
  const withAnchor = ep({ anchor: { at: "2026-12-28T05:00:00.000Z", lat: 1, lng: 2, accuracy: 8 } });
  const on = anchorMarkers("s", "Person", [withAnchor, running], true);
  assert.equal(on.length, 1);
  assert.equal(on[0]!.radiusM, 25);
  assert.equal(anchorMarkers("s", "Person", [withAnchor], false)[0]!.radiusM, null);
});
test("config v4 wording", () => assert.match(captureLabelFor("MOTION", 4), /v4.*10 sec.*25m/));
