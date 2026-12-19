import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiUpload } from "@/lib/api";

export interface InhouseBank { name: string; mobile: string; accountHolderName: string; accountNumber: string; ifsc: string; bankName: string }
export interface InhousePerson { id: string; name: string; email: string | null; employeeId: string | null; phone: string | null; isActive: boolean; bank: InhouseBank | null }
export interface AllowanceLine { fromDate: string; toDate: string; description: string; days: number; perDay: number }
export interface AllowanceRequest {
  _id: string; requestId: string; projectCode?: string; projectName?: string; userName?: string; employeeId?: string;
  totalAmount: number; status: "SENT" | "FAILED"; to: string[]; sentAt?: string; error?: string; createdAt: string;
  rows: (AllowanceLine & { amount: number })[]; account: Partial<InhouseBank>;
}

const P = "/inhouse-allowance";
const KEY = ["inhouse-allowance"];

export const useInhousePeople = () => useQuery({ queryKey: [...KEY, "people"], queryFn: () => api<InhousePerson[]>(`${P}/people`) });
export const useAllowanceRequests = (projectId?: string) =>
  useQuery({ queryKey: [...KEY, "requests", projectId ?? "all"], queryFn: () => api<AllowanceRequest[]>(`${P}/requests${projectId ? `?projectId=${projectId}` : ""}`) });

export function useSaveInhouseBank() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, bank }: { userId: string; bank: InhouseBank }) => api(`${P}/people/${userId}`, { method: "PUT", body: JSON.stringify(bank) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export interface AllowanceDraftInput { projectId: string; userId: string; rows: AllowanceLine[]; account?: InhouseBank }
export interface AllowanceMailDraft {
  to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; total: number;
  variables: [string, string | null][];
  mail: { enabled: boolean; identities: string[] };
}
export interface AllowanceMailInput extends AllowanceDraftInput { to: string[]; cc: string[]; bcc: string[]; from?: string; subject: string; body: string; requestKey: string }

/** The compose screen's starting values (recipients from Mail settings, subject, message, variables). */
export const useAllowanceMailDraft = () => useMutation({ mutationFn: (b: AllowanceDraftInput) => api<AllowanceMailDraft>(`${P}/mail-draft`, { method: "POST", body: JSON.stringify(b) }) });

/** Sends the written mail: the mail as JSON in "data", the documents as "files". */
export function useSendAllowance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ files, ...mail }: AllowanceMailInput & { files: File[] }) => {
      const fd = new FormData();
      fd.append("data", JSON.stringify(mail));
      files.forEach((f) => fd.append("files", f));
      return apiUpload<AllowanceRequest>(`${P}/requests`, fd);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** 2026-12-15: in-house suspense released in two parts; the balance goes once the first release is cleared by approved bills. */
export interface BalanceRelease { id: string; projectId: string; projectCode: string | null; projectName: string | null; userId: string; name: string | null; employeeId: string | null; area: string; shops: number; approved: number; released: number; used: number; balance: number; cleared: boolean }
export const useBalanceReleases = () => useQuery({ queryKey: [...KEY, "balance-releases"], queryFn: () => api<BalanceRelease[]>(`${P}/balance-releases`) });
export function useReleaseBalance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ released: number; balance?: number; adjusted?: number; mail: { sent: number; error?: string } }>(`${P}/balance-releases/${id}/release`, { method: "POST" }),
    // 2026-12-19: the Recce Bills page shows the release too.
    onSuccess: () => { qc.invalidateQueries({ queryKey: KEY }); qc.invalidateQueries({ queryKey: ["recce-bills"] }); },
  });
}
