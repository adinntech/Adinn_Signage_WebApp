# Recce Plan Approval (Operation Head / CMD) – Business Flow Reference

How a recce plan made by the Recce Engine is approved before any shop reaches the mobile app.
Backend: `src/modules/costing/planApproval.service.ts`, `planVersion.model.ts`, `src/modules/inhouse-approval/`.

## 1. Roles

| Role | Sees | Does |
|---|---|---|
| Operations | Own projects | Runs the Recce Engine, picks people / vendors, sends for approval, assigns approved shops |
| Operation Head (`OPERATION_HEAD`) | All projects | Approves / rejects every line, changes the vendor, suggests a vendor for a rejected in-house line |
| CMD (`CMD`) | All projects | Approves / rejects in-house lines above the limit, after the Head |
| Admin | – | Sets the limit and mode (`/admin/inhouse-approval`) |

## 2. Limit and mode

- Limit is per in-house person. Default ₹5000.
- `HEAD_CMD`: amount **above** the limit → Head, then CMD. Exactly the limit → Head only.
- `HEAD_ONLY`: Head is enough for every amount.
- Vendor lines: Head only, never CMD.
- Every change of limit / mode is saved in the history (old value, new value, who, when).

## 3. Flow

1. Operations runs the Recce Engine (step 2 "Compare & choose") and saves.
2. Step 3: picks the in-house person(s) for each in-house area. One area can be split between several people; every shop must belong to exactly one person.
3. **Send for Approval** creates a new version (V1, V2, …). Each version has lines:
   - one line per in-house person (amount = area in-house total × their shop share),
   - one line per vendor area.
4. Operation Head decides each line:
   - **Approve**
   - **Reject** (reason required). For an in-house line the Head may suggest a vendor; Operations decides.
   - **Change vendor** (vendor lines): the line is approved with the new vendor; the amount uses that vendor's rate.
5. In-house lines above the limit (HEAD_CMD) go to CMD after the Head approves. CMD cannot be the same person as the Head who approved.
6. Operations assigns. An area goes out only when **all** its lines are approved. Then mobile logins are given only to the approved people / vendor.

Nothing reaches the mobile app before approval. The old manual allocation screen refuses projects in this flow.

## 4. After a rejection (reallocation)

- Step 2 shows rejected areas first, in red, with the reason, who rejected it and the Head's suggested vendor.
- **Use suggested vendor** switches the area to that vendor (Operations can still choose anything else).
- Operations saves and sends again → a new version.
  - Lines that did not change and were approved stay approved (marked "Same").
  - Changed or new lines need a fresh decision.
  - Shops of approvals that no longer stand are taken back.

## 5. Versions

- Each "Send for Approval" = one version. Older versions are marked superseded.
- Each line shows: New / Changed / Same, status, amount break-up, and the decision timeline (Head / CMD, name, date, time, comment).
- Head, CMD and Operations see the same version list, so it is easy to compare what each version assigned.

## 6. Vendor workload

Head and Operations can open the vendor workload for a project: projects, active projects, shops done, and whether the vendor works or is based in the same area.

## 7. API map

| Method | Path | Who |
|---|---|---|
| GET / PUT | `/inhouse-approval/policy` | read: approvers, Operations · write: `inhouse:policy` |
| GET | `/inhouse-approval/history` | `inhouse:policy` |
| POST | `/projects/:id/cost/submit` | Operations |
| GET | `/projects/:id/cost/approval` | read |
| POST | `/projects/:id/cost/approval/head` | `inhouse:approve-head` |
| POST | `/projects/:id/cost/approval/cmd` | `inhouse:approve-cmd` |
| GET | `/projects/:id/cost/vendor-workload` | read |
| GET | `/plan-approvals`, `/plan-approvals/summary` | approvers |

Every decision sends the version number and line fingerprint; if the plan changed meanwhile the server answers 409 and the screen reloads.

## 8. Web screens

- Admin: `/admin/inhouse-approval`
- Operation Head: `/operation-head/dashboard`, `/operation-head/approvals/[tab]`, `/operation-head/projects/[projectId]`
- CMD: `/cmd/dashboard`, `/cmd/approvals/[tab]`, `/cmd/projects/[projectId]`
- Operations: project → Recce plan steps 2 and 3

## 9. Older plans

Plans made before this flow (no `approvalFlow: 'HEAD'`) keep the old Finance special approval and are not changed.
