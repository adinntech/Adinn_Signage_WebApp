/**
 * Role-scoped areas of the web CRM. The backend is authoritative (it returns `user.home` and enforces
 * permissions on every API call); this only keeps users out of other roles' pages in the UI.
 */
/** The roles behind the Admin login card. */
export const ADMIN_ROLES = ["SUPER_ADMIN", "MANAGEMENT"];

export const ROLE_AREAS: { prefix: string; label: string; roles: string[] }[] = [
  { prefix: "/bd", label: "BD / Client Servicing", roles: ["BD", "SUPER_ADMIN"] },
  // Client Servicing keeps /leads only to be redirected to /create-project (old links).
  { prefix: "/leads", label: "Lead Management", roles: ["BD", "CLIENT_SERVICING", "SUPER_ADMIN"] },
  { prefix: "/create-project", label: "Create Project", roles: ["CLIENT_SERVICING", "SUPER_ADMIN"] },
  { prefix: "/client-servicing", label: "Client Servicing", roles: ["CLIENT_SERVICING", "SUPER_ADMIN"] },
  { prefix: "/rate-card-creation", label: "Rate Card Creation", roles: ["CLIENT_SERVICING", "SUPER_ADMIN"] },
  // Master rates: Super Admin and BD (ratecards:manage); Client Servicing only reads them in their rate cards.
  { prefix: "/rate-cards", label: "Rate Card Management", roles: ["BD", "SUPER_ADMIN"] },
  { prefix: "/operations", label: "Operations", roles: ["OPERATIONS", "RECCE_COORDINATOR", "SUPER_ADMIN"] },
  { prefix: "/recce-tracking", label: "Recce Tracking", roles: ["OPERATIONS", "RECCE_COORDINATOR", "CLIENT_SERVICING", "SUPER_ADMIN"] },
  // Old address of Recce Tracking: only redirects to /recce-tracking.
  { prefix: "/project-tracking", label: "Recce Tracking", roles: ["OPERATIONS", "RECCE_COORDINATOR", "CLIENT_SERVICING", "SUPER_ADMIN"] },
  { prefix: "/project-approval", label: "Project Approval", roles: ["OPERATIONS", "RECCE_COORDINATOR", "CLIENT_SERVICING", "SUPER_ADMIN"] },
  { prefix: "/recce-review", label: "Recce Review", roles: ["OPERATIONS", "RECCE_COORDINATOR", "CLIENT_SERVICING", "SUPER_ADMIN", "MANAGEMENT"] },
  { prefix: "/finance", label: "Accounts", roles: ["FINANCE", "SUPER_ADMIN"] },
  { prefix: "/admin", label: "Admin", roles: ["SUPER_ADMIN", "MANAGEMENT"] },
  { prefix: "/operation-head", label: "Operation Head", roles: ["OPERATION_HEAD", "SUPER_ADMIN"] },
  { prefix: "/cmd", label: "CMD", roles: ["CMD", "SUPER_ADMIN"] },
  { prefix: "/bom", label: "BOM Studio", roles: ["BOM_ADMIN", "BOM_OPERATIONS", "BOM_INVENTORY", "SUPER_ADMIN"] },
  { prefix: "/settings", label: "Settings", roles: ADMIN_ROLES },
];

/**
 * Sections taken out of the app (2026-12-31). `roles` says who it is closed for; no roles = the page was deleted, closed
 * for all. `pageOnly` closes the list page only: one record under it (opened from a notification) still works.
 */
const CLOSED: { path: string; roles?: string[]; pageOnly?: boolean }[] = [
  // Deleted pages.
  { path: "/client-servicing/dashboard" },
  { path: "/client-servicing/codes" },
  { path: "/client-servicing/confirmations" },
  { path: "/client-servicing/projects" },
  { path: "/client-servicing/recce-assignment" },
  { path: "/sites" },
  { path: "/admin/reply-test-lab" },
  { path: "/operations/approvals" }, // was only an "Upcoming module" placeholder
  // Client Servicing reviews in Recce Tracking; Admin has no review inbox.
  { path: "/recce-review", roles: ["CLIENT_SERVICING", ...ADMIN_ROLES], pageOnly: true },
  // Removed from the Admin login; the roles that use these keep them.
  { path: "/leads", roles: ADMIN_ROLES },
  { path: "/recce", roles: ADMIN_ROLES },
  { path: "/finance", roles: ADMIN_ROLES },
  { path: "/communication", roles: ADMIN_ROLES },
  { path: "/issues", roles: ADMIN_ROLES },
  { path: "/users", roles: ADMIN_ROLES },
  { path: "/master-data", roles: ADMIN_ROLES },
];

/** Where "Back" from one recce review goes: the inbox, or the login's own list when it has no inbox. */
export const reviewInbox = (role?: string) => (role === "CLIENT_SERVICING" ? "/recce-tracking" : role && ADMIN_ROLES.includes(role) ? "/admin/projects" : "/recce-review");

const inArea = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(prefix + "/");

export function canAccessPath(role: string, pathname: string): boolean {
  if (CLOSED.some((c) => (c.pageOnly ? pathname === c.path : inArea(pathname, c.path)) && (!c.roles || c.roles.includes(role)))) return false;
  const area = ROLE_AREAS.find((a) => inArea(pathname, a.prefix));
  return !area || area.roles.includes(role);
}

/**
 * Base path of the lead screens: Client Servicing (active flow) works in Create Project, everyone else in Lead
 * Management. Same screens and APIs; only the URL and the names differ.
 */
export const leadBase = (role?: string) => (role === "CLIENT_SERVICING" ? "/create-project" : "/leads");

/** `/dashboard` is a role-neutral alias that resolves to the signed-in user's own dashboard. */
export const resolveHref = (href: string, home?: string) => (href === "/dashboard" && home ? home : href);
