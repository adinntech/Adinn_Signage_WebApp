"use client";

import { createContext, useContext } from "react";

/**
 * 2026-12-22: Recce Tracking "Approval view" filter: All / Operations approved (team: Operations or CS) / Client approved.
 * Null outside Recce Tracking, so the shared unit screens behave as before everywhere else.
 */
export type ApprovalView = "all" | "team" | "client";
export const ApprovalViewContext = createContext<ApprovalView | null>(null);
export const useApprovalView = () => useContext(ApprovalViewContext);
