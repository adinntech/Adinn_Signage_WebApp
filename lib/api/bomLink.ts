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
