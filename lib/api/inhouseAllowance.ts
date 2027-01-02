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
export type InhouseMailSource = "CMD_APPROVAL" | "OVERFLOW_RELEASE" | "BALANCE_RELEASE" | "EXCESS_RETURN";
/** 2026-12-28: Accounts' answer on a mail (read from their reply, or marked by hand). */
export type PaymentStatus = "AWAITING" | "PAID" | "REJECTED" | "REVIEW" | "MIXED";
export interface PaymentReply { status: string | null; from: string | null; receivedAt: string | null; snippet: string | null; reason: string | null; manual: boolean; at: string | null }
export interface MailPayment { status: PaymentStatus; reply: PaymentReply | null }
export interface InhouseMail {
  id: string; projectId: string; projectCode: string | null; projectName: string | null; client?: string | null; orderNo?: string | null; people: string[]; userIds?: string[]; subject?: string | null; versions?: number[]; amount: number;
  to: string[]; cc: string[]; status: "SENT" | "FAILED"; error: string | null; sentAt: string | null; createdAt: string | null; attempts: number; resentAt: string | null; canResend: boolean;
  source?: InhouseMailSource | null; payment?: MailPayment | null;
}
/** "ALL" (2026-12-28, Recce Tracking): every allowance mail; userId = one person's lines. */
export const useInhouseMails = (source: InhouseMailSource | "ALL", projectId?: string, userId?: string) => {
  const qs = new URLSearchParams({ ...(source !== "ALL" ? { source } : {}), ...(projectId ? { projectId } : {}), ...(userId ? { userId } : {}) }).toString();
  return useQuery({ queryKey: ["inhouse-mails", source, projectId ?? "all", userId ?? "all"], queryFn: () => api<InhouseMail[]>(`/inhouse-mails${qs ? `?${qs}` : ""}`) });
};
export function useMarkInhousePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; status: "PAID" | "REJECTED"; note?: string; userId?: string }) => api<{ status: string; count: number }>(`/inhouse-mails/${encodeURIComponent(id)}/payment`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inhouse-mails"] }),
  });
}
/** Reads the reply mailbox now for these mails (Accounts' answers). */
export function useCheckInhouseReplies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api<{ checked: number; outcomes: Record<string, number> }>("/inhouse-mails/check-replies", { method: "POST", body: JSON.stringify({ ids }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["inhouse-mails"] }),
  });
}
/** 2026-12-26 (CMD): one saved mail, read only (opening it never sends anything). */
export interface InhouseMailDetail {
  id: string; source: string | null; projectCode: string | null; projectName: string | null; to: string[]; cc: string[]; bcc: string[]; subject: string | null; body: string; attachments: string[];
  status: "SENT" | "FAILED"; error: string | null; sentAt: string | null; createdAt: string | null; attempts: number; resentAt: string | null; versions: number[];
  people: { userId?: string; name: string | null; employeeId: string | null; version: number | null; total: number; rows: { fromDate: string; toDate: string; description: string; days: number; perDay: number; amount: number }[]; payment?: MailPayment | null; history?: PaymentReply[] }[];
  payment?: MailPayment | null;
}
export const useInhouseMailDetail = (id: string | null) =>
  useQuery({ queryKey: ["inhouse-mails", "detail", id], queryFn: () => api<InhouseMailDetail>(`/inhouse-mails/${encodeURIComponent(id!)}`), enabled: !!id });
export function useResendInhouseMail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ sent: boolean }>(`/inhouse-mails/${encodeURIComponent(id)}/resend`, { method: "POST" }),
    // 2027-01-01: an excess return mail resent changes the Recce Bills excess state too.
    onSettled: () => { qc.invalidateQueries({ queryKey: ["inhouse-mails"] }); qc.invalidateQueries({ queryKey: ["recce-bills", "excess"] }); },
  });
}

/** 2027-01-01: excess return mail of one in-house person (Operations, Recce Bills). Backend figures only. */
export interface ExcessPerson {
  userId: string; name: string; employeeId: string | null; approved: number; released: number; bills: number; billCount: number; pendingBills: number;
  returnAmount: number; returnedValue: number; returns: { id: string; returnNo: string; amount: number }[];
  show: boolean; canSend: boolean; blocked: string | null; lastMail: { requestId: string; status: "SENT" | "FAILED"; sentAt: string | null; amount: number } | null;
}
export interface ExcessReturns { project: { id: string; code: string; name: string }; to: string[]; cc: string[]; bcc: string[]; subject: string; people: ExcessPerson[]; lockedBillIds: string[] }
export const useExcessReturns = (projectId: string) =>
  // Under "recce-bills": every bill / return action (verify, reject, undo, return approve) refreshes it too.
  useQuery({ queryKey: ["recce-bills", "excess", projectId], queryFn: () => api<ExcessReturns>(`/excess-returns?projectId=${projectId}`), enabled: !!projectId });
export function useSendExcessReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { projectId: string; userId: string }) => api<{ requestId: string; name: string; returnAmount: number }>("/excess-returns/send", { method: "POST", body: JSON.stringify(b) }),
    // A failed send is saved for resend too, so refresh either way.
    onSettled: () => { qc.invalidateQueries({ queryKey: ["inhouse-mails"] }); qc.invalidateQueries({ queryKey: ["recce-bills"] }); },
  });
}

/** 2026-12-15: in-house suspense released in two parts; the balance goes once the first release is cleared by approved bills. */
export interface BalanceRelease { id: string; projectId: string; projectCode: string | null; projectName: string | null; userId: string; name: string | null; employeeId: string | null; area: string; shops: number; approved: number; released: number; used: number; balance: number; cleared: boolean }
export const useBalanceReleases = () => useQuery({ queryKey: [...KEY, "balance-releases"], queryFn: () => api<BalanceRelease[]>(`${P}/balance-releases`) });
export function useReleaseBalance() {
  const qc = useQueryClient();
  return useMutation({
    // 2026-12-28: message = the reply text Operations typed (none = the default text).
    mutationFn: (v: string | { id: string; message?: string }) => {
      const id = typeof v === "string" ? v : v.id;
      const message = typeof v === "string" ? undefined : v.message;
      return api<{ released: number; balance?: number; adjusted?: number; mail: { sent: number; error?: string; threaded?: boolean } }>(`${P}/balance-releases/${id}/release`, { method: "POST", ...(message ? { body: JSON.stringify({ message }) } : {}) });
    },
    // 2026-12-19: the Recce Bills page shows the release too.
    onSuccess: () => { qc.invalidateQueries({ queryKey: KEY }); qc.invalidateQueries({ queryKey: ["recce-bills"] }); qc.invalidateQueries({ queryKey: ["inhouse-mails"] }); },
  });
}
/** 2026-12-28: the reply box of a balance release: recipients, the CMD mail thread it goes in, the default text. */
export interface BalanceReplyDraft { to: string[]; cc: string[]; subject: string; thread: { requestId: string; sentAt: string | null } | null; message: string; amount: number }
export const useBalanceReplyDraft = (id: string | null) =>
  useQuery({ queryKey: [...KEY, "reply-draft", id], queryFn: () => api<BalanceReplyDraft>(`${P}/balance-releases/${id}/reply-draft`), enabled: !!id, staleTime: 0, gcTime: 0 });
