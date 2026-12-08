# Recce Tracking – Business Flow Reference

Page: **`/recce-tracking`** (old link `/project-tracking` redirects here). Used by **Client Servicing (CS)** and **Operations (OPS)**; Super Admin also has access.
Purpose: pick one project, see how its shops are allocated (vendors / in-house staff), follow every shop's recce, review each shop (mark photos / board details / checklist items, approve, send back) and download reports.

This file describes the flow **as the code works today** (updated 2026-12-04). Each rule names the file and function to change, so a business change can be made in one place.

---

## 1. End-to-end flow

```
Operations allocates shops            Site.channel = VENDOR (+ vendor) or IN_HOUSE (+ assignedTo staff)
        │
Field login (vendor / staff, phone)   per board (GSB-01, GSB-02 …): 7 photos, size, quantity, installation, site answers,
        │                             2D drawing + 3D preview; shop installation feasibility
Submit V1                             the shop version waits for OPS and CS (both PENDING)
        │
Review (CS or OPS, on the shop)       reviewers MARK photos / board details (media type, quantity, size) / checklist items
        │                             as Approved, Rejected or Rework (a remark per item for Rejected / Rework)
        │
        ├─ Approve                    ONE approval is enough → shop APPROVED (the other stage becomes "Not needed")
        │
        └─ Send back (Rework)         every Rejected / Rework mark becomes a rework item → shop REWORK_REQUIRED
                 │                    the phone shows each rejected photo / board field / checklist section with its remark
                 │
        Field login fixes and resubmits → V2 → review again
        │
Change decision (optional)            the stage that approved may later change to Rework / Reject (reason required); old answer kept in history
        │
Export                                PDF (all shops) · Excel / PPT (approved shops only) · photos only, no 2D / 3D
```

Key ideas:
- **One shop = one Site** (allocation) **+ one recce submission** (`reccesubmissions`, one document per shop).
- A shop has **boards** (one physical board each, numbered `GSB-01`, `ACP-02` from media type + seq).
- **The shop is reviewed as a whole**, per version. Marks point at single photos / board fields / checklist items; the decision (Approve / Send back / Reject) is for the shop.

---

## 2. Statuses

### 2.1 Stage decision (per shop version, per stage OPS / CS)

| Decision | Shown as | Meaning |
|---|---|---|
| `PENDING` | Pending | Waiting for this stage |
| `APPROVED` | Approved | This stage approved |
| `REWORK` | Rework | This stage sent the shop back (rework items opened) |
| `REJECTED` | Rejected | This stage rejected the whole shop |
| `VOID` | Not needed | The other stage already decided |

### 2.2 Mark (per version, per stage, per thing)

| Decision | Meaning |
|---|---|
| `APPROVED` | Fine (also used to undo a Rejected / Rework mark) |
| `REJECTED` / `REWORK` | Needs a fix; a remark is mandatory. Becomes a rework item when the stage sends back (`sent: true`) |

Things that can be marked: a **photo**, a **board field** (`MEDIA_TYPE`, `QUANTITY`, `SIZE`), a **checklist item** (shown on the phone in its section: SHOP, PHOTOS, BOARDS, INSTALLATION).

### 2.3 Shop status (`reccesubmissions.status`)

| Status | Rule (`overallOutcome`) |
|---|---|
| `IN_PROGRESS` | Started, not submitted (or reopened) |
| `SUBMITTED` | Waiting, nobody opened it yet |
| `UNDER_REVIEW` | A stage opened it / is deciding |
| `APPROVED` | **Any one stage approved** and no stage sent it back |
| `REWORK_REQUIRED` | A stage sent it back (Rework) |
| `REJECTED` | A stage rejected the whole shop |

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
- **Yet to Complete** = everything else

---

## 3. Review rules

| Rule | Detail | Where |
|---|---|---|
| Who reviews | CS stage = `CLIENT_SERVICING`; OPS stage = `OPERATIONS`, `RECCE_COORDINATOR`. Each decides and marks only their own stage. | backend `common.stageOf`, `review.assertStageRights` |
| Who sees a project | Operations: every project; CS: projects they created or whose order is assigned to them; Admin / Management: all | backend `common.reviewProjectFilter` |
| One approval is enough | First stage to approve completes the shop; the other stage's pending review becomes `VOID` | backend `review.overallOutcome`, `review.decide` |
| Approve needs | Every required checklist item ticked, and no unsent Rejected / Rework mark of my stage | backend `review.decide`, web `ReviewPanel` |
| Mark remark | Rejected / Rework mark needs a remark (min 3 chars) per item | backend `marks.marksBody`, web `BoardReview`, `ReviewPanel` |
| Send back | Selected checklist items + all unsent marks → one rework request (photo → `REPLACE_PHOTO`, size → `FIX_MEASUREMENT`, quantity → `FIX_QUANTITY`, media type → `FIX_MEDIA_TYPE`, checklist → `OTHER` with section + label) | backend `review.decide` (`REWORK`), `marks.itemsFromMarks`, web `useSendBack` |
| Reject whole shop | Overall reason, no item needed | backend `review.decide` (`REJECT`) |
| Change decision | The stage that approved may change to Rework / Reject / More photos while with the review teams or after approval; reason required; old answer kept in `reviews.history` | backend `review.changeDecision`, web `ReviewPanel` |
| Review started | Opening a `SUBMITTED` shop as a stage that can decide moves it to `UNDER_REVIEW` | backend `review.markReviewStarted`, web `shop-panel.tsx` |
| Closed project | Completed / cancelled / loss projects cannot be reviewed | backend `common.assertProjectOpen` |
| Notifications | Marks tell the other team at once; the field person is told when the stage sends back; final approval tells both teams | backend `review.notifyMarks`, `review.afterDecision`, `review.notifyFinalApproval` |

---

## 4. Page layout (top to bottom)

| Section | What it shows | Data / rule | Frontend file |
|---|---|---|---|
| Project picker | Projects the user may review (search by code / client) | `GET /recce-review/approval/projects` | `tracking-page.tsx` (`useApprovalProjects`) |
| Shop finder | Search shop, vendor or staff in the project; opens the shop | tracking shops `q` filter | `tracking-page.tsx` |
| Project header | Name, requirement badge, code, client, district, shop count, date range, state | overview `project` | `ProjectHeader` in `tracking-page.tsx` |
| Export bar | Download PDF, Excel, PPT (Adinn / Lisha) | see §6 | `export-bar.tsx` |
| 6 KPI cards | Total, Vendor, In-house, Completed, Yet to Complete, Rejected | overview `counts` (§2.4 buckets) | `Stat` in `tracking-page.tsx` |
| Tab: Recce Mind Map | Vendors left, project centre, staff right; click member → their shops | overview `vendors`, `staff`, `branches` | `mind-map.tsx` |
| ↳ Overall Progress / Last Activity | Donut; latest 6 events (View All = paginated) | overview `counts`, `activity` | `progress-activity.tsx` |
| Tab: Allocation List | Allocation / Vendor / Staff summary tables | overview `vendors`, `staff` | `allocation-tabs.tsx` |
| Tab: Shop Details | All shops: search, filters, pagination | tracking shops API | `shops-table.tsx` |
| Tab: Approvals | Same table, preset to Yet to Review + CS Pending | tracking shops API (`status=SUBMITTED`, `approval=PENDING`) | `shops-table.tsx` (`preset`) |
| Shops drawer | A member's shops as pills, stats, pager | tracking shops API | `shops-drawer.tsx` |
| Shop panel | Tabs: Shop Information, Units & Photos, Activity | review workspace `GET /recce-review/submissions/:id` | `shop-panel.tsx` |
| ↳ Shop Information | Shop facts (front photo, team, status, address, GPS), Sales Manager, Recce Report PDF, and **Units · X of Y approved** (one line per unit: board · unit id, version, OPS / CS decision, status). The Boards card was removed on 2026-12-08. | workspace `photos`, `unitBoards`, `salesManager`; `GET …/reports` | `shop-panel.tsx` (`Facts`), `shop-extras.tsx` (`UnitsSummary`, `SalesManagerCard`, `RecceReports`) |
| ↳ Units & Photos | Old unit screen look. Left: one card per board (GSB-01, status, V no., what CS / OPS said, who and when). Right: the selected board with **Photos** (tick photos), **Measurement & Q&A** (tick media type / quantity / size; side, installation, answers, 2D / 3D) and **Versions** (board-wise history: details, photos, marks and stage decisions of every version). No checkboxes on the photo cards. Header buttons open the older unit modals (`shop-modals.tsx`): **Reject** = Photo / Measurement / Both; photos picked inside the modal, reason per photo, Width / Height / Width & height with its own reason, optional comment and voice note (record, pause, resume, stop, play). Saved as REJECTED marks (photo, or board SIZE with "Width: ...") + my stage REWORK with `rejectMode`; the voice note goes to `reviews[].voiceNote` (`POST /recce-review/submissions/:id/voice-note`). **Approve** = this board only: every live photo + media type / quantity / size of the board gets an APPROVED mark of my stage (board shows Approved). The **last** board not approved yet opens the checklist too and then my stage APPROVEs the shop (one stage is enough). Button **Rework** (old Reject) = Photo / Measurement / Both. **Send back (n)** shows only when marks from another screen are unsent. | workspace `versions`, `photos`, `marks`, `reviews`, `boards` | `shop-panel.tsx`, `board-units.tsx` |
| ↳ Activity | Shop timeline list + detail: photos sent back (with reasons), board details / checklist items sent back (with section and remark), remarks | `GET /recce-review/submissions/:id/activity`, workspace `reworks`, `marks` | `shop-panel.tsx` (`Timeline`, `EventDetail`) |

Colours: page accent red `#D92D20`, vendor purple `#7C3AED`, in-house blue `#2563EB` (`components/project-tracking/ui.tsx`).

---

## 5. Data sources (`reccesubmissions`, one document per shop)

| Field | Holds |
|---|---|
| `mediaItems[]` | The boards: `mediaKey`, `name`, `mediaType`, `seq` (GSB-01), `mediaCode`, `quantity`, `sideType`, `installationType`, `answers` (site questions) |
| `photos[]` | Every picture, each with `mediaKey` (its board), `category`, `state`, GPS, uploader. Categories include the 7 board photos (labels "Front view", "Left angle", "Right angle", "Back view", "Close-up", "Long shot", "Surroundings") and the generated `DRAWING_2D` / `VIEW_3D` (no GPS check, not counted in `maxPhotos`) |
| `versions[]` | Immutable snapshot per submit: photo ids, boards, installation, notes, stages |
| `reviews[]` | One per (version, stage): decision, reviewer, checklist, comment, `history` (earlier answers after a change) |
| `marks[]` | One per (version, stage, thing): decision, reason, `sent`, `history` |
| `reworks[]` | What was sent back: items with `type` (`REPLACE_PHOTO`, `ADDITIONAL_PHOTO`, `FIX_MEASUREMENT`, `FIX_QUANTITY`, `FIX_MEDIA_TYPE`, `OTHER`), `photo`, `rejected`, `section`, `label`, `note`, resolved state |
| `boardDetails` | Phone-only per-board detail (hidden from normal reads) |
| `mediaItems[].units[]`, `summary`, `itemReviews` | Unit-wise record: Units & Photos shows one card per unit from it (`unitBoards` in the workspace) |

Other collections: `sites` (allocation: `channel`, `vendor`, `assignedTo`), `auditlogs` (timeline), `recceconfigs` (stages, checklist, SLA, `maxPhotos` 100).

The workspace API sends: `boards` (each board with its `photos`, `drawing2d`, `view3d`), `shopPhotos`, `versions`, `photos`, `reviews`, `marks`, `reworks`, `checklist`, `me` (`canDecide`, `canChange`, `canMark`), and `unitBoards` (older unit view).

> Note: The Operations project page "Final plan" table shows the cost plan legs. After a manual re-allocation it can differ from Recce Tracking, which shows the actual Site allocation.

---

## 6. Exports

| Export | Which shops | Content | Backend |
|---|---|---|---|
| PDF | **All** shops | Cover with counts, one section per shop, each **board** with its front photo (`SHOP_FRONT` of that board), size, quantity, installation, version, the shop's last decision, site answers | `exportPdf` |
| Excel (Estimate) | **Approved** boards (unit status `APPROVED`; older shops without units: shop `APPROVED`) | Estimate layout: one row per board, then Transportation, Sub Total, GST 18%, Grand Total and a summary by board type | `exportExcel` |
| PPT – Adinn | Approved boards (unit status `APPROVED`; a shop comes in when one of its units is approved; older shops: shop approved) | District slides + one slide per board (front photo, "media – W” × H”") | `exportPpt(…, 'adinn')` |
| PPT – Lisha | Approved boards (unit status `APPROVED`; older shops: shop approved) | Shop slide (template slide 1): BEFORE = shop front photo, AFTER = sales manager visiting card. Board slide (template slide 2) per unit: BEFORE = that unit's Front view only, AFTER = "AFTER PHOTO PENDING" box. Left text = sales manager name (blank when not added). Missing photo / card = grey dashed box. | `exportPpt(…, 'lisha')` |

- **Photos only**: 2D drawings and 3D previews are never exported.
- Board state in the PDF: Approved (shop approved), Rework (the board's photos / fields were sent back), Yet to Review, Rejected.
- Sizes in PPT are inches (FT × 12). Templates: backend `refer_template/`.
- All rows come from `export.collect`.
- File names use the project name, e.g. `AGNI STEELS PRIVATE LIMITED - 20261117ORD#3.xlsx`.

### Excel estimate (2026-12-08)

- Same layout as the team's store estimates (backend `refer_Excel/South Chennai 10 Stores Estimate.xlsx`). Columns: Sr No, Store No (blank on the next boards of the same shop), Dealer name (the project's client company, e.g. 7 MILES PER SECOND), Sub Dealer name (the shop: `site.dealerName`, else `site.shopName`), Sub Dealer Address, Contact Number (`site.mobile`), GST (submission `gstNumber`), Sample Board Type, Width (ft), Height (ft), Sq.ft, Rate, Amount. The old approval columns were removed.
- **Rate = the project's rate card.** Project → `salesOrder` → latest `rateCardArray` revision → the line whose master item (`rateitems`) has the board's `mediaCode` + side → its `quotedRate` (what Client Servicing saved). A line without a side matches either side.
- No matching line: Rate and Amount are blank and the row says "Rate not set in the rate card".
- Sq.ft = width × height in feet (Excel formula). Amount = Sq.ft × rate (Unit-rated lines: rate × 1).
- Transportation Charge = 100 km × ₹14 (constants `TRANSPORT_KM` / `TRANSPORT_RATE` in `recceReview.export.ts`). Use the project's total km when the backend stores it.
- Sub Total, GST@18% and Grand Total are formulas, for the main table and for the summary by board type (Qty, Sqft, Rate, Amount).
- File name: `<project name>_Estimate.xlsx`. The PDF and PPT show no amounts.

---

## 7. API map

Base: `/api/v1/recce-review`. Tracking routes allow `OPERATIONS`, `RECCE_COORDINATOR`, `CLIENT_SERVICING`, `SUPER_ADMIN`.

| Method & path | Purpose | Backend function | Web hook / call |
|---|---|---|---|
| GET `/tracking/projects/:projectId` | Header, counts, mind map, last 6 activities | `tracking.trackingOverview` | `useTrackingOverview` |
| GET `/tracking/projects/:projectId/shops` | Shops with filters + pagination | `tracking.trackingShops` | `useTrackingShops` |
| GET `/tracking/projects/:projectId/activity` | Project activity, paginated | `tracking.trackingActivity` | `useTrackingActivity` |
| GET `/tracking/projects/:projectId/export/pdf\|excel\|ppt?template=adinn\|lisha` | Downloads | `export.exportPdf` / `exportExcel` / `exportPpt` | `downloadTrackingExport` |
| GET `/submissions/:id` | Shop workspace | `review.workspace` | `useApprovalWorkspace` |
| POST `/submissions/:id/start` | Mark review started | `review.markReviewStarted` | `useStartReview` |
| POST `/submissions/:id/marks` | Mark photos / board fields / checklist items | `review.applyMarks` | `useMarks` |
| POST `/submissions/:id/decision` | Approve / Rework / Reject / More photos | `review.decide` | `useDecide`, `useSendBack` |
| POST `/submissions/:id/change-decision` | Change an approval | `review.changeDecision` | `useChangeDecision`, `useSendBack` |
| GET `/submissions/:id/activity` | Shop timeline | `review.reviewTimeline` | `useTimeline` |
| GET `/approval/projects` | Project picker list | `approval.approvalProjects` | `useApprovalProjects` |

Phone (field) API used by the recce person: `GET /recce/shops/:siteId` (boards with photos, 2D / 3D, open rework items with `rejected`, `section`, `label`), `PUT /recce/shops/:siteId/boards/:mediaKey/renders/:kind` (2D / 3D upload).

Web API files: `lib/api/projectTracking.ts`, `lib/api/projectApproval.ts`, `lib/api/recceReview.ts`.
Backend files: `Adinn_Signage_Backend/src/modules/recce-review/recceReview.*.ts` (`tracking`, `review`, `marks`, `boards`, `export`, `approval`, `field`, `common`, `model`, `routes`).

---

## 8. How to change the business flow

| I want to… | Backend | Frontend |
|---|---|---|
| Require **both** CS and OPS to approve | `review.overallOutcome` (APPROVED only when every stage approved) and the VOID step in `review.decide`; then run `scripts/recalc-recce-approvals.ts` | "Not needed" text in `review-panel.tsx` |
| Allow only CS (or only OPS) to review | Recce config `stages`; `common.stageOf` | — |
| Change what counts as Completed / Rejected / Yet to Complete | `tracking.trackStatus`, `tracking.bucketOf` | Labels in `STATUS` (`project-tracking/ui.tsx`) |
| Add a new shop status | `model.RECCE_STATUSES`, `review.overallOutcome`, `tracking.trackStatus` | `TrackStatus` type, `STATUS` (`ui.tsx`) |
| Change KPI cards | `tracking.trackingOverview` (`counts`) | `Stat` list in `tracking-page.tsx` |
| Change what can be marked (e.g. add "position") | `model.BOARD_FIELDS`, `BOARD_FIELD_ITEM`, `marks.marksBody` | `BoardField` type, `board-review.tsx` |
| Change checklist items / their phone section | Recce config (Admin); `model.CHECK_RULE` | `ReviewPanel` reads the config |
| Change the mark remark rule | `marks.marksBody` (min length) | `MIN_ITEM_REMARK` in `review-panel.tsx` |
| Change which shops go into Excel / PPT | `export.collect` (`approved`) | Button titles in `export-bar.tsx` |
| Change PDF / PPT layout or photo | `export.exportPdf`, `export.exportPpt`, templates in `refer_template/` | — |
| Show / hide 2D / 3D | — (they come in `boards[].drawing2d` / `view3d`) | `Measure` in `board-units.tsx` (older shops without units) |
| Change shop filters | `tracking.trackingShopsQuery`, `tracking.trackingShops` | `shops-table.tsx` |
| Change who may open the page | `trackers` in `recceReview.routes.ts` | `lib/nav.ts`, `roles/roles.ts` |
| Hide / show events in Activity | `tracking.HIDDEN`, `common.EVENT_LABEL` | `EVENT_LOOK` in `shop-panel.tsx` |

After changing the approval rule, run `npx tsx scripts/recalc-recce-approvals.ts` (dry run) then `--apply`, and restart the backend.

---

## 9. Open items

- Units & Photos (2026-12-07): a shop with a unit record shows one card per unit (GSB quantity 2 = SS-01 and SS-02). Each card has its own Photos, Measurement & Q&A and Versions, and its own Approve / Rework (`POST /recce-review/submissions/:id/units/decision`). Units are approved one by one (no "Approve all"); an approved unit can be reverted with a reason. The shop status rolls up from its units on the server. It reuses `UnitReview` (`components/unit-review`) with `oneByOne` and `rejectLabel="Rework"`. Shops with no unit record keep the older board-wise screen and shop-level buttons.
- Recce Review and the exports still do not use the unit-wise record.
- Shop Information (2026-12-08) also shows two read-only cards (`shop-extras.tsx`):
  - **Sales Manager**: name, phone, email and visiting card, from `salesManager` in the review workspace (the card is a short-lived link).
  - **Recce Report PDF**: the phone-made PDFs in `reports[]` (version, language, size, date) with View / Download. It reads `GET /recce-review/submissions/:id/reports` and `.../reports/:reportId/file`; the bytes come through the API, so there is no public link.
- Allocation shown here (Site) can differ from the Operations cost plan after a manual re-allocation.
- Only the stage that approved can change its decision; the stage that became "Not needed" cannot act on that version.
