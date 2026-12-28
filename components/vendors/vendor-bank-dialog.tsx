"use client";

import { useState } from "react";
import { BankFields, checkBank, EMPTY_BANK } from "@/components/bank/bank-details";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrorsOf } from "@/lib/api";
import type { BankDetails } from "@/lib/api/bank";
import { useSaveVendorBank, type ZohoVendorRow } from "@/lib/api/vendors";

/** Account details of a vendor that has a cost. */
export function VendorBankDialog({ vendor, onClose }: { vendor: ZohoVendorRow; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveVendorBank();
  const [bank, setBank] = useState<BankDetails>(() => vendor.bank ?? { ...EMPTY_BANK, name: vendor.name.slice(0, 80), mobile: vendor.mobile ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit() {
    const e = checkBank(bank);
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({ contactId: vendor.zohoContactId, bank }, {
      onSuccess: () => { toast(`${vendor.name}: account details saved`); onClose(); },
      onError: (err) => { const fe = fieldErrorsOf(err); if (Object.keys(fe).length) setErrors(fe); else toast(errorMessage(err), "error"); },
    });
  }

  return (
    <Modal persistent open locked={save.isPending} onOpenChange={(o) => !o && onClose()} title={`Account details - ${vendor.name}`} description={vendor.vendorNo ? `Vendor ID ${vendor.vendorNo}` : "Vendor payment account"} className="max-w-xl"
      footer={<><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save details</Button></>}>
      <BankFields value={bank} onChange={setBank} errors={errors} idp="vb-" />
    </Modal>
  );
}
