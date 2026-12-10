import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** HEAD_ONLY: Operation Head is final. HEAD_CMD: an in-house amount above the limit also needs CMD (exactly the limit = Head only). */
export type ApprovalMode = "HEAD_ONLY" | "HEAD_CMD";
export interface ApprovalPolicy { limit: number; mode: ApprovalMode; updatedAt: string | null; updatedBy: string | null }
export interface PolicyChange { id: string; at: string | null; by: string | null; role: string | null; changes: { field: string; oldValue: unknown; newValue: unknown }[] }

export const MODE_LABEL: Record<ApprovalMode, string> = { HEAD_ONLY: "Operation Head only", HEAD_CMD: "Operation Head + CMD" };

const P = "/inhouse-approval/policy";
const KEY = ["inhouse-approval", "policy"];

export const useApprovalPolicy = () => useQuery({ queryKey: KEY, queryFn: () => api<ApprovalPolicy>(P) });
export const usePolicyHistory = (enabled = true) => useQuery({ queryKey: [...KEY, "history"], queryFn: () => api<PolicyChange[]>(`${P}/history`), enabled });

export function useSaveApprovalPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: Partial<Pick<ApprovalPolicy, "limit" | "mode">>) => api<ApprovalPolicy>(P, { method: "PUT", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
