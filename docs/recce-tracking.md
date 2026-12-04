# Recce Tracking – Business Flow Reference

Page: **`/recce-tracking`** (old link `/project-tracking` redirects here). Used by **Client Servicing (CS)** and **Operations (OPS)**; Super Admin also has access.
Purpose: pick one project, see how its shops are allocated (vendors / in-house staff), follow every shop's recce, review each board unit (approve / reject / revert) and download reports.

This file describes the flow **as the code works today**. Each rule names the file and function to change, so a business change can be made in one place.

---

## 1. End-to-end flow

```
Operations allocates shops            Site.channel = VENDOR (+ vendor) or IN_HOUSE (+ assignedTo staff)
        │
Field login (vendor / staff, mobile)  starts the visit → photos, measurement, answers, installation feasibility
        │
Submit V1                             every board unit gets Version 1, with OPS and CS reviews PENDING
        │
Review (CS or OPS, per unit)          ONE approval is enough → unit APPROVED (the other stage becomes "Not needed")
        │                 └─ Reject → unit REWORK (photos / measurement + reasons, optional voice note)
        │                                  │
        │                 Field login fixes only that unit → Submit V2 → review again
        │
All units approved                    shop = APPROVED ("Completed")
        │
Revert (optional)                     an approved unit can be sent back later (reason required) → REWORK again
        │
Export                                PDF (all shops) · Excel / PPT (fully approved shops only)
```

Key ideas:
- **One shop = one Site** (allocation) **+ one recce submission** (`reccesubmissions`, one document per shop).
- A shop has **boards** (media items, e.g. "GSP Board"); each board has **units** (quantity 2 = `SS-01`, `SS-02`; double side = `DS-01`).
- **Every unit is reviewed on its own.** Unit 1 can be approved while Unit 2 goes back for rework.
- The **shop status is rolled up from its units** (never set by hand).

---

## 2. Statuses

### 2.1 Unit status (one board unit)

| Status | Shown as | Meaning |
|---|---|---|
| `DRAFT` | Not submitted | Field person still working, never submitted |
| `SUBMITTED` | Yet to Review | New version waiting, nobody decided yet |
| `UNDER_REVIEW` | Under review | A stage has started deciding |
| `APPROVED` | Approved | CS **or** OPS approved the current version |
| `REWORK` | Rework | Rejected or reverted; waits for the next version |
| `REJECTED` | Rejected | Final rejection (Admin override only) |

### 2.2 Review decision (per unit version, per stage OPS / CS)

| Decision | Shown as | Meaning |
|---|---|---|
| `PENDING` | Pending | Waiting for this stage |
| `APPROVED` | Approved | This stage approved |
| `REJECTED` | Rejected | This stage rejected (rework opened) |
| `VOID` | Not needed | The other stage already decided |
| `REVERTED` | Reverted | Approval taken back later (the approval stays in history) |

### 2.3 Shop status (rolled up from its units)

| Shop status (`reccesubmissions.status`) | Rule |
|---|---|
| `IN_PROGRESS` | Started, not submitted (or reopened) |
| `SUBMITTED` | Some unit waiting, nobody decided this round |
| `UNDER_REVIEW` | Some unit waiting, a decision already made this round |
| `APPROVED` | **Every** submitted unit is approved |
| `REWORK_REQUIRED` | No unit waiting and at least one unit in rework |
| `REJECTED` | No unit waiting, units rejected (override) |

### 2.4 Tracking status (what this page shows per shop)

| Tracking status | Label | From |
|---|---|---|
| `NOT_ALLOCATED` | Not allocated | Site has no channel |
| `NOT_STARTED` | Yet to Start | Allocated, no submission yet |
| `IN_PROGRESS` | In Progress | Shop `IN_PROGRESS` |
| `SUBMITTED` | Yet to Review | Shop `SUBMITTED` / `UNDER_REVIEW` |
| `REWORK` | Rework Required | Shop `REWORK_REQUIRED` |
| `REJECTED` | Rejected | Shop `REJECTED` |
| `COMPLETED` | Approved | Shop `APPROVED` |

**Summary buckets** (cards, mind map, donut; each shop counted once):
- **Completed** = `COMPLETED`
- **Rejected** = `REWORK` + `REJECTED`
- **Yet to Complete** = everything else (not allocated, not started, in progress, yet to review)

---

## 3. Review rules

| Rule | Detail | Where |
|---|---|---|
| Who reviews | CS stage = `CLIENT_SERVICING`; OPS stage = `OPERATIONS`, `RECCE_COORDINATOR`. Each decides only their own stage. | backend `common.stageOf` |
| Who sees a project | OPS: projects in their scope; CS: projects they created or whose order is assigned to them; Admin / Management: all | backend `common.reviewProjectFilter` |
| One approval is enough | First stage to approve completes the unit; the other stage's pending review becomes `VOID` | backend `units.unitOutcome` |
| Approve needs checklist | Every required checklist item for the stage must be ticked (configured in Recce config) | backend `units.applyUnitDecisions`, web `ApproveUnitsModal` |
| Reject needs a reason | Pick photos and / or measurement (width, height or both), a reason for each; or write a comment (min 5 chars) | backend `units.applyUnitDecisions`, web `RejectUnitModal` |
| Voice note | Optional, max 60 s, only on your own rejection / revert, once | backend `units.addUnitVoiceNote`, web `VoiceNote` |
| Revert | Any CS / OPS reviewer can take back an approved unit; reason required (Incorrectly reviewed, Incorrectly approved, Photo verification issue, Measurement verification issue, Client requirement mismatch, Other) | backend `units.applyUnitDecisions` (`REVERT`), web `REVERT_REASONS` in `unit-modals.tsx`, `canRevert` |
| Version check | A decision must name the unit's current version; a newer version means "reload" | backend `units.applyUnitDecisions` |
| Review started | Opening a `SUBMITTED` shop as the open stage moves it to `UNDER_REVIEW` | backend `review.markReviewStarted`, web `shop-panel.tsx` |
| Closed project | Completed / cancelled / loss projects cannot be reviewed | backend `common.assertProjectOpen` |
| Notifications | Field person told when the round ends in rework or approval; all stages told on final approval | backend `review.afterDecision`, `review.notifyFinalApproval` |

---

## 4. Page layout (top to bottom)

| Section | What it shows | Data / rule | Frontend file |
|---|---|---|---|
| Project picker | Projects the user may review (search by code / client) | `GET /recce-review/approval/projects` | `tracking-page.tsx` (`useApprovalProjects`) |
| Shop finder | Search shop, vendor or staff in the project; opens the shop | tracking shops `q` filter | `tracking-page.tsx` |
| Project header | Name, requirement badge (ASO / Shop Details / Signage), code, client, district, shop count, date range (start → last submit), state | overview `project` | `ProjectHeader` in `tracking-page.tsx` |
| Export bar | Download PDF, Excel, PPT (Adinn / Lisha) | see §6 | `export-bar.tsx` |
| 6 KPI cards | Total Shops (+ not allocated), Vendor Shops (+ vendor count, %), In-house Shops (+ staff count, %), Completed, Yet to Complete, Rejected | overview `counts` (§2.4 buckets) | `Stat` in `tracking-page.tsx` |
| Tab: Recce Mind Map | Vendors left, project centre, in-house staff right; each member chip with completed / assigned; click member → their shops | overview `vendors`, `staff`, `branches` | `mind-map.tsx` |
| ↳ Overall Progress | Donut: completed / yet to complete / rejected | overview `counts` | `progress-activity.tsx` |
| ↳ Last Activity | Latest 6 events; View All = paginated drawer; click → shop | overview `activity`, tracking activity API | `progress-activity.tsx` |
| Tab: Allocation List | Allocation / Vendor / Staff summary tables (assigned, completed, yet to complete, rejected) | overview `vendors`, `staff` | `allocation-tabs.tsx` |
| Tab: Shop Details | All shops: search, filters (channel, vendor, staff, status, CS approval, district), pagination | tracking shops API | `shops-table.tsx` |
| Tab: Approvals | Same table, preset to Yet to Review + CS Pending | tracking shops API (`status=SUBMITTED`, `approval=PENDING`) | `shops-table.tsx` (`preset`) |
| Shops drawer | A member's shops as pills (or one shop), stats (Assigned / Completed / Pending / Rejected), "‹ n of m ›" pager | tracking shops API (member filter) | `shops-drawer.tsx` |
| Shop panel | Tabs: Shop Information, Units & Photos, Activity | review workspace `GET /recce-review/submissions/:id` | `shop-panel.tsx` |
| ↳ Units & Photos | Unit list (status, decision chips) + unit detail: Photos, Measurement & Q&A, Versions; Approve / Reject / Revert | workspace `boards` | `unit-review/unit-review.tsx`, `unit-modals.tsx`, `unit-shared.tsx` |
| ↳ Activity | Shop timeline list + detail (which photos / measurement were rejected, open photo) | `GET /recce-review/submissions/:id/activity` | `shop-panel.tsx` (`Timeline`, `EventDetail`) |

Colours: page accent red `#D92D20`, vendor purple `#7C3AED`, in-house blue `#2563EB` (`components/project-tracking/ui.tsx`).

---

## 5. Data sources

| Data | Collection | Notes |
|---|---|---|
| Allocation (who does the shop) | `sites` | `channel` (VENDOR / IN_HOUSE), `vendor`, `assignedTo`, `allocatedAt`, `assignedToAt`. Recce Tracking always shows these live values. |
| Recce work | `reccesubmissions` | One per shop. `status`, `currentVersion`, `mediaItems[] → units[]` (each unit: `photos`, `versions`, `reviews`, `reworks`). The top-level `photos / versions / reviews / reworks` are the field app's working copy (mobile still sends the flat format). |
| Timeline | `auditlogs` | `entity: RecceSubmission`, `action` = event type, `meta.visibility` (ALL / REVIEW / ADMIN). Draft saves and "review started" are hidden in the project feed. |
| Configuration | `recceconfigs` | Stages, checklist, SLA hours, unit photo categories (7), unit questions. |

> Note: The Operations project page "Final plan" table shows the **cost plan legs**. If someone re-allocates shops later (Allocate), that table can differ from Recce Tracking, which shows the **actual Site allocation**.

---

## 6. Exports

| Export | Which shops | Content | Backend |
|---|---|---|---|
| PDF | **All** shops | Cover with counts, one section per shop, each unit with its **front photo** (`SHOP_FRONT`), size, installation, version, last decision, Q&A; page numbers | `exportPdf` |
| Excel | **Fully approved** shops (every unit approved) | One row per unit, 19 columns (project, client, shop, address, team, media, board ID, side, quantity, width, height, …) | `exportExcel` |
| PPT – Adinn | Fully approved shops | Cover slides, a district slide per district, a slide per unit (front photo, "media – W” × H”", shop name), closing slide | `exportPpt(…, 'adinn')` |
| PPT – Lisha | Fully approved shops | Slide per shop and per unit with the front photo and team | `exportPpt(…, 'lisha')` |

- Sizes in PPT are **inches** (FT × 12).
- Templates: backend `refer_template/` (slides are copied and filled).
- No approved shop → error "No fully approved shops…".
- File names: `<code>_Recce_Report.pdf`, `<code>_Approved_Shops.xlsx`, `<code>_Adinn|Lisha_Approved_Shops.pptx`.

---

## 7. API map

Base: `/api/v1/recce-review`. Tracking routes allow `OPERATIONS`, `RECCE_COORDINATOR`, `CLIENT_SERVICING`, `SUPER_ADMIN`.

| Method & path | Purpose | Backend function | Web hook / call |
|---|---|---|---|
| GET `/tracking/projects/:projectId` | Header, counts, mind map, last 6 activities | `tracking.trackingOverview` | `useTrackingOverview` |
| GET `/tracking/projects/:projectId/shops` | Shops with filters + pagination | `tracking.trackingShops` | `useTrackingShops` |
| GET `/tracking/projects/:projectId/activity` | Project activity (audit log + allocations), paginated | `tracking.trackingActivity` | `useTrackingActivity` |
| GET `/tracking/projects/:projectId/export/pdf` | PDF report | `export.exportPdf` | `downloadTrackingExport` |
| GET `/tracking/projects/:projectId/export/excel` | Excel | `export.exportExcel` | `downloadTrackingExport` |
| GET `/tracking/projects/:projectId/export/ppt?template=adinn\|lisha` | PPT | `export.exportPpt` | `downloadTrackingExport` |
| GET `/submissions/:id` | Shop workspace (units, photos, versions, decisions) | `review.workspace` | `useApprovalWorkspace` |
| POST `/submissions/:id/start` | Mark review started | `review.markReviewStarted` | `useStartReview` |
| POST `/submissions/:id/units/decision` | Approve / Reject / Revert units | `units.decideUnits` | `useDecideUnits` |
| POST `/submissions/:id/units/voice-note` | Voice note on my rejection / revert | `units.addUnitVoiceNote` | `useAddUnitVoiceNote` |
| GET `/submissions/:id/activity` | Shop timeline | `review.reviewTimeline` | `useTimeline` |
| GET `/approval/projects` | Project picker list | `approval.approvalProjects` | `useApprovalProjects` |

Web API files: `lib/api/projectTracking.ts`, `lib/api/projectApproval.ts`, `lib/api/recceReview.ts`.
Backend files: `Adinn_Signage_Backend/src/modules/recce-review/recceReview.*.ts` (`tracking`, `units`, `review`, `export`, `approval`, `common`, `model`, `routes`).

---

## 8. How to change the business flow

| I want to… | Backend | Frontend |
|---|---|---|
| Require **both** CS and OPS to approve | `units.unitOutcome` (approve only when every stage of the version approved) and `units.rollUp` | Texts that say "Not needed" (`DECISION_LOOK` in `unit-shared.tsx`) |
| Allow only CS (or only OPS) to review | Recce config `stages`; `common.stageOf` | `canDecide` in `unit-shared.tsx` |
| Change what counts as Completed / Rejected / Yet to Complete | `tracking.trackStatus`, `tracking.bucketOf` | Labels in `STATUS` (`project-tracking/ui.tsx`) |
| Add a new shop status | `model.RECCE_STATUSES`, `units.rollUp`, `tracking.trackStatus` | `TrackStatus` type (`lib/api/projectTracking.ts`), `STATUS` (`ui.tsx`) |
| Change KPI cards | `tracking.trackingOverview` (`counts`) | `Stat` list in `tracking-page.tsx` |
| Change revert / reject reasons | — | `REVERT_REASONS` (`unit-modals.tsx`), `PHOTO_REASONS`, `MEASUREMENT_REASONS` (`project-approval/review-parts`) |
| Make the voice note required or longer | `units.addUnitVoiceNote` | `VoiceNote` (`unit-modals.tsx`, 60 s limit) |
| Change checklist items | Recce config (Admin) / `model` defaults | `ApproveUnitsModal` reads the config |
| Change which shops go into Excel / PPT | `export.collect` (approved rule) | Button titles in `export-bar.tsx` |
| Change PDF / PPT layout or photo | `export.exportPdf`, `export.exportPpt` (`fillTemplate`), templates in `refer_template/` | — |
| Change shop filters | `tracking.trackingShopsQuery`, `tracking.trackingShops` | `shops-table.tsx`, `TrackShopFilters` |
| Change who may open the page | `trackers` in `recceReview.routes.ts` | Menu / route roles (`lib/nav.ts`, `roles/roles.ts`) |
| Hide / show events in Activity | `tracking.HIDDEN`, `common.EVENT_LABEL` | `EVENT_LOOK` in `shop-panel.tsx` |

After a backend change to the approval rule, run `npx tsx scripts/recalc-recce-approvals.ts --apply` (re-applies the rule to shops under review) and restart the backend.

---

## 9. Open items

- The mobile app still sends the flat format (top-level photos / lines); the backend merges it into units. A unit-only API for mobile is planned.
- Allocation shown here (Site) can differ from the Operations cost plan after a manual re-allocation.
- Dev data: `scripts/seed-recce-review-demo.ts` (DEMO-RECCE-001…005), `scripts/seed-project-tracking-demo.ts` (DEMO-TRACK-001).
