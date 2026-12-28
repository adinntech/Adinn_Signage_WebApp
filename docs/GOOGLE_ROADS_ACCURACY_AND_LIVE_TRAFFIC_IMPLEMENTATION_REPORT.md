# Google Roads accuracy, live traffic and road-aligned tracking

Date: 28 December 2026. Nothing was committed, deployed or switched on. No paid Google request was sent.

## Before this can go live

1. **Asset-tracking licence.** Google's Roads API policy says an asset-tracking application "may be required to purchase an asset tracking license". Tracking recce people may fall under this. Ask Google or the Maps reseller in writing first.
2. **Paid use needs approval.** `GOOGLE_ROADS_MATCH` and `GOOGLE_ROUTES_ESTIMATE` are `OFF` by default. The orange road route appears only after Roads matching is on and Operations requests a match for the session.
3. **Real test.** Match quality has been tested with made-up answers only, not with Google's real answers.

## 1. Current architecture

Kotlin service → encrypted phone queue → `POST /recce/tracking/device-fixes` → MongoDB `LocationFix` (raw, never edited) → derived views for the web app.

| Result | Source | Stored in |
|---|---|---|
| Raw GPS | Phone | `LocationFix` |
| Actual GPS Road-Matched Route | Roads API `snapToRoads` | `RoadMatch`, 30-day expiry |
| Estimated Road Route | Routes API `computeRoutes` | `EstimatedRoute`, 30-day expiry |
| Per-pair estimated road ("Load Estimated Route") | Routes API | Not stored |

GPS fields: accuracy, provider, speed, bearing, motion state, capture reason, sequence, session and device are carried from Kotlin through the upload to the server. This was checked by reading the code. The config version is locked on the session, not on each reading.

## 2. Road matching before this change

Correct already: endpoint, point order, `interpolate=true`, at most 100 points a request, 5-point overlap, no matching across time gaps, stationary updates and heartbeats left out, daily request limit, server-side key, repeat clicks reuse the stored result.

Not correct:

- **Batch joins lost road geometry.** Road points between the last shared reading and the first new one were dropped, so the route became a straight line at each join.
- **No quality check.** Every answer from Google was drawn as the actual route.
- **Speed, bearing and accuracy were not used** to judge the match.
- **A failed retry hid the earlier good result.**
- **No retry** for a timeout or a 5xx answer.

## 3. Why the line is offset from the road

The line in the first screenshot joins recorded readings with straight lines. It is not a road match. On a bend, a straight line leaves the road.

## 4. Root cause by layer

| Layer | Finding |
|---|---|
| Phone | GPS is requested every 10 s, but only the most accurate reading of each 30 s window is judged and can be stored. At 40 km/h that is about 330 m between points. Google advises 300 m or less. |
| GPS | Normal error of 5–20 m is wider than the distance between two carriageways. |
| Backend | Join fault and missing quality check (section 2). Matching is off by default. |
| Web | Raw lines were the main thing drawn. The matched route was only in the Verify route window. |

The 10 s request is a target. Android may deliver less often. Real intervals were not measured, because that needs stored production readings or a phone.

## 5. Improvements

**Before the request**

- Readings worse than 100 m are not sent. Readings of 50–100 m are sent, but their sections are marked uncertain.
- Repeated positions are removed. An out-and-back jump is removed only when that reading is clearly less accurate than its neighbours, so real U-turns stay.
- The path is split where readings are more than 1 km apart, as well as at time gaps.

**After the answer**, each section is graded:

| Grade | Meaning | On the map |
|---|---|---|
| HIGH | Agrees with the readings | Solid orange |
| MEDIUM | Offset near the accuracy limit, or readings over 300 m apart | Solid orange |
| LOW | Does not agree with the readings | Grey dashed line between raw readings |

A section is LOW when any of these is true: accuracy over 50 m, road further away than the accuracy allows, heading differs by more than 60° above about 11 km/h, road much longer than the straight distance, speed over 150 km/h, one reading jumps to a neighbouring road and back, no road found for a reading, or two requests chose different roads.

The road-matched distance now counts HIGH and MEDIUM sections only. LOW distance is shown separately. This also applies to the road-matched figure on the petrol claim screen, which stays informational: approval rules, odometer photos and claim amounts are unchanged.

These limits are starting values. Check them against real routes before relying on them.

## 6. Roads request handling

- Batches join on a reading that both requests matched, so the road shape is kept.
- One retry for timeout, network or 5xx, counted in the daily limit. Quota (429) and refused requests are not retried.
- Results have processing version 2. Older results stay stored, are marked outdated and are drawn as uncertain until matched again.
- New readings after a match also mark it outdated.

`snapToRoads` accepts coordinates only and returns no confidence and no alternative roads. The grades are our own check. Choosing between candidate roads is not possible with this API.

## 7. Estimated route

Still separate, dashed purple, and labelled as not travelled. It now asks for the detailed line shape so it follows the road.

Traffic-aware travel time is possible in the Routes API but was not added. It is billed at the higher Pro rate and describes traffic now, not during the recce.

## 8. Traffic layer

The Maps JavaScript API supports it. A **Traffic** button was added to the Route & Travel map and the comparison window, off by default. Routes keep their own colours.

Google shows it only in some regions and gives no signal when an area has no data, so the screen says "where Google has data". No separate price for the layer was found in Google's price list.

## 9. API security and cost

- Roads and Routes requests are sent only by the server, with the key in a header. The key is never in an address, answer or log.
- Only Operations, Recce Coordinator and Super Admin can request a match. Limits: 10 requests a minute per person, 200 Roads and 100 Routes requests a day by default.
- Not checked: whether the APIs are enabled, key restrictions, quota and billing. These need access to the Google Cloud console.
- Environment files were not opened during this work.

| API | Price per 1,000 | Free each month |
|---|---|---|
| Roads, Route Traveled | $10 | 5,000 |
| Compute Routes Essentials | $5 | 10,000 |
| Compute Routes Pro (traffic, or more than 10 stops) | $10 | 5,000 |

Example: 4 hours of movement at one point every 30 s is 480 points, or about 6 Roads requests, plus one for each extra stretch after a gap.

## 10. Google policy review

Pages read on 28 December 2026. This is not legal advice.

| Question | Finding |
|---|---|
| Can snapped coordinates be stored? | Yes, latitude and longitude for up to 30 consecutive days. |
| Can matched geometry be kept 30 days? | Yes, as coordinates. The database removes it automatically. |
| Can Google distance, duration or encoded lines be stored? | No permission found. They are not stored. |
| Attribution | Needed. No extra text is needed on a Google map that already shows it. |
| Must it be shown on a Google map? | It may be shown without a map, but never with a non-Google map. |
| Asset-tracking licence | **May be required. Open.** |
| Consent | The terms require advance notice and express, revocable consent for location. Confirm the app's wording covers this. |

Sources: [Roads policies](https://developers.google.com/maps/documentation/roads/policies), [Snap to Roads](https://developers.google.com/maps/documentation/roads/snap), [service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), [platform terms](https://cloud.google.com/maps-platform/terms), [prices](https://developers.google.com/maps/billing-and-pricing/pricing), [traffic layer](https://developers.google.com/maps/documentation/javascript/trafficlayer).

## 11. Files changed

**Backend**
- `src/modules/project-lifecycle/road-quality.ts` (new): filter, split and grading rules
- `src/modules/project-lifecycle/route-verify.service.ts`: joins, retry, grading, answers
- `src/modules/project-lifecycle/tracking-evidence.model.ts`: added fields, no migration needed
- `tests/road-quality.test.ts` (new), `tests/tracking-gps-phases.test.ts`

**Web app**
- `lib/route-verify.ts`, `lib/api/recceSessions.ts`
- `components/project-tracking/tracking-map.tsx`, `route-verification.tsx`, `overall-tracking.tsx`
- `tests/unit/route-verify-layers.test.ts` (new), this report

**Mobile:** no changes.

## 12. Test results

| Check | Result |
|---|---|
| Backend app typecheck | Clean |
| Backend typecheck including test files | 16 errors, the same number as before this work, none in files changed here |
| New `road-quality.test.ts` | 14 of 14 pass |
| `tracking-gps-phases.test.ts` (one test added) | 28 of 28 pass |
| Full backend suite | 2,094 pass, 125 fail (29 of 150 files) |
| Web typecheck; lint on changed files | Clean |
| Web unit tests | 194 of 194 pass |
| Web production build | Succeeds |
| Flutter tracking tests (6 files) | 141 of 141 pass |

**The 125 backend failures.** The 29 failing files were run again on a copy of the last commit, without this work. 124 of the 125 tests fail there too. One of them, in `tracking-route-job-events.test.ts`, is in the tracking area and gives the same error on both.

The remaining one is `recce-19steps.test.ts`, scenario C (two reviewers approve at the same moment). With this work it failed in 3 of 4 runs of the file; on the original code it passed in all 4. Other same-moment tests in that file also fail on the original code (scenario F in 2 of 3 repeat runs, step 19 in all 3), and the approval steps it tests do not use the files changed here. It is therefore most likely an existing timing problem, but this is not proven.

## 13. Real API verification

Not done. Google answers in the tests are simulated.

## 14. Real-device verification

Not done. The map screens were also not checked by eye in a browser.

## 15. Remaining limitations

- Stored readings stay about 30 s apart while moving. Storing the 10 s readings would improve matching most, but it changes an approved tracking rule and needs a decision.
- Opposite carriageways, service roads and flyovers close together cannot always be told apart.
- Sessions with 10-minute capture will mostly be unmatched.
- The match covers a whole session. The Route & Travel map shows it when one session is selected.
- The estimated route is for the whole session and does not follow the day filter.
- The GPS Tracking Master Plan was not found on this computer, so it was not updated. Section 16 has text to add to it.

## 16. Text for the GPS Tracking Master Plan

> **Road matching v2 (28 Dec 2026).** Roads matching now filters input, keeps road shape at batch joins and grades every section. Uncertain sections are shown with raw GPS and are not counted. Route & Travel has separate layer buttons, including current traffic. Tracking rules are unchanged. Open: asset-tracking licence, approval for a paid test, limits checked on real routes, decision on storing 10 s readings.

## 17. Rollout and rollback

Deploy the backend before the web app. With an older backend, the web app shows matches as uncertain because they have no grades.

To roll back, set `GOOGLE_ROADS_MATCH=OFF` to stop new requests, or revert the files in section 11. No database change has to be undone. Version 2 results expire within 30 days.
