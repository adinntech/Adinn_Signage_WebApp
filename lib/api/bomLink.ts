import { api } from "@/lib/api";

/** BOM Studio is a separate app. A BOM login gets the address that opens it already signed in (token valid for 2 minutes). */
export const launchBomStudio = () => api<{ url: string }>("/bom-link/launch", { method: "POST", body: "{}" });

export type BomSendOutcome = "SENT" | "ALREADY_SENT" | "SIZE_CHANGED" | "NO_SIZE" | "FAILED";
export interface BomSendResult {
  siteId: string;
  shop: string;
  key: string;
  label: string;
  bomProjectCode: string;
  outcome: BomSendOutcome;
  message?: string;
}
export interface BomSendSummary {
  project: { id: string; code: string; client: string };
  counts: { boards: number; sent: number; alreadySent: number; sizeChanged: number; noSize: number; failed: number };
  results: BomSendResult[];
}

/** Sends the client-approved boards of a project to BOM Studio as draft projects (safe to repeat). */
export const sendApprovedToBom = (projectId: string) => api<BomSendSummary>(`/bom-link/projects/${projectId}/send`, { method: "POST", body: "{}" });

const AUTO_LAUNCH_KEY = "bom:auto-launch";
const AUTO_LAUNCH_WINDOW_MS = 60_000;

/** Called right after a BOM login: the launcher then opens BOM Studio by itself (once). */
export function markBomAutoLaunch(): void {
  try { sessionStorage.setItem(AUTO_LAUNCH_KEY, String(Date.now())); } catch { /* storage blocked: the launcher shows its button */ }
}

/** True once, and only within a minute after a BOM login. A later visit with a kept session shows the button instead. */
export function takeBomAutoLaunch(): boolean {
  try {
    const at = Number(sessionStorage.getItem(AUTO_LAUNCH_KEY));
    sessionStorage.removeItem(AUTO_LAUNCH_KEY);
    return Number.isFinite(at) && at > 0 && Date.now() - at < AUTO_LAUNCH_WINDOW_MS;
  } catch { return false; }
}
