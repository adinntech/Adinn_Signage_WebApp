import assert from "node:assert/strict";
import { test } from "node:test";
import { navFor } from "@/lib/nav";
import { canAccessPath } from "@/lib/role-routes";

const labels = (role: string, permissions?: string[]) => navFor(role, (p) => !p || !permissions || permissions.includes(p)).map((i) => i.label);

const CS = ["sales:read", "clients:read", "ratecards:create", "clients:write", "projects:read", "projects:write", "connect:use", "recce:review-cs"];
const FINANCE = ["dashboard:view", "projects:read", "clients:read", "communications:read", "finance:manage", "reports:read", "connect:use", "recce-cost:review"];

const ROLES = ["SUPER_ADMIN", "MANAGEMENT", "BD", "CLIENT_SERVICING", "OPERATIONS", "RECCE_COORDINATOR", "FINANCE", "OPERATION_HEAD", "CMD", "BOM_ADMIN"];

test("Client Servicing menu has only the sections that stayed", () => {
  assert.deepEqual(labels("CLIENT_SERVICING", CS), ["Create Project", "Rate Card Creation", "Recce Tracking", "Client Finder", "Adinn Connect"]);
});

test("Admin menu no longer has the removed modules", () => {
  const removed = ["Lead Management", "Recce Review", "Sites", "Recce", "Finance", "Communication", "Issues / Rework", "Users & Roles", "Master Data", "Reply Test Lab"];
  for (const role of ["SUPER_ADMIN", "MANAGEMENT"]) {
    const menu = labels(role);
    for (const label of removed) assert.ok(!menu.includes(label), `${role} still sees ${label}`);
    for (const label of ["Dashboard", "Projects", "Project Monitoring", "Vendor Master", "Adinn Connect", "Settings"]) assert.ok(menu.includes(label), `${role} lost ${label}`);
  }
});

test("Settings is in the Admin menu only", () => {
  for (const role of ROLES) assert.equal(labels(role).includes("Settings"), role === "SUPER_ADMIN" || role === "MANAGEMENT", role);
});

test("other roles keep what they had", () => {
  const finance = labels("FINANCE", FINANCE);
  for (const label of ["Finance", "Recce", "Communication", "Issues / Rework"]) assert.ok(finance.includes(label), `FINANCE lost ${label}`);
  assert.ok(labels("OPERATIONS").includes("Recce Review"));
  for (const label of ["Lead Management", "Order Management", "Communication"]) assert.ok(labels("BD").includes(label), `BD lost ${label}`);
});

test("Operations login has no Approvals or Settings; the other Approvals menus stay", () => {
  for (const role of ["OPERATIONS", "RECCE_COORDINATOR"]) {
    const menu = labels(role);
    assert.ok(!menu.includes("Approvals") && !menu.includes("Settings"), `${role}: ${menu.join(", ")}`);
    for (const path of ["/operations/approvals", "/settings"]) assert.equal(canAccessPath(role, path), false, `${role} can still open ${path}`);
  }
  for (const role of ["BD", "OPERATION_HEAD", "CMD"]) assert.ok(labels(role).includes("Approvals"), `${role} lost Approvals`);
});

test("removed pages are closed, shared ones stay open for the roles that use them", () => {
  const closed: [string, string][] = [
    ["CLIENT_SERVICING", "/client-servicing/dashboard"],
    ["CLIENT_SERVICING", "/client-servicing/codes/abc/confirm"],
    ["CLIENT_SERVICING", "/client-servicing/confirmations"],
    ["CLIENT_SERVICING", "/client-servicing/projects/new"],
    ["CLIENT_SERVICING", "/client-servicing/recce-assignment/abc"],
    ["CLIENT_SERVICING", "/recce-review"],
    ["CLIENT_SERVICING", "/settings"],
    ["BD", "/settings"],
    ["OPERATIONS", "/settings"],
    ["SUPER_ADMIN", "/leads"],
    ["SUPER_ADMIN", "/leads/abc"],
    ["SUPER_ADMIN", "/recce-review"],
    ["SUPER_ADMIN", "/sites"],
    ["SUPER_ADMIN", "/recce/requests"],
    ["SUPER_ADMIN", "/finance/po"],
    ["MANAGEMENT", "/communication"],
    ["SUPER_ADMIN", "/admin/reply-test-lab"],
  ];
  for (const [role, path] of closed) assert.equal(canAccessPath(role, path), false, `${role} can still open ${path}`);
  const open: [string, string][] = [
    ["CLIENT_SERVICING", "/create-project"],
    ["CLIENT_SERVICING", "/client-servicing/clients"],
    ["CLIENT_SERVICING", "/recce-tracking"],
    ["CLIENT_SERVICING", "/recce-review/abc"], // opened from a notification
    ["CLIENT_SERVICING", "/orders/abc"], // old link: redirects to Create Project
    ["SUPER_ADMIN", "/recce-review/abc"],
    ["SUPER_ADMIN", "/recce-cost"],
    ["SUPER_ADMIN", "/recce-tracking"],
    ["SUPER_ADMIN", "/settings"],
    ["OPERATIONS", "/recce-review"],
    ["BD", "/leads"],
    ["BD", "/communication"],
    ["FINANCE", "/finance/dashboard"],
    ["FINANCE", "/recce/requests"],
  ];
  for (const [role, path] of open) assert.equal(canAccessPath(role, path), true, `${role} cannot open ${path}`);
});
