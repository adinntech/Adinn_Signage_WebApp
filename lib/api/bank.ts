"use client";

import { useMutation } from "@tanstack/react-query";
import { apiUpload } from "@/lib/api";

export interface BankDetails { name: string; mobile: string; accountHolderName: string; accountNumber: string; ifsc: string; bankName: string }
export type ScannedBank = Partial<Pick<BankDetails, "accountHolderName" | "accountNumber" | "ifsc" | "bankName">> & { /** Warnings, e.g. the usual account number length of the bank. */ notes?: string[] };

/** Reads a cheque / passbook photo. Nothing is saved: the person checks the filled boxes and presses Save. */
export const useScanBank = () =>
  useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return apiUpload<ScannedBank>("/bank-scan", body);
    },
  });
