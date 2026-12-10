import { useSyncExternalStore } from "react";
import { Briefcase, Crown, ScanSearch, ShieldCheck, Handshake, Store, UserCheck, Workflow, type LucideIcon } from "lucide-react";
import type { Role } from "@/lib/api";

/**
 * Role cards on the login screen. This is a navigation preference only: the backend
 * decides the real role/permissions, and the selection is never sent to the API.
 */
export type LoginRoleKey = "BD" | "RECCE" | "VENDOR" | "OPERATIONS" | "CLIENT_SERVICING" | "ADMIN" | "OPERATION_HEAD" | "CMD";

export interface LoginRoleOption {
  key: LoginRoleKey;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Backend roles that this card represents. */
  roles: Role[];
  /** Accent colour the sign-in form takes on when this role is selected. */
  accent: string;
  /** Field roles sign in on the Recce mobile app only; the web form shows a hint instead. */
  mobileOnly?: boolean;
}

export const LOGIN_ROLES: LoginRoleOption[] = [
  { key: "BD", label: "BD", hint: "Clients & projects", icon: Briefcase, roles: ["BD"], accent: "#2563EB" },
  { key: "RECCE", label: "Recce", hint: "Field execution", icon: ScanSearch, roles: ["RECCE_EXECUTIVE"], accent: "#0D9488", mobileOnly: true },
  { key: "VENDOR", label: "Vendor", hint: "Field vendors", icon: Store, roles: ["VENDOR"], accent: "#9333EA", mobileOnly: true },
  { key: "OPERATIONS", label: "Operations", hint: "Recce tasks & handover", icon: Workflow, roles: ["OPERATIONS", "RECCE_COORDINATOR"], accent: "#EA580C" },
  { key: "CLIENT_SERVICING", label: "Client Servicing", hint: "Client communication & approvals", icon: Handshake, roles: ["CLIENT_SERVICING"], accent: "#059669" },
  { key: "ADMIN", label: "Admin", hint: "Admin & management", icon: ShieldCheck, roles: ["SUPER_ADMIN", "MANAGEMENT"], accent: "#102449" },
  { key: "OPERATION_HEAD", label: "Operation Head", hint: "Recce allocation approvals", icon: UserCheck, roles: ["OPERATION_HEAD"], accent: "#F97316" },
  { key: "CMD", label: "CMD", hint: "High-amount approvals", icon: Crown, roles: ["CMD"], accent: "#B45309" },
];

/**
 * Temporary, reversible: the BD card is hidden on the login screen while Client Servicing runs Lead Management. Set
 * NEXT_PUBLIC_SHOW_BD_LOGIN=true to show it again. Display only: BD accounts, sign-in and data are unchanged.
 */
export const SHOW_BD_LOGIN = process.env.NEXT_PUBLIC_SHOW_BD_LOGIN === "true";
/** The role cards shown on the login screen. */
export const VISIBLE_LOGIN_ROLES = LOGIN_ROLES.filter((r) => r.key !== "BD" || SHOW_BD_LOGIN);

export const roleMatches = (key: LoginRoleKey, actual: Role) =>
  LOGIN_ROLES.find((r) => r.key === key)?.roles.includes(actual) ?? false;

export const loginRoleOf = (actual: Role) => LOGIN_ROLES.find((r) => r.roles.includes(actual));

const STORE_KEY = "adinn.login.pref";
export interface LoginPref {
  identifier?: string;
  role?: LoginRoleKey;
  /** How the person last signed in on this device; Forgot password shows it as "Last used". */
  lastMethod?: "MPIN" | "PASSWORD";
}
export function readLoginPref(): LoginPref {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as LoginPref;
    return {
      identifier: typeof v.identifier === "string" ? v.identifier : undefined,
      role: VISIBLE_LOGIN_ROLES.some((r) => r.key === v.role) ? v.role : undefined,
      lastMethod: v.lastMethod === "MPIN" || v.lastMethod === "PASSWORD" ? v.lastMethod : undefined,
    };
  } catch {
    return {};
  }
}
export function writeLoginPref(pref: LoginPref | null) {
  try {
    if (pref) localStorage.setItem(STORE_KEY, JSON.stringify(pref));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* storage unavailable */
  }
}

const subscribePref = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
/** The method last used to sign in on this device; undefined on the server and before any sign-in. */
export const useLastMethod = () => useSyncExternalStore(subscribePref, () => readLoginPref().lastMethod, () => undefined);

/** Roles that can self-register from the web app (must match SELF_REGISTER_ROLES.web in the backend). */
export const WEB_REGISTER_ROLES: { role: Role; key: LoginRoleKey; hint: string }[] = [
  { role: "BD", key: "BD", hint: "Clients & projects" },
  { role: "OPERATIONS", key: "OPERATIONS", hint: "Recce tasks & handover" },
  { role: "CLIENT_SERVICING", key: "CLIENT_SERVICING", hint: "Client communication & approvals" },
  { role: "SUPER_ADMIN", key: "ADMIN", hint: "System access" },
  { role: "OPERATION_HEAD", key: "OPERATION_HEAD", hint: "Recce allocation approvals" },
  { role: "CMD", key: "CMD", hint: "High-amount approvals" },
];
/** Self-registered only until the first account of the role exists; then hidden. */
export const ONE_TIME_ROLES: Role[] = ["OPERATION_HEAD", "CMD"];
