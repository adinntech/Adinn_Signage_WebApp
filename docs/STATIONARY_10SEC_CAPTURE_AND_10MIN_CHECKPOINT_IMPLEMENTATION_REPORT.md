# Stationary 10-second GPS capture and 10-minute checkpoints: implementation report

Date: 28 December 2026. Scope: mobile app, backend, WebApp (Recce Sessions → Route & Travel). Nothing is committed, deployed or switched on.
No coordinates, keys or personal details appear in this report.

**In short:** a new tracking rule set, *config v4*, reads GPS every 10 seconds both moving and stopped. Readings taken at a stop are encrypted on the phone and uploaded after the person leaves. The WebApp shows each stop, its 10-minute checkpoints and what is still waiting on the phone. It is **off by default** and has not been tried on a real phone.

## 1. Current architecture

| Part | What it does |
|---|---|
| Phone (Kotlin foreground service) | Collects GPS, decides moving / stationary, keeps encrypted queues, uploads |
| Backend | Validates and stores fixes, checkpoints, stop summaries and raw readings; builds the session view |
| WebApp | Displays what the backend returns; makes no tracking decision |

Each session is stamped with a config version at Start and keeps it until End. v1 is 50 m rules, v2 and v3 are 25 m plus a 10 m margin, v4 is new. The encrypted queues, the 10-minute scheduler and the checkpoint table already existed in v3.

## 2. Root cause

**Why captures appear about 10 minutes apart.** The server defaults are `TRACKING_CAPTURE_MODE=INTERVAL` and `TRACKING_CONFIG_VERSION=1`. That combination records one reading every 10 minutes by design. Config v2 also sends its stationary update every 10 minutes. The production values were not read, so confirm them on the server.

**Why stops had no detail.** v3 sampled a stop every 30 seconds, kept at most 2,000 samples and never uploaded them.

Three faults found on the way and fixed:

1. The uploader stopped when only checkpoints were waiting.
2. After a service restart, a late GPS fix ended the stop and restarted the 10-minute schedule.
3. Checkpoints and summaries still waiting at End were not sent until the next session.

## 3. 10-second stationary capture

- GPS and network location are requested every 10 seconds, moving and stopped. One reading per interval is kept; none is averaged or invented.
- Network location is used only while GPS gives nothing usable, for example inside a shop.
- At a stop, each usable reading (accuracy 50 m or better) is saved with its own time, accuracy, stop ID and position number.
- Two hours at a shop gives about 720 readings and 12 checkpoints.

## 4. Encrypted local storage

- Each reading is encrypted with the existing Android Keystore AES-GCM key before it is written.
- Files hold 500 readings each. A reading is removed only after the server has answered for it.
- The store holds 60,000 readings, roughly three weeks of 8-hour days with no connection. When it is full, new readings are refused and reported; old ones are never dropped.
- Damaged lines and refused batches are set aside, not deleted.
- Unit tests use a stand-in cipher. Real Keystore encryption still needs a check on a phone.

## 5. 25 m movement logic

- New sessions use **exactly 25 m**, as decided on this task. v2 and v3 keep their extra 10 m margin.
- One reading beyond 25 m is never enough. A second must confirm it, and the distance must exceed the reading's own accuracy.
- **Trade-off:** indoor GPS often drifts 20 to 40 m. An exact limit can therefore split one shop visit into several stops or show short false movement. Watch this in the pilot. Restoring the margin is one value, `departureMarginM`, set in both the backend and the app.

## 6. Stationary episode lifecycle

```
Moving ──2 min within 25 m──► Stationary (anchor set)
Stationary ──every 10 s──► encrypted reading on phone
           ──every 10 min──► checkpoint sent to server
           ──2 readings beyond 25 m──► stop closed ► readings uploaded ► Moving
           ──End session──► stop closed ► readings uploaded ► GPS off
```

A service restart during a stop continues the same episode. Force Stop and reboot behaviour is unchanged: tracking does not restart silently.

## 7. 10-minute checkpoint scheduler

- Boundaries count from the start of the stop: 10, 20, 30 minutes and so on.
- The first valid reading at or after a boundary, and before the next one, fills it. Scheduled and captured times are stored separately.
- With no valid reading after 60 seconds the checkpoint is sent as pending or GPS weak. If the window closes empty, it is shown as failed. A location is never made up.

## 8. Offline batch sync

- Raw readings go in batches of 100, separate from route points and checkpoints. Readings of the stop still in progress stay on the phone.
- Retries are safe: a repeated reading is recognised and not stored twice.
- Late uploads are accepted by capture time, even after End. After End the app only sends what was already saved; it collects nothing.
- An older server that does not announce raw upload support is never sent raw readings.

## 9. Backend model and API changes

All changes are additive. There is no migration.

- New collection `StationaryObservation`; stop ID and reading count added to summaries, reading count added to checkpoints.
- The existing device upload accepts `stationaryObservations`. It checks session, time, accuracy, coordinates, config version and position number.
- Each session in the overall-route answer now has `stationaryEpisodes`.
- New endpoint, paged, for Operations, Coordinator and Super Admin only:
  `GET /recce-review/tracking/projects/:projectId/sessions/:sessionId/stationary-episodes/:episodeId/observations`
- Raw readings follow the existing retention settings (90 days, purge off by default) and are removed when their project is deleted.
- In v4, readings at a stop add no travel distance.

## 10. WebApp UI changes

```
Route & Travel
├─ Cards   Total Travel Distance | Estimated Travel Time | Stationary Time | Unknown / GPS Gap Time
│          Stationary Episodes | Stationary Checkpoints 12/12 | Pending Stationary Raw Sync 0
├─ Period table        Stationary ─ Movement ─ Stationary … (movement after a stop is its own row)
├─ Stops               Person·Session | Started | Ended | Duration | Status | Checkpoints
│   └─ ▼ (Operations)  Last checkpoint | Last valid GPS | Readings 720/720 | Sync
│        No. | Captured | Coordinates | Accuracy | Source | Received      (100 per page)
├─ Checkpoint table    Sequence | Scheduled | Captured | Accuracy | From anchor | Sync | Status
└─ Map                 orange road route · blue GPS dots · green square A = stop anchor
                       green numbered triangles = checkpoints · green 25 m circle · red dashed = gap
```

- "Status" (is the person there) and "Sync" (have the readings arrived) are separate columns.
- Raw stop readings are never drawn on the map and load only when a row is opened.
- Checkpoints, circle and the other layers have their own switches.
- Checkpoint markers changed from teal to green for v3 sessions too.
- A stop first appears with its first 10-minute checkpoint, or when the person leaves.

### Mind map

```
Recce session
├─ Moving        every 10 s → route points → upload → road match → orange route + distance
├─ Stationary    within 25 m
│  ├─ every 10 s   → encrypted on phone → uploaded after the stop → expandable list
│  └─ every 10 min → checkpoint now      → green marker + table
├─ Weak / no GPS → pending or failed checkpoint, gap; no invented point
└─ End           → last upload → GPS off
```

## 11. Road matching

- Only movement points are candidates for road matching. Stops and gaps are never matched or counted as distance. A red dashed gap line marks missing data; it is not travelled route.
- v4 records about three times as many moving points as before, which gives road matching more to work with. Billable Google Roads requests can rise by a similar factor.
- Google's terms for asset tracking still need a licence answer before production use. No real Google request was made.

## 12. Test results

| Check | Result |
|---|---|
| Android unit tests (all) | 196 of 196 pass, including 16 new v4 tests |
| Flutter tracking tests (7 files) | 145 of 145 pass, including 1 new test; the full app suite was not run |
| Backend typecheck | Clean |
| Backend raw-reading tests | 7 of 7 pass |
| Backend full suite | 2,101 pass, 125 fail (30 of 151 files) |
| WebApp unit tests | 200 of 200 pass, including 6 new tests |
| WebApp typecheck and production build | Pass |
| WebApp lint | No problem in changed files; 2 errors in files this work did not touch |

**The 125 backend failures.** 124 also fail on the code as it was before this work. The other is `capture-on-demand.test.ts`, where two users ask for a location at the same moment. It failed once in the full run and then passed in 4 of 4 repeat runs. The code it tests was not changed, so a timing problem is the likely cause, but this is not proven.

**Not covered by automated tests:** the drawn map, the layer switches and the live screen. The WebApp tests cover the calculations and marker data behind them.

## 13. Real-device verification

**Not done.** No phone, real GPS, real Google response or browser session was used. Check these before release:

1. Two hours inside a shop: about 720 readings, 12 checkpoints, one stop.
2. Walk out: the stop closes, readings upload, movement starts as a new section.
3. Two hours in flight mode, then reconnect: nothing lost, nothing doubled.
4. End while offline, reopen the app online: the waiting readings arrive.
5. Screen off for an hour, on at least one phone with aggressive battery saving.
6. Battery use over a full day, compared with v3.

## 14. Remaining limitations

- Reading GPS every 10 seconds all day uses more battery and data. The amount is not measured.
- Android may delay readings while the phone sleeps, so 720 is a target, not a guarantee.
- "Pending" covers readings still on the phone and readings the phone could not keep. The server cannot tell them apart.
- v3 is unchanged: its 30-second check yields roughly one reading per 40 seconds in practice.
- The GPS Tracking Master Plan file was not found on this machine, so it was not updated. Text to paste into it:

> **Config v4 (stationary evidence).** GPS every 10 s moving and stationary. Movement limit exactly 25 m, confirmed by a second reading. Stationary readings are encrypted on the phone and uploaded in batches of 100 after the stop. A checkpoint is sent every 10 minutes, with a real reading or marked pending. Stationary readings are evidence only: no distance, no road matching. Applies only to sessions started with v4. Status: built and unit-tested, off by default, real-device pilot pending.

## 15. Switching on and rollback

**Switch on:** deploy the backend, then the WebApp, then install the new app build. After that set `TRACKING_CAPTURE_MODE=MOTION` and `TRACKING_CONFIG_VERSION=4` on the server and restart it. Only sessions started afterwards use v4. An older app keeps its own version.

**Roll back:** restore the previous `TRACKING_CONFIG_VERSION`. New sessions use the old rules; running v4 sessions finish as v4. Keep the new backend deployed until phones have sent their waiting readings, because an older backend cannot receive them. No data needs to be changed or deleted.
