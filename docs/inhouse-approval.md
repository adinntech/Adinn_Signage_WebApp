# Recce Plan Approval (Operation Head / CMD) – Business Flow Reference

How a recce plan made by the Recce Engine is approved and sent to the recce mobile app.
Updated 2026-12-10: no amount limit; mode only; bulk approve; filters; staff workload; automatic mobile assign.

Backend: `src/modules/costing/planApproval.service.ts`, `planVersion.model.ts`, `costing.service.ts` (`autoAssignApproved`), `src/modules/inhouse-approval/`.

## 1. Roles

| Role | Sees | Does |
|---|---|---|
| Operations | Own projects | Runs the Recce Engine, picks in-house staff (or splits an area) and vendors, sends for approval, re-plans rejected lines |
| Operation Head (`OPERATION_HEAD`) | All projects | Approves (one by one or in bulk), rejects (one by one, with reason), changes the vendor, suggests a vendor for a rejected in-house line |
| CMD (`CMD`) | All projects | In Head + CMD mode: approves (one by one or in bulk) or rejects every line after the Head |
| Admin | – | Sets the approval mode (`/admin/inhouse-approval`) |

The first Operation Head and the first CMD can create their account from the register page; after that the option is hidden and more accounts are added with `scripts/set-user-role.ts`.

## 2. Approval mode (no amount limit)

| Mode | Who approves each line (in-house and vendor) |
|---|---|
| `HEAD_ONLY` – Operation Head only | Operation Head. Head approval is final. |
| `HEAD_CMD` – Operation Head + CMD | Operation Head, then CMD. Both are needed for every line, whatever the amount. |

- The old per-employee limit (₹5000) is not used any more. It stays in the database only for old versions and the change history.
- The mode is read when Operations sends a version. Lines already sent keep the rule they were sent with.
- Head and CMD must be two different people for the same line.
- Every mode change is saved in the history (old value, new value, who, when).

## 3. Flow

1. Operations runs the Recce Engine (step 2 "Compare & choose"): in-house or vendor per area, and saves.
2. Step 3 "In-house people": picks the in-house staff for each in-house area. One area can be split between several staff; every shop must belong to exactly one person.
   - Each person shows their work in hand (section 6), so the choice is based on their history.
3. **Send for Approval** creates a new version (V1, V2, …). Lines:
   - one line per in-house person (amount = area in-house total × their shop share),
   - one line per vendor area.
4. Operation Head decides each line, one by one or with **Select all / Approve selected**:
   - **Approve**
   - **Reject** (one by one, reason required). For an in-house line the Head may suggest a vendor; Operations decides.
   - **Change vendor** (vendor lines): new vendor, amount at that vendor's rate. In Head + CMD mode it then goes to CMD.
5. Head + CMD mode: CMD decides each line the Head approved, one by one or with **Select all / Approve selected**.
6. **Final approval → mobile app automatically** (section 5).

## 4. After a rejection (reallocation)

- A rejection by the Head or CMD shows to Operations (notification, red banner, rejected areas first in step 2 with the reason, who rejected and the Head's suggested vendor).
- **Reassign in step 4 (Allocate shops)**: a "Rejected areas" panel lists each rejected line. "Reassign" opens a drawer with the recce engine's list for that area:
  - in-house staff with their work in hand, or vendors priced for the area (works here / nearest / lowest cost, Head's suggestion and the engine pick marked);
  - this works even while other lines still wait for approval; no need to go back or run the engine again;
  - a split in-house share can go only to another person (a vendor needs the whole area).
- **Locked areas**: an area with an approved or waiting line cannot be given to someone else (`/cost/choose` → 409), and the recce engine cannot replace the plan ("Use this plan" → 409) while such lines exist.
- **Use suggested vendor** in step 2 still works for a rejected area.
- "Send for Approval" is enabled once every rejected area is reassigned → a new version.
  - Unchanged lines that were approved stay approved ("Same").
  - Changed or new lines need a fresh decision.
  - Shops of approvals that no longer stand are taken back from the phone.

## 5. Automatic mobile assign

When the final approval is given (Head only mode: the Head; Head + CMD mode: CMD):

- **Vendor area:** goes out when its line is approved.
- **In-house area, person by person:** each finally approved person's own shops go out at once, even if another person of the same split area is rejected or still waiting. That person's shops stay off the phone until their line (or the reassigned one) is approved.
- The "Give the shops to a recce mobile login" table shows the waiting / rejected people of a split area ("Waiting for Head / CMD", "Rejected · reassign").

1. The approved shops are given to the in-house team / vendor; the project moves to In Progress.
2. The shops go to the recce mobile login:
   - in-house: each approved person gets only their own shops (split areas too),
   - vendor: the vendor's one mobile login.
3. In-house staff see their estimated cost (suspense) as before.
4. Notifications: the recce person / vendor ("New shops assigned") and Operations ("Approved shops sent to the mobile app").

If something goes wrong the approval stays. Operations gets a notification with the reason (for example "Vendor has no mobile login") and can still use **Confirm & assign shops** (it also puts the approved shops on the approved logins) and **Give to recce login** in step 4.

### 5a. Split in-house area: cost per person

The recce engine prices an area as one trip. Its rule:

- Trip starts with the recce window start (Pre-setup "Recce start date / time"); without a window, with the area's own start.
- Hours = road km ÷ 40 km/h + shops × 45 min. Days = hours ÷ 9 working hours, rounded up (1 to 25). Nights = days − 1.
- The trip ends on the last day at the window's end time and never after the window's end.
- Travel = km × fuel rate (or bus fare); food from the meal windows; stay = nights × night rate (capped).

When an area is split between people, **each person is costed on their own shops with the same rule**:

- Road km from the start point through that person's shops (nearest next) and back (Google; a share of the area's km if Google does not answer).
- Their own days / nights, travel, food, stay and total. The area total = the sum of the people.
- Operations sees a live table while splitting (step 4): person, shops, trip dates, days / nights, km, travel, food, stay, total.
- The "Final plan" table shows the split area as "In-house team · N people" with each person's shops, days / nights and amount, and the sum.
- Suspense: each person gets their own approved amount.
- A line already approved (by the Head, or fully) and sent again with the same person and the same shops keeps its old numbers and approval.
- One person for the whole area: unchanged (the whole area's figures).

## 6. In-house staff workload

Shown in Operations step 3 (dropdown, under each chosen person, "Staff workload" button) and on the Head / CMD project screen (in-house cards and button).

| Number | Meaning |
|---|---|
| Active projects | Projects where the person still has open or rework shops |
| Pending shops | Shops given to the person, not submitted yet |
| Completed | Shops submitted from the recce mobile app: `SUBMITTED`, `UNDER_REVIEW` or `APPROVED` (all time) |
| Approved by Ops | Shops Operations approved in Recce Review (`APPROVED`) |
| Rework | Shops sent back (`REWORK_REQUIRED`) |
| Last submit | Latest submitted shop |
| Worked in | This project's districts where the person already had shops |
| Suspense: Issued | Trip cash given to the person (not cancelled) |
| Suspense: Settled | Bills accepted against that cash |
| Suspense: Returned | Cash given back |
| Suspense: Balance | Issued − Settled − Returned = cash the person still holds (orange when above 0) |

Not completed: `IN_PROGRESS` (started, not submitted), `REWORK_REQUIRED`, `REJECTED`.

Each person opens to a project-wise table: shops, completed, approved, pending, rework, and Issued / Settled / Returned / Balance per project.

Vendor workload shows the same: projects, active projects, shops, completed, approved by Ops, pending, and a project-wise table. Both are also shown in the Reassign drawer ("Details").

## 7. Versions and filters

- Each "Send for Approval" = one version; older versions are marked superseded.
- Each line shows New / Changed / Same, status, amount, the Head and CMD decisions (name, date, time, comment) and shops on the phone.
- Filters on the versions table (Operations, Head, CMD): **Type** All / In-house / Vendor, **Status** All / Waiting / Approved / Rejected, plus **Reset filters** (shows how many are on).
- Click a staff or vendor name to see that line's shops (name, address, district).
- Head / CMD lists (Pending, CMD pending, Approved, Rejected): search, type, district / area, staff / vendor name, date sent from / to. One common filter for every tab, for Head and CMD alike: it stays while switching tabs or opening a project and coming back (browser tab session). **Reset filters (n)** clears all of them. The dashboard's short list is never filtered. Each tab shows its project count.

## 8. API map

| Method | Path | Who |
|---|---|---|
| GET / PUT | `/inhouse-approval/policy` (`{ mode }`) | read: approvers, Operations · write: `inhouse:policy` |
| GET | `/inhouse-approval/history` | `inhouse:policy` |
| POST | `/projects/:id/cost/submit` | Operations |
| GET | `/projects/:id/cost/approval` | read |
| POST | `/projects/:id/cost/approval/head` | `inhouse:approve-head` |
| POST | `/projects/:id/cost/approval/head/bulk` (`{ versionNo, items[{ itemKey, fingerprint }], comment? }`) | `inhouse:approve-head` |
| POST | `/projects/:id/cost/approval/cmd` | `inhouse:approve-cmd` |
| POST | `/projects/:id/cost/approval/cmd/bulk` | `inhouse:approve-cmd` |
| GET | `/projects/:id/cost/vendor-workload` | read |
| GET | `/projects/:id/cost/inhouse-workload` | read |
| GET | `/projects/:id/cost/legs/:key/options` (engine list for reassign) | read |
| POST | `/projects/:id/cost/legs/:key/split-preview` `{ parts: [{ userId?, siteIds }] }` (each person's own trip) | Operations |
| GET | `/plan-approvals?tab=&q=&type=&district=&who=&from=&to=` | approvers |
| GET | `/plan-approvals/summary` | approvers |

Every decision sends the version number and line fingerprint; if the plan changed meanwhile the server answers 409 and the screen reloads. In bulk, such a line is skipped with its reason and the others still go through.

## 9. Web screens

- Admin: `/admin/inhouse-approval`
- Operation Head: `/operation-head/dashboard`, `/operation-head/approvals/[tab]` (sidebar "Approvals"), `/operation-head/projects/[projectId]`
- CMD: `/cmd/dashboard`, `/cmd/approvals/[tab]`, `/cmd/projects/[projectId]`
- Head / CMD project screen: the same "Allocations · V#" versions table for both (V1 / V2 tabs, compare with the older version, Type / Status chips, click a name for its shops). Lines waiting for this approver have a checkbox ("Select all" → "Approve selected") and Approve / Reject buttons; the Head also has "Change vendor". The Head's approval (who, when) shows in the Operation Head column for CMD.
- Head / CMD project screen: one "Shops & route by person / vendor" card. Pick a name on the left; the map shows only that person's or vendor's shops, numbered in visiting order from the start point, with the Google road route (straight lines until it loads), the shop list, and "Open in Google Maps" day links for the area.
- Operations: project → Recce plan steps 2 and 4 (Allocate shops).
  - Step 4 "Final plan" table has no limit "Check" column for Operation Head plans (older Finance plans still show it).
  - "Rejected areas" panel with Reassign (see section 4).
  - "Give the shops to a recce mobile login": when no area is fully approved yet it says so; approved areas appear there by themselves.

## 10. Older plans

Plans made before this flow (no `approvalFlow: 'HEAD'`) keep the old Finance special approval and manual assign, and are not changed.
