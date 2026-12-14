# Full Business Flow – Client Servicing to Recce Review

One end-to-end reference for the Signage CRM: who does what, in which screen, what changes in the data, when shops reach the recce mobile app and when money moves. Written 14 Dec 2026 from the code (backend `Adinn_Signage_Backend/src/modules`, web `Adinn_Signage_WebApp`).

Deeper detail lives in the module documents; this file links to them instead of repeating them:

| Topic | Detailed document |
|---|---|
| BD lead flow, clients, legacy stages | [bd-business.md](bd-business.md) |
| Client Servicing: Create Project, Assign Type, Rate Card | [client-service.md](client-service.md) |
| Recce plan approval: Operation Head / CMD, versions, auto assign | [inhouse-approval.md](inhouse-approval.md) |
| Recce Tracking: review, marks, rework, exports | [recce-tracking.md](recce-tracking.md) |

---

## 0. The flow at a glance

```
CLIENT SERVICING (web)
 1  Create Project (Zoho client) ─────────────── order created (orders collection)
 2  Assign Type & Details ─────────────────────── SO / Only Shop Details / Shop + Measurement, contacts, POC, shop list
 3  Rate Card ─────────────────────────────────── save v1.x + PDF, or Skip
 4  Project Code Request Email ────────────────── PHP mail (latest rate card PDF attached)
 5  Project Code & Estimation Code
 6  Assign to Recce / Operations ──────────────── Project created (NEW → RECCE_ASSIGNED), Operations notified
        │
OPERATIONS (web)
 7  Pre-setup + Recce Engine ──────────────────── areas clustered, in-house vs vendor priced per area
 8  Use this plan ─────────────────────────────── plan saved (DRAFT), Site.planArea written
 9  In-house people ───────────────────────────── a person per in-house area (or split by shops)
10  Send for Approval ─────────────────────────── PlanVersion V1, V2 … (one line per person / vendor area)
        │
OPERATION HEAD → CMD (web)
11  Approve / Reject / Change vendor ──────────── per line, one by one or bulk
12  Final approval ────────────────────────────── shops go to the recce mobile app automatically
                                                  CMD approval of in-house people: allowance mail to Accounts
        │
RECCE MOBILE APP (in-house person / vendor)
13  Shops appear (Site.status IN_PROGRESS) ────── in-house: suspense amount shown
14  Recce per shop: photos, boards, size, qty ─── Submit → version V1
15  In-house: bills and cash returns ──────────── against the suspense amount
        │
OPERATIONS / CLIENT SERVICING (web)
16  Recce Review / Recce Tracking ─────────────── Approve, Rework (→ V2 …) or Reject; PDF / Excel / PPT
17  Bills / returns approved ──────────────────── suspense settled / returned
        │
OPERATION HEAD / CMD (web)
18  Project Tracking ──────────────────────────── read-only view of every project, money and progress
```

---

## 1. Roles

| Role (key) | Login lands on | Main job in this flow |
|---|---|---|
| Client Servicing (`CLIENT_SERVICING`) | `/create-project` | Steps 1–6: order, assign type, rate card, request email, codes, assign to Operations |
| Operations (`OPERATIONS`) | `/operations/…` | Steps 7–10, re-plans rejected lines, manual mobile assign, Recce Review, bill / return approval, allowance requests |
| Recce Coordinator (`RECCE_COORDINATOR`) | – | Can be the project assignee; can approve bills and returns |
| Operation Head (`OPERATION_HEAD`; shown as "Operation Head") | `/operation-head/dashboard` | Step 11: first approver of every plan line; Project Tracking |
| CMD (`CMD`) | `/cmd/dashboard` | Step 11 in Head + CMD mode: final approver; Project Tracking |
| Recce executive (`RECCE_EXECUTIVE`) | Mobile app | In-house recce person: shops, recce, bills, returns |
| Vendor login (`VENDOR`) | Mobile app | Vendor's one login: shops and recce (no bills, no suspense) |
| Finance (`finance:manage`) | – | Can issue / settle suspense manually; allowance screen |
| Admin / Super Admin | `/admin/…` | Approval mode, mail settings (recipients), rates, master data |

---

## 2. Client Servicing – Create Project to Assign to Operations

Screens: `/create-project` → drawer "Recce Team · …" (`/create-project/:id?stage=RECCE&step=…`). Mind map: Create Project → Project Assign → Assign to Recce Team → Assign Type & Details → Rate Card → Project Code Request Email → Project Code & Estimation Code → Assign to Recce / Operations → Lead Completed. Each step opens only after the previous one is saved. Full detail: [client-service.md](client-service.md).

### 2.1 Create Project
- Client Servicing picks a **Zoho client** (no local client collection). The Zoho customer is read fresh and stored on the order as `clientDetails` (last entry = current client).
- Creates the order (`orders` collection, model `SalesOrder`) with `recce.rateCardRequired: true`.

### 2.2 Assign Type & Details
- **Assign type:** SO, Only Shop Details, or Shop + Measurement.
- **Client & Contact Persons (mandatory on this route):** one contact with **name and 10-digit mobile**.
  - Zoho contact with a mobile: used as it is (read-only).
  - Zoho has no contact, or none of its contacts has a mobile (14 Dec 2026): an editable row for this order (prefilled from the Zoho primary contact); saved on the order (`orderContacts`), Zoho is not changed.
- **POC Contacts (mandatory on this route):** tick "Same as Contact Person" or Add POC Contact (name + mobile). The primary POC is the order's point of contact.
- **Shop list** (shop types): Excel import or manual rows; editable table; Download Excel / PDF.
- **SO Additional Documents** (SO only, optional) and Communication & Attachments (chat).
- Continue / Next / Skip save unsaved contacts first; the step is blocked while a gap remains.

### 2.3 Rate Card
- Editor with live PDF, master rates (Copy From Master), override reasons, terms.
- **Save & Continue:** saves a revision with its PDF (`rateCardArray`, label **v1.0, v1.1 …**), sets `recce.rateCardDoneAt`, `rateCardChoice = INCLUDED`, `rateCardRevision`. No change = no new revision.
- **Skip:** `rateCardChoice = SKIPPED` (can be included later by saving).
- Never locked: later edits make new revisions. There is **no internal approver** for the rate card.
- Standalone rate cards (no order): **Rate Card Creation** (`/rate-card-creation`, `ratecards` collection).

### 2.4 Project Code Request Email
- PHP mail API; the **included rate card revision's PDF is attached** automatically (a skipped card is never attached). Status SENT or SKIPPED completes the step.

### 2.5 Project Code & Estimation Code
- From the client's Zoho estimates (Zoho on) or typed (Zoho off, format-checked, unique).

### 2.6 Assign to Recce / Operations
- Needs codes, Client ID and no handover gaps. Assignee: an active Operations or Recce Coordinator user.
- Creates the **Project** (`status NEW`, `recceRequired`, code = project code, `clientDetails` copied, linked to the order), then assigns it → **`RECCE_ASSIGNED`**.
- Assignee gets the notification **"New Project Assigned"**. The order keeps `recce.assignee` / `recce.project`; the lead is completed.
- Operations, the Head and CMD read the project's rate card through `Project.salesOrder` (Project Tracking → Rate card tab).

---

## 3. Operations – Recce Engine and plan

Screen: Operations → project → **Plan** tab (steps: Pre-setup → Compare & choose → In-house people → Allocate shops). Code: `costing.service.ts`, `costing.calc.ts`, `costing.cluster.ts`.

### 3.1 Pre-setup and Recce Engine (`POST /cost/suggest`)
Inputs: start point (project origin, else nearest base location, else default), recce window (start / end), skills, group by area or district, mode (both / vendor only / in-house only), stay areas, per-area overrides.

What the engine does:
1. Takes the **verified shops** of the project.
2. **Clusters areas:** inside each district, shops within a **40 km** radius form one area (district mode: one area per district). Road km from Google (straight line × 1.25 as fallback, with a warning).
3. **Prices in-house per area** (`calculateLeg`): one trip from the start point.
   - Transport: bike up to 150 km one way, else bus (bus fare: edited → Admin bus fare master → estimate).
   - Days: road km ÷ 40 km/h + 45 min per shop, 9 working hours a day; nights = days − 1; within the recce window.
   - Food by meal windows, stay per night (only from 3 shops, unless overridden with a reason), local, other.
4. **Prices vendors per area:** only **ACTIVE vendors with a cost** in Vendors → Vendors with cost (busy vendors left out; Zoho vendors with a cost but not registered are shown as options). Far rate when the vendor is 150 km or more away. A price above the company rate counts only once approved; waiting / rejected uses the company rate.
5. **Recommends** the cheaper of the in-house team and the best vendor per area (with a break-even shop count). Areas without located shops cannot go in-house.

### 3.2 Use this plan
- Saves the start point, areas (legs), schedule and overrides; writes `Site.planArea`; plan status **DRAFT**.
- Refused while any line is approved or waiting (an approved or waiting area is locked).
- Any edit sends the plan back to DRAFT.

### 3.3 In-house people
- Each in-house area gets one recce executive, or is **split** between several (every shop exactly once).
- A split person is costed on their own shops (own km, days, nights, travel, food, stay). Area total = sum of the people. Live table while splitting.
- Each person shows their work in hand (active projects, pending, completed, rework, suspense balance).

### 3.4 Send for Approval
- Creates **PlanVersion V1, V2 …** (the previous one is superseded). Lines: **one per in-house person, one per vendor area**.
- Approval mode (Admin → `/admin/inhouse-approval`): **HEAD_ONLY** or **HEAD_CMD** (default). No amount limit.
- Unchanged lines that were approved stay approved (same fingerprint). Operation Head users are notified.
- Plan statuses: DRAFT, APPROVAL_PENDING, APPROVED, REJECTED, ASSIGNED (CONFIRMED only in the legacy Finance flow).

Detail: [inhouse-approval.md](inhouse-approval.md) §3, §5a, §6.

---

## 4. Operation Head and CMD – approval

Screens: `/operation-head/approvals`, `/cmd/approvals` (dashboards at `…/dashboard`).

| Action | Who | Result |
|---|---|---|
| Approve | Head (then CMD in HEAD_CMD) | Line `PENDING_HEAD` → `PENDING_CMD` → `APPROVED` (HEAD_ONLY: Head approval is final) |
| Bulk approve | Head / CMD | Select all / selected lines; each checked like a single approval |
| Reject | Head / CMD, one by one, reason required | Line `REJECTED`; for an in-house line the Head may suggest a vendor |
| Change vendor | Head (vendor lines) | New vendor at its rate; in HEAD_CMD it then goes to CMD |

Rules: the sender cannot approve; Head and CMD must be different people; a decision on an old version or a changed line is refused.

### 4.1 After a rejection (Operations)
- Rejected areas show first (red card: struck name, who rejected, date and time, reason, Head's suggested vendor).
- **Reassign Area:** pick another in-house person or a vendor from the recce engine's list for that area. Only vendors with a cost are listed.
- **Shared in-house area** (one person rejected, others approved): choosing a vendor asks for confirmation, then that person's shops become a **new area "<area> · part N"** for the vendor; the other people keep their shops and approvals. "Approve Suggestion" does the same with the Head's vendor.
- "Send for Approval" once every rejected area is reassigned → next version.

### 4.2 Final approval → mobile app (automatic)
On the final approval (HEAD_ONLY: Head; HEAD_CMD: CMD), `autoAssignApproved` runs:
1. `assignPlan`: approved shops get their channel / vendor; project moves **RECCE_ASSIGNED → PLANNING → IN_PROGRESS**; plan becomes ASSIGNED when every line is approved.
2. `assignLogins`: each approved **in-house person gets only their own shops**; a **vendor area goes to the vendor's one mobile login**. On each Site: `assignedTo`, `assignedToAt`, `assignedToBy`, `status = IN_PROGRESS`.
3. Notifications: the recce person / vendor "New shops assigned"; Operations "Approved shops sent to the mobile app".
4. Problems (e.g. vendor without a login) never undo the approval: Operations is told and uses **Give to recce login** (Plan → Mobile login tab) by hand.

### 4.3 CMD approval of in-house people → allowance mail (12 Dec 2026)
- CMD approves one in-house person → one mail; CMD approves several (selected or Approve all) → **one mail for all of them**.
- Mail to Accounts through the PHP mail API (`mailtype: allowance`); recipients from **Admin → Mail settings → In-house allowance request** (To / CC / BCC). No recipient saved = the mail fails (shown in the toast, Operations notified).
- Per person: trip rows **Travel / Labour Food / Accommodation (Stay) / Local / Other** (dates, days, per day, amount), total, and their saved bank details (In-house allowance page). Missing bank details: mail still sent with a red note; Operations notified.
- Sent once per approved line; recorded in the In-house allowance history (source CMD_APPROVAL). Vendor lines and Head approvals send no mail.
- Sent only when the server runs with `NODE_ENV=production`; elsewhere the payload is printed to the backend console.

---

## 5. Recce mobile app

| When | What the person sees |
|---|---|
| After the final approval (or a manual "Give to recce login") | The project's shops assigned to them, status In Progress |
| In-house person | Their suspense amount for the project (dashboard, shop list, suspense summary) |

Per shop (one `RecceSubmission` per shop): boards (GSB-01, ACP-02 …), 7 photos per board, size, quantity, installation, site answers, 2D drawing / 3D preview, then **Submit** → version **V1** (`SUBMITTED`). Report PDFs (English / Tamil) are built on the phone per version and kept (`reports[]`).

Rework: fix the marked items and resubmit → V2, V3 … Editable while `IN_PROGRESS` or `REWORK_REQUIRED`.

---

## 6. Recce Review and Recce Tracking (photos, measurement, versions)

Screens: Operations → Recce Review / Recce Tracking; Client Servicing review. Full detail: [recce-tracking.md](recce-tracking.md).

- Opening a submitted shop: `SUBMITTED` → `UNDER_REVIEW`.
- Reviewers (OPS and CS stages) mark photos, board fields (media type, quantity, size) and checklist items as Approved / Rejected / Rework (remark required).
- **Approve:** one stage's approval is enough → shop `APPROVED` (other stage "Not needed").
- **Send back:** marks become rework items → `REWORK_REQUIRED` → phone fixes → new version.
- **Reject:** the whole shop `REJECTED`. A stage that approved can later change its decision (reason required; history kept).
- Exports: PDF (all shops), Excel / PPT (approved shops), Excel estimate.

---

## 7. Money – in-house suspense, bills and returns

Code: `suspense/`, `recce-bills/`, `recce-returns/`. Money is stored in paise. Vendors have no suspense, bills or returns in the CRM (vendor payment is outside this system).

### 7.1 Suspense (trip cash given to the in-house person)
| Status | Meaning |
|---|---|
| `ISSUED` | Amount given to the person (created directly as ISSUED: no finance step for now) |
| `SETTLED` | Bills + returns cover the issued amount |
| `CANCELLED` | Person no longer holds the shops and nothing was settled / returned |
| `PENDING_ISSUE` | Exists in the model; not used by the current flow |

- **Automatic amount:** when shops reach a person (mobile assign, allocation screen, plan resend, rate change), `syncInhouseSuspense` gives each holder an `auto` amount: their own **approved line amount** (split area), else the area estimate × their share of shops. It follows later shop moves; a typed amount is never changed.
- **Manual amount:** Operations can type a cash advance while giving shops to a login (asks to acknowledge an open balance first).
- **Balance** = issued − settled − returned. Shown on the phone, in Operations staff workload and in Project Tracking.
- No mail or notification is sent for suspense itself.

### 7.2 Recce bills (in-house person, mobile)
- Submit from the app: up to 20 bills at once, each with 1–10 pictures / PDFs and up to 3 voice notes → `PENDING` (Operations notified "Recce bills submitted").
- Operations / Recce Coordinator: **Approve** → `SETTLING` → `SETTLED` (amount moves to the suspense's settled amount, oldest issued first); a bill above the outstanding is refused and stays `PENDING`. **Reject** (reason) → `REJECTED`; the person edits / resubmits → `PENDING`.
- The person is notified "Bill approved" / "Bill rejected".

### 7.3 Cash returns (in-house person, mobile)
- Unused cash returned with payment screenshot proof → `PENDING` → approved (`POSTING` → `RETURNED`, adds to returned amount) or `REJECTED`.
- Capped at outstanding − open bills − open returns.

### 7.4 In-house allowance request (Operations / Finance, web)
- `/inhouse-allowance`: bank details per in-house person; manual allowance request mail to Accounts (rows = days × per day, attachments).
- Automatic version on CMD approval: §4.3. The allowance mail and the suspense ledger are separate records.

---

## 8. Project Tracking (Operation Head and CMD, read-only)

Menu **Project Tracking** (`/operation-head/project-tracking`, `/cmd/project-tracking`):
- All projects: allocations (approved / waiting / rejected, Head and CMD stage), amounts, recce progress, suspense money, bills, last activity, filters.
- Project page tabs: Overview, Allocations, In-house people, Vendors, Shops (with report PDFs), Money & bills, Rate card (versions and PDFs), Route & map, Version history, Activity. Download recce PDF; open the approval.
- Latest version only for rejected lines; vendor amount = approved plan amount.

---

## 9. Status summary

| Object | Statuses (in order) |
|---|---|
| Lead | `OPEN` → `COMPLETED` (or `CLOSED`) |
| Project | `NEW` → `RECCE_ASSIGNED` → `PLANNING` → `IN_PROGRESS` → `COMPLETED` (or `CANCELLED` / `LOSS`) |
| Cost plan | `DRAFT` → `APPROVAL_PENDING` → `APPROVED` / `REJECTED` → `ASSIGNED` |
| Plan version | `OPEN` → `SUPERSEDED` (by the next version) |
| Plan line | `PENDING_HEAD` → `PENDING_CMD` → `APPROVED` / `REJECTED` |
| Site (shop) | not allocated → `PENDING` (channel set) → `IN_PROGRESS` (on a mobile login) |
| Recce submission | `IN_PROGRESS` → `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` / `REWORK_REQUIRED` / `REJECTED` |
| Suspense | `ISSUED` → `SETTLED` (or `CANCELLED`) |
| Recce bill | `PENDING` → `SETTLING` → `SETTLED` (or `REJECTED` → resubmitted `PENDING`) |
| Cash return | `PENDING` → `POSTING` → `RETURNED` (or `REJECTED`) |
| Allowance request | `SENT` / `FAILED` |

---

## 10. Mails and notifications

| Event | Mail (PHP mail API) | In-app notification |
|---|---|---|
| Project Code Request Email | To the code team (with rate card PDF) | – |
| Assign to Operations | – | Assignee: "New Project Assigned" |
| Send for Approval | – | Operation Head users |
| Head approves (HEAD_CMD) | – | CMD users |
| Rejection / decision | – | Operations (plan requester and project assignee) |
| Final approval | – | Recce person / vendor "New shops assigned"; Operations "Approved shops sent to the mobile app" |
| CMD approves in-house people | Accounts: allowance mail | Operations if it failed or bank details are missing |
| Bills submitted / decided | – | Operations; the person "Bill approved / rejected" |

PHP mail API settings (env names only): `SIGNAGE_MAIL_URL`, `SIGNAGE_MAIL_KEY` (code requests, vendor, allowance mails); `SIGNAGE_MAIL_API_URL`, `SIGNAGE_MAIL_API_KEY` (project code request mail; fall back to the first pair). Mails are sent only with `NODE_ENV=production`.

---

## 11. Known gaps and notes

- Rate card has no internal approval step.
- Suspense is created directly as ISSUED; `PENDING_ISSUE` and Finance issue are not used in the current flow. No mail is sent for suspense.
- Vendor payments are not handled in the CRM.
- The old "Operation Head" label is still shown everywhere (a rename to "Signage Head" was discussed but not done).
- `POST /cost/.../submit` is registered twice: the approval flow (`submitForApproval`) answers; the legacy `submitPlan` (CONFIRMED) is not reached.
- Allowance mail resend after a failure is manual (In-house allowance screen); there is no resend button for CMD-approval mails.
