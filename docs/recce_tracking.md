# Recce Tracking: business flow

**Page:** `/recce-tracking?project=<id>` (web).
**Who uses it:** Recce Operations, Recce Coordinator, Client Servicing (CS) and Admin.
**Related pages:** Operation Head and CMD see the money side on their own pages (Recce Bills, approvals).

This document covers the flow of one project after its shops are allocated:
- recce on site;
- team review (Operations / CS);
- rework;
- client approval and measurement change;
- exports;
- the in-house money flow (allowance, bills, overflow, returns, petrol).

---

## 1. Where the project comes from

Recce Tracking starts **after** Operations finish planning:

| Step | Who | What happens |
|---|---|---|
| 1 | BD → CS | Order handover. The shop list (Excel) goes in as Slot 1. Extra shops come later as Slot 2, 3 … |
| 2 | Operations | Extract the shops from the Excel. This creates one `Site` per shop. |
| 3 | Operations | Validate shops → Pre-setup (recce engine) → Allocate. Each area goes to a **vendor** or an **in-house person**. |
| 4 | Operation Head → CMD | Approve the in-house plan (areas, amounts, 1st release). On CMD approval the allowance mail goes to Accounts and the shops are assigned in the mobile app. |
| 5 | Field (vendor / in-house) | Recce on site from the mobile app. **Recce Tracking follows this step.** |

A shop is counted once, in one allocation group:
- **Vendor**: `channel = VENDOR`, linked to a vendor.
- **In-house**: `channel = IN_HOUSE`, linked to a staff member.
- **Not allocated**: no channel yet.

---

## 2. The page

### 2.1 Header and summary cards
The page shows:
- the project name, code, client, shop count, date range and status;
- **Shop Details** (opens the shop list);
- **Export**: Download Excel and Download PPT (see section 7).

| Card | Meaning |
|---|---|
| Total Shops | Every live Site of the project, all slots. The subtitle shows "n not allocated". |
| Vendor Shops | Shops given to vendors, with the vendor count and %. |
| In-house Shops | Shops given to in-house staff, with the staff count and %. |
| Completed | Shops whose recce is **approved** by the team. |
| Yet to Complete | Not allocated, not started, in progress or submitted (waiting for review). |
| Rejected | Shops in rework, or rejected. |

A shop's tracking status:

| Status | When |
|---|---|
| `NOT_ALLOCATED` | No channel yet. |
| `NOT_STARTED` | Allocated, but no recce submission yet. |
| `IN_PROGRESS` | The field person has started (draft). |
| `SUBMITTED` | Sent for review (submitted or under review). |
| `REWORK` | Sent back for correction. |
| `REJECTED` | Rejected. |
| `COMPLETED` | Approved. |

### 2.2 Tabs

| Tab | Purpose |
|---|---|
| Recce Mind Map | Vendors and staff as branches, with the shop count and progress of each. |
| Allocation List | Who has which shops. |
| Shop Details | Shop-wise status: filters (channel, vendor, staff, status, approval, district) and search. |
| Recce Sessions | In-house field sessions: start/end, live location, route playback, long-running session alerts. |
| Approvals | Board-wise review by Operations / CS, and client approval. |
| Recce Bills | In-house bills: verify → Operation Head → CMD, plus release pending and overflow. |
| Return Amount | In-house cash returns. |
| Petrol Claim | Odometer-based travel claims: cross-verified by Operations. |

---

## 3. Field recce: what is captured

Each shop has **one** recce record (`reccesubmissions`). Inside it:
- **Boards** (`mediaItems[]`). Each board has one or more **units** (front, side face …).
- Per unit:
  - measurement (width × height, unit FT / IN / M / CM / MM);
  - installation type;
  - Q&A answers;
  - categorised photos (live, with GPS).
- Shop extras:
  - shop contact;
  - GST check;
  - installation feasibility;
  - **shop refusal**: the shop owner refuses. The refusal has its own approval, and an approved refusal closes the shop as refused.

**Submit:**
- Every submit creates a **version** (V1, V2 …). A version is an immutable snapshot of the photos, measurements and answers.
- Only units that are new or were sent back get a new unit version. Approved and waiting units stay as they are.

---

## 4. Team review: Operations and Client Servicing

There are two review stages: **OPS** (Operations) and **CS** (Client Servicing). The review is **unit-wise** (board unit by board unit).

### 4.1 Decisions

| Decision | Effect |
|---|---|
| **Approve** | The unit is complete. **One approval from either stage is enough** (rule since 2026-11-28). The other stage's pending review becomes `VOID` ("not needed"). |
| **Reject / Rework** | The unit goes back to the field. The reviewer names **what** to fix: photo(s), measurement, or both. A reason is mandatory and a voice note is optional. |
| **Revert / change decision** | A reviewer can change an earlier answer (for example Approved → Rework). The replaced answer is kept in the decision history. |
| **Admin override** | An Admin can decide on behalf of a stage. Who did it and why are stored. |

The shop status is rolled up from its units:
- all units approved → shop **Approved** (Completed);
- any unit sent back once the round ends → shop **Rework Required**;
- otherwise → **Submitted / Under review**.

### 4.2 Named reviewers and due date
- Operations / Admin can name a reviewer per stage. Otherwise the project's Operations / CS people are notified.
- The shop shows the stage waiting for a decision now, and its due time.

---

## 5. Rework: the Operations rework flow

1. **Operations (or CS) sends a unit back** with rework items. Each item is one of:
   - a specific photo (category / photo id), or
   - the measurement (width / height / both).

   It is stored as an **OPEN** rework on that unit, and a rework card is posted in the shop chat.
2. **The rework goes to the person the shop is allocated to:**
   - the in-house staff member (`assignedTo`), or
   - the vendor.

   It appears in their mobile app rework list. To move the work to someone else, Operations change the shop's allocation (Allocation). The rework then belongs to the new holder.
3. **Scoped correction.** When the reviewer named exact items, the field person can correct **only those items**. Everything else stays locked. A rework with only a comment and no named items keeps the older, fully editable behaviour.
4. **Correction while the round is still open:**
   - Rejected **photos** can be replaced while other units are still under review ("resubmit correction").
   - A **measurement** correction is saved as a draft on the unit and becomes the next unit version on Send.
5. **Resubmit:**
   - The corrected units get a **new unit version** with fresh pending reviews.
   - The open rework becomes `RESUBMITTED`.
   - The replaced photo becomes `SUPERSEDED`.
6. **Review again** (section 4). The loop repeats until the unit is approved or rejected.

The history of every version, decision, rework and photo is kept and visible ("History", "unit versions").

---

## 6. Client approval and measurement change

This happens **after** the team has approved a unit (OPS or CS). Operations / CS record the **client's** answer per board unit. The data is in `clientboarddecisions`: one row per shop + unit key (`boardKey|unitKey`).

| Client action | Result |
|---|---|
| **Approve** | The board is approved by the client, at the team-approved size. |
| **Reject** | A **final drop**: no rework. The board leaves the client Excel / PPT. |
| **Resize (measurement change)** | The client gives a new size: width × height, or square feet (keeping the width:height ratio). Stored as `RESIZED` with the old team size and the new size (old → new) and sq ft. |
| **Revert** | Undoes the latest live client entry. |

- Every client change is a **Client version** (V1, V2 …) with who, role, time and reason.
- **The recce person's original measurement is never overwritten.** The client size is kept separately and used in the client exports.
- A board with no client action yet shows **Pending**. It has no row in the collection until the first action.
- The counts per project are: boards, pending, approved, rejected and resized.

---

## 7. Exports
- **Download Excel / Download PPT**: shop-wise and board-wise, with photos and measurements.
- The client-facing exports use the **client answers**:
  - rejected boards are dropped;
  - resized boards show the client size and sq ft.

---

## 8. In-house money flow (Recce Bills, Return Amount, Petrol Claim)

### 8.1 Allocation and 1st release
1. Operations plan each in-house person's area cost (travel km × rate, food, stay, other). The plan is approved by the **Operation Head → CMD**.
2. On CMD approval the **allowance mail** goes to Accounts.
3. The **1st release** is paid now. The **balance** is paid after the bills of the 1st release are approved.
4. A **suspense** row is created per person + area (`suspenses`). It tracks:
   - `amountPaise`: the approved allocation;
   - `issuedPaise`: the money given;
   - `settledPaise`: cleared by approved bills;
   - `returnedPaise`: cash returned.

### 8.2 Bills (Recce Bills tab)

| Step | Who | Result |
|---|---|---|
| 1 | In-house person (mobile) | Submits a bill (amount, description, files). |
| 2 | Operations | **Verify** the bill, or reject it with a reason. Verified bills are then **moved to the Operation Head** together. |
| 3 | Operation Head | Approve (sends to CMD) or reject. |
| 4 | CMD | Approve: the bill **settles** into the person's suspense. Or reject. |

- **Overflow:** approved bills above the allocation. CMD approves the overflow. Then **CMD releases it from the CMD Recce Bills page**: "Release overflow amount" → "Approve & release". Operations only see a "waiting for CMD release" chip.
- **Release pending amount (balance):**
  - It is released **per location**, once that location's 1st release is fully covered by approved bills (or returns) and no bill is waiting.
  - Operations choose to release one location or all ready ones.
  - Overflow already spent is taken off the balance.
  - A balance mail goes to Accounts.

### 8.3 Return Amount
- The person returns unused cash. Operations approve it, and the suspense `returned` increases.
- **Outstanding suspense** = Issued − Settled − Returned: the cash still with the person.

### 8.4 Petrol Claim
- An odometer-based travel claim. It is cross-verified by Operations only, and corrections are possible.
- The verification itself does not move money.

---

## 9. Notifications and alerts
- Rework requested or resubmitted, shop refusal, shop contact changes and bills submitted / resubmitted: these notify the project's Operations / CS people.
- **Long-running recce session** and **tracking interrupted** (no location for N minutes): these alert the office.

---

## 10. Data (MongoDB collections)

| Collection | Holds |
|---|---|
| `projects` | Project header, status, dates, expected shops. |
| `clients` | Client name. |
| `sites` | One per shop: allocation (`channel`, `vendor`, `assignedTo`), slot, location. |
| `reccesubmissions` | One per shop: boards / units, versions, OPS / CS reviews, reworks, marks, decision history. |
| `clientboarddecisions` | One per board unit: client status, client size, client version history. |
| `vendors`, `users` | Names for vendors and staff. |
| `reccebills` | In-house bills and their approval steps, overflow (`payPaise`, `paidAt`). |
| `suspenses` | Allocation / issued / settled / returned per person + area. |
| `reccereturns` | Cash returns. |
| `auditlogs` | Activity feed and audit history. |

---

## 11. One shop, end to end (example)

1. CS uploads the shop list. Operations extract it, plan it, and the Head / CMD approve the plan. Shop A goes to **Arun** (in-house).
2. Arun visits Shop A and submits 2 boards (3 units). This is **V1**.
3. **Operations** approve unit 1 and unit 2. Unit 3 goes back for **rework**: the measurement is wrong.
4. Arun's app shows only unit 3's measurement as editable. He corrects it and sends it. **Unit 3 gets V2**.
5. **CS** approves unit 3. All units are approved, so Shop A is **Completed**.
6. Client approval:
   - the client **approves** board 1 unit 1;
   - the client **resizes** board 1 unit 2 from 10×4 ft to 8×3 ft (`RESIZED`);
   - the client **rejects** board 2 (dropped from the client Excel / PPT).
7. Arun's bills:
   - he submits bills → Operations verify → Head → CMD approve, and they settle against his suspense;
   - the balance is released per location;
   - any overflow is approved and released by CMD.
