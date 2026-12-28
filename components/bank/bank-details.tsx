"use client";

import { useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useScanBank, type BankDetails } from "@/lib/api/bank";
import { isMobile, normalizeMobile } from "@/lib/validation";

export const EMPTY_BANK: BankDetails = { name: "", mobile: "", accountHolderName: "", accountNumber: "", ifsc: "", bankName: "" };
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const LABELS = { accountHolderName: "account holder", accountNumber: "account number", ifsc: "IFSC", bankName: "bank name" } as const;

/** Client-side check; the server repeats it. Returns field -> message. */
export function checkBank(b: BankDetails): Record<string, string> {
  const e: Record<string, string> = {};
  if (b.name.trim().length < 2) e.name = "Enter the name";
  if (!isMobile(b.mobile)) e.mobile = "Enter a 10 digit mobile number";
  if (b.accountHolderName.trim().length < 2) e.accountHolderName = "Enter the account holder name";
  if (!/^\d{9,18}$/.test(b.accountNumber)) e.accountNumber = "Account number must be 9 to 18 digits";
  if (!IFSC.test(b.ifsc)) e.ifsc = "Enter a valid IFSC code (for example ICIC0006122)";
  if (b.bankName.trim().length < 2) e.bankName = "Enter the bank name";
  return e;
}

/** The six account fields, with "read from a cheque / passbook photo". Used for in-house people and vendors. */
export function BankFields({ value, onChange, errors, idp }: { value: BankDetails; onChange: (b: BankDetails) => void; errors: Record<string, string>; idp: string }) {
  const toast = useToast();
  const scan = useScanBank();
  const file = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<string | null>(null);
  const set = (k: keyof BankDetails) => (v: string) => onChange({ ...value, [k]: v });

  function read(f: File) {
    setResult(null);
    if (f.size > 8 * 1024 * 1024) return toast("The file must be under 8 MB", "error");
    scan.mutate(f, {
      onSuccess: (found) => {
        const keys = (Object.keys(LABELS) as (keyof typeof LABELS)[]).filter((k) => found[k]);
        if (!keys.length) return setResult(["No account details could be read. Try a closer, straight photo in good light or another file, or type them.", ...(found.notes ?? [])].join(" "));
        const { notes = [], ...fields } = found;
        onChange({ ...value, ...fields });
        const missing = Object.values(LABELS).filter((l) => !keys.some((k) => LABELS[k] === l));
        setResult(`Filled: ${keys.map((k) => LABELS[k]).join(", ")}.${missing.length ? ` Type: ${missing.join(", ")}.` : ""} ${notes.length ? ` ${notes.join(" ")}` : ""} Check every number against the photo before saving.`);
      },
      onError: (e) => toast(errorMessage(e), "error"),
    });
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-dashed border-royal/40 bg-[#eef4ff] p-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-navy">Upload a cancelled cheque, passbook or vendor form (photo, PDF or Excel) to fill the account fields.</p>
          <Button type="button" variant="outline" loading={scan.isPending} onClick={() => file.current?.click()}>
            <ScanLine className="size-4" aria-hidden />{scan.isPending ? "Reading…" : "Upload file"}
          </Button>
          <input
            ref={file}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,.bmp,.pdf,.xlsx,.xls"
            className="sr-only"
            tabIndex={-1}
            aria-label="Cheque, passbook or vendor form"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }}
          />
        </div>
        {result && <p role="status" className="mt-2 text-xs font-medium text-navy">{result}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${idp}name`} required error={errors.name}><Input id={`${idp}name`} value={value.name} maxLength={80} onChange={(e) => set("name")(e.target.value)} /></Field>
        <Field label="Mobile number" htmlFor={`${idp}mobile`} required error={errors.mobile}><Input id={`${idp}mobile`} format="phone" value={value.mobile} onChange={(e) => set("mobile")(normalizeMobile(e.target.value))} /></Field>
        <Field label="Account holder name" htmlFor={`${idp}holder`} required error={errors.accountHolderName}><Input id={`${idp}holder`} value={value.accountHolderName} maxLength={80} onChange={(e) => set("accountHolderName")(e.target.value)} /></Field>
        <Field label="Account number" htmlFor={`${idp}acc`} required error={errors.accountNumber}><Input id={`${idp}acc`} format="account" value={value.accountNumber} onChange={(e) => set("accountNumber")(e.target.value)} /></Field>
        <Field label="IFSC code" htmlFor={`${idp}ifsc`} required error={errors.ifsc}><Input id={`${idp}ifsc`} format="ifsc" value={value.ifsc} onChange={(e) => set("ifsc")(e.target.value)} /></Field>
        <Field label="Bank name" htmlFor={`${idp}bank`} required error={errors.bankName}><Input id={`${idp}bank`} value={value.bankName} maxLength={80} onChange={(e) => set("bankName")(e.target.value)} /></Field>
      </div>
    </div>
  );
}
