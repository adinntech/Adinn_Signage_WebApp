import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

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

/** 2026-12-24: To / Cc / Bcc of the CMD approval and overflow release mails (INHOUSE_ALLOWANCE routing). */
export interface AllowanceRecipients { to: string[]; cc: string[]; bcc: string[]; isDefault?: boolean }
export const useAllowanceRecipients = () => useQuery({ queryKey: [...KEY, "recipients"], queryFn: () => api<AllowanceRecipients>(`${P}/recipients`) });
export function useSaveAllowanceRecipients() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { to: string[]; cc: string[]; bcc: string[] }) => api<AllowanceRecipients>(`${P}/recipients`, { method: "PUT", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** 2026-12-24 (CMD): the CMD approval / overflow release mails, sent or failed, with resend. */
export type InhouseMailSource = "CMD_APPROVAL" | "OVERFLOW_RELEASE";
export interface InhouseMail {
  id: string; projectId: string; projectCode: string | null; projectName: string | null; people: string[]; userIds?: string[]; subject?: string | null; versions?: number[]; amount: number;
  to: string[]; cc: string[]; status: "SENT" | "FAILED"; error: string | null; sentAt: string | null; createdAt: string | null; attempts: number; resentAt: string | null; canResend: boolean;
}
export const useInhouseMails = (source: InhouseMailSource, projectId?: string) =>
  useQuery({ queryKey: ["inhouse-mails", source, projectId ?? "all"], queryFn: () => api<InhouseMail[]>(`/inhouse-mails?source=${source}${projectId ? `&projectId=${projectId}` : ""}`) });
/** 2026-12-26 (CMD): one saved mail, read only (opening it never sends anything). */
export interface InhouseMailDetail {
  id: string; source: string | null; projectCode: string | null; projectName: string | null; to: string[]; cc: string[]; bcc: string[]; subject: string | null; body: string; attachments: string[];
  status: "SENT" | "FAILED"; error: string | null; sentAt: string | null; createdAt: string | null; attempts: number; resentAt: string | null; versions: number[];
  people: { name: string | null; employeeId: string | null; version: number | null; total: number; rows: { fromDate: string; toDate: string; description: string; days: number; perDay: number; amount: number }[] }[];
}
export const useInhouseMailDetail = (id: string | null) =>
  useQuery({ queryKey: ["inhouse-mails", "detail", id], queryFn: () => api<InhouseMailDetail>(`/inhouse-mails/${encodeURIComponent(id!)}`), enabled: !!id });
export function useResendInhouseMail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ sent: boolean }>(`/inhouse-mails/${encodeURIComponent(id)}/resend`, { method: "POST" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inhouse-mails"] }),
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
