import {
  LayoutDashboard,
  FolderKanban,
  MapPin,
  ScanSearch,
  Store,
  Wallet,
  MessageSquare,
  AlertTriangle,
  BarChart3,
  Users,
  Building2,
  Database,
  Settings,
  ClipboardList,
  ReceiptIndianRupee,
  FlaskConical,
  Waypoints,
  CloudDownload,
  MessagesSquare,
  FileCheck2,
  BadgeCheck,
  Network,
  ClipboardCheck,
  BookUser,
  Boxes,
  ShieldCheck,
  BellRing,
  type LucideIcon,
} from "lucide-react";

export type Permission =
  | "dashboard:view"
  | "users:manage"
  | "projects:read"
  | "projects:write"
  | "clients:read"
  | "clients:write"
  | "communications:read"
  | "communications:write"
  | "sites:read"
  | "sites:write"
  | "assignments:manage"
  | "verification:manage"
  | "vendors:manage"
  | "finance:manage"
  | "reports:read"
  | "sales:read"
  | "sales:write"
  | "templates:manage"
  | "ratecards:manage"
  | "ratecards:create"
  | "approvals:client"
  | "zoho:sync"
  | "connect:use"
  | "mail:manage"
  | "recce:review-cs"
  | "catalog:manage"
  | "inhouse:policy"
  | "inhouse:approve-head"
  | "inhouse:approve-cmd"
  | "bom:admin"
  | "bom:design"
  | "bom:inventory";

export interface NavLeaf {
  label: string;
  href: string;
  permission?: Permission;
}
/** Roles that see an item even though it has no permission of its own (permissions alone cannot tell Admin and Management apart). */
export interface NavItem {
  label: string;
  icon: LucideIcon;
  href?: string;
  permission?: Permission;
  roles?: string[];
  children?: NavLeaf[];
}

export const NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/dashboard", permission: "dashboard:view" },
  { label: "Lead Management", icon: Waypoints, href: "/leads", permission: "sales:write" },
  { label: "Clients", icon: Building2, href: "/clients", permission: "clients:read" },
  { label: "Order Management", icon: ClipboardList, href: "/orders", permission: "sales:read" },
  { label: "Rate Card Management", icon: ReceiptIndianRupee, href: "/rate-cards", permission: "ratecards:manage" },
  { label: "Projects", icon: FolderKanban, href: "/projects", permission: "projects:read" },
  { label: "Project Monitoring", icon: Waypoints, href: "/admin/projects", permission: "projects:read", roles: ["SUPER_ADMIN", "MANAGEMENT"] },
  { label: "Recce Review", icon: ClipboardCheck, href: "/recce-review", roles: ["SUPER_ADMIN", "MANAGEMENT"] },
  { label: "Sites", icon: MapPin, href: "/sites", permission: "sites:read" },
  {
    label: "Recce",
    icon: ScanSearch,
    children: [
      { label: "Requests", href: "/recce/requests", permission: "projects:read" },
      { label: "Planning", href: "/recce/planning", permission: "assignments:manage" },
      { label: "Assignment", href: "/recce/assignment", permission: "assignments:manage" },
      { label: "Live Tracking", href: "/recce/live-tracking", permission: "assignments:manage" },
      { label: "Verification", href: "/recce/verification", permission: "verification:manage" },
      { label: "Reports", href: "/recce/reports", permission: "reports:read" },
      { label: "Client Approval", href: "/recce/client-approval", permission: "verification:manage" },
    ],
  },
  {
    label: "Vendor Master",
    icon: Store,
    children: [
      { label: "Vendors", href: "/vendors/master", permission: "vendors:manage" },
      { label: "Registration", href: "/vendors/registration", permission: "vendors:manage" },
      // { label: "KYC", href: "/vendors/kyc", permission: "vendors:manage" },
      // { label: "Rate Cards", href: "/vendors/rate-cards", permission: "vendors:manage" },
      // { label: "Performance", href: "/vendors/performance", permission: "vendors:manage" },
    ],
  },
  {
    label: "Finance",
    icon: Wallet,
    children: [
      { label: "Vendor Advance", href: "/finance/vendor-advance", permission: "finance:manage" },
      { label: "Expenses", href: "/finance/expenses", permission: "finance:manage" },
      { label: "Vendor Bills", href: "/finance/vendor-bills", permission: "finance:manage" },
      { label: "Payments", href: "/finance/payments", permission: "finance:manage" },
      { label: "PO", href: "/finance/po", permission: "finance:manage" },
    ],
  },
  { label: "Communication", icon: MessageSquare, href: "/communication", permission: "communications:read" },
  { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
  { label: "Issues / Rework", icon: AlertTriangle, href: "/issues" },
  { label: "Reports & Analytics", icon: BarChart3, href: "/reports", permission: "reports:read" },
  { label: "Users & Roles", icon: Users, href: "/users", permission: "users:manage" },
  { label: "Master Data", icon: Database, href: "/master-data", permission: "users:manage" },
  { label: "Import from Zoho", icon: CloudDownload, href: "/admin/zoho-import", permission: "zoho:sync" },
  { label: "Cost Rates", icon: ReceiptIndianRupee, href: "/admin/cost-rates", permission: "finance:manage" },
  { label: "Mail Contacts", icon: BookUser, href: "/admin/mail-contacts", permission: "mail:manage" },
  { label: "Reply Test Lab", icon: FlaskConical, href: "/admin/reply-test-lab", permission: "mail:manage" },
  { label: "Media Catalog", icon: Boxes, href: "/admin/media-catalog", permission: "catalog:manage" },
  { label: "In-house Amount Approval", icon: ShieldCheck, href: "/admin/inhouse-approval", permission: "inhouse:policy" },
  { label: "In-house Allowance", icon: ReceiptIndianRupee, href: "/inhouse-allowance" },
  { label: "Recce Price Management", icon: ReceiptIndianRupee, href: "/recce-cost" },
  { label: "Settings", icon: Settings, href: "/settings" },
];

export function filterNav(can: (p?: string) => boolean, source: NavItem[] = NAV): NavItem[] {
  return source.flatMap((item) => {
    if (item.children) {
      const children = item.children.filter((c) => can(c.permission));
      return children.length ? [{ ...item, children }] : [];
    }
    return can(item.permission) ? [item] : [];
  });
}

/** Titles for pages that are not in the navigation (breadcrumbs). */
const PAGE_TITLES: Record<string, string> = { "/leads/new": "Create Project", "/create-project/new": "New Project" };

export function findNavTitle(pathname: string): { title: string; group?: string } | null {
  if (PAGE_TITLES[pathname]) return { title: PAGE_TITLES[pathname] };
  for (const item of [...NAV, ...Object.values(ROLE_NAV).flat()]) {
    if (item.href === pathname) return { title: item.label };
    for (const c of item.children ?? []) if (c.href === pathname) return { title: c.label, group: item.label };
  }
  return null;
}

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  BD: "Business Development",
  CLIENT_SERVICING: "Client Servicing",
  RECCE_COORDINATOR: "Recce Coordinator",
  RECCE_EXECUTIVE: "Recce Executive",
  VENDOR: "Vendor",
  OPERATIONS: "Operations",
  FINANCE: "Finance",
  MANAGEMENT: "Management",
  OPERATION_HEAD: "Operation Head",
  CMD: "CMD",
  BOM_ADMIN: "BOM Admin",
  BOM_OPERATIONS: "BOM Operations",
  BOM_INVENTORY: "BOM Inventory",
};

export const WORKFLOW = [
  "Requirement",
  "Site Data",
  "Planning",
  "Field Recce",
  "Verification",
  "Client Approval",
  "PO",
  "Handover",
];

/** Role-specific sidebars (BD matches the ADINN reference). Roles not listed use the permission-filtered NAV. */
export const ROLE_NAV: Record<string, NavItem[]> = {
  BD: [
    { label: "Dashboard", icon: LayoutDashboard, href: "/bd/dashboard", permission: "dashboard:view" },
    { label: "Lead Management", icon: Waypoints, href: "/leads", permission: "sales:write" },
    { label: "Clients", icon: Building2, href: "/clients", permission: "clients:read" },
    { label: "Order Management", icon: ClipboardList, href: "/orders", permission: "sales:read" },
    { label: "Rate Card Management", icon: ReceiptIndianRupee, href: "/rate-cards", permission: "ratecards:manage" },
    { label: "WhatsApp Group", icon: MessageSquare, href: "/bd/whatsapp", permission: "communications:read" },
    { label: "Communication", icon: MessageSquare, href: "/communication", permission: "communications:read" },
    { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
    { label: "Approvals", icon: ScanSearch, href: "/bd/approvals", permission: "projects:read" },
    { label: "Reports", icon: BarChart3, href: "/reports", permission: "reports:read" },
    { label: "Settings", icon: Settings, href: "/settings" },
  ],
};

// Client Servicing (active flow): Create Project (the Lead Management screens at /create-project) and Rate Card
// Creation (rate cards without an order, priced from the master rates; master rates stay with Rate Card Management).
// My Orders (/orders) and Settings stay implemented, not listed; to show them again add
// { label: "My Orders", icon: ClipboardList, href: "/orders", permission: "sales:read" } and
// { label: "Settings", icon: Settings, href: "/settings" } back here.
ROLE_NAV.CLIENT_SERVICING = [
  { label: "Create Project", icon: FolderKanban, href: "/create-project", permission: "sales:read" },
  { label: "Create Project1", icon: FolderKanban, href: "/client-servicing/projects/new", permission: "sales:read" },
  { label: "Rate Card Creation", icon: ReceiptIndianRupee, href: "/rate-card-creation", permission: "ratecards:create" },
  // Hidden 2026-12-22 (not used; page still exists): { label: "Project Approval", icon: BadgeCheck, href: "/project-approval", permission: "recce:review-cs" },
  { label: "Recce Tracking", icon: Network, href: "/recce-tracking", permission: "recce:review-cs" },
    { label: "Dashboard", icon: LayoutDashboard, href: "/client-servicing/dashboard", permission: "sales:read" },
  { label: "My Orders", icon: ClipboardList, href: "/orders", permission: "sales:read" },
  { label: "Client Finder", icon: Building2, href: "/client-servicing/clients", permission: "clients:read" },
  { label: "Code Requests", icon: FileCheck2, href: "/client-servicing/codes", permission: "sales:read" },
  { label: "Code Confirmation", icon: BadgeCheck, href: "/client-servicing/confirmations", permission: "sales:read" },
  { label: "Recce Review", icon: ClipboardCheck, href: "/recce-review", permission: "recce:review-cs" },
  { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
  { label: "Settings", icon: Settings, href: "/settings" },
];

// BOM Studio: the real app runs on its own server. The CRM keeps only the three BOM logins; their one menu item is a launcher that opens BOM Studio already signed in.
const BOM_LAUNCH: NavItem = { label: "BOM Studio", icon: Boxes, href: "/bom/dashboard", permission: "dashboard:view" };
ROLE_NAV.BOM_ADMIN = [BOM_LAUNCH];
ROLE_NAV.BOM_OPERATIONS = [BOM_LAUNCH];
ROLE_NAV.BOM_INVENTORY = [BOM_LAUNCH];

export function navFor(role: string | undefined, can: (p?: string) => boolean): NavItem[] {
  const own = role ? ROLE_NAV[role] : undefined;
  const items = own ? filterNav(can, own) : filterNav(can);
  return items.filter((i) => !i.roles || (!!role && i.roles.includes(role)));
}

const OPERATIONS_NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/operations/dashboard", permission: "dashboard:view" },
  { label: "Projects", icon: FolderKanban, href: "/operations/projects", permission: "projects:read" },
  // Hidden 2026-12-22 (not used; page still exists): { label: "Project Approval", icon: BadgeCheck, href: "/project-approval", permission: "verification:manage" },
  { label: "Recce Tracking", icon: Network, href: "/recce-tracking", permission: "verification:manage" },
  // Approved: Recce Operations / Coordinator only (the backend checks the role and project scope).
  { label: "Assignment Follow-up", icon: BellRing, href: "/operations/assignment-follow-up", permission: "verification:manage", roles: ["OPERATIONS", "RECCE_COORDINATOR", "SUPER_ADMIN"] },
  // Hidden for now (screens and routes still exist): Cost Comparison, Shop Allocation, Movement.
  // { label: "Cost Comparison", icon: BarChart3, href: "/operations/cost", permission: "sites:read" },
  // { label: "Shop Allocation", icon: MapPin, href: "/operations/allocation", permission: "sites:read" },
  // { label: "Movement", icon: Route, href: "/operations/movement", permission: "sites:read" },
  { label: "Vendors", icon: Store, href: "/operations/vendors", permission: "vendors:manage" },
  { label: "Recce Review", icon: ClipboardCheck, href: "/recce-review", permission: "verification:manage" },
  { label: "In-house Allowance", icon: ReceiptIndianRupee, href: "/inhouse-allowance", permission: "verification:manage" },
  { label: "Approvals", icon: AlertTriangle, href: "/operations/approvals", permission: "verification:manage" },
  { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
  { label: "Settings", icon: Settings, href: "/settings" },
];
ROLE_NAV.OPERATIONS = OPERATIONS_NAV;
ROLE_NAV.RECCE_COORDINATOR = OPERATIONS_NAV;

// In-house amount approval (2026-12-09): the Operation Head works every project's recce plan approvals.
ROLE_NAV.OPERATION_HEAD = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/operation-head/dashboard", permission: "inhouse:approve-head" },
  // One menu; Pending / CMD pending / Approved / Rejected are tabs on the page (with counts).
  { label: "Approvals", icon: ClipboardCheck, href: "/operation-head/approvals", permission: "inhouse:approve-head" },
  // Project Tracking (2026-12-11): every project's allocations, amounts, suspense, bills, read only.
  { label: "Project Tracking", icon: FolderKanban, href: "/operation-head/project-tracking", permission: "inhouse:approve-head" },
  // Recce bills (2026-12-15): Operations -> Operation Head -> CMD; CMD approval settles.
  { label: "Recce Bills", icon: ReceiptIndianRupee, href: "/operation-head/recce-bills", permission: "inhouse:approve-head" },
  { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
  { label: "Settings", icon: Settings, href: "/settings" },
];
ROLE_NAV.CMD = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/cmd/dashboard", permission: "inhouse:approve-cmd" },
  { label: "Approvals", icon: ClipboardCheck, href: "/cmd/approvals", permission: "inhouse:approve-cmd" },
  { label: "Project Tracking", icon: FolderKanban, href: "/cmd/project-tracking", permission: "inhouse:approve-cmd" },
  { label: "Recce Bills", icon: ReceiptIndianRupee, href: "/cmd/recce-bills", permission: "inhouse:approve-cmd" },
  { label: "Adinn Connect", icon: MessagesSquare, href: "/connect", permission: "connect:use" },
  { label: "Settings", icon: Settings, href: "/settings" },
];
