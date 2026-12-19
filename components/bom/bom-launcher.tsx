"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Boxes, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";
import { launchBomStudio } from "@/lib/api/bomLink";

/**
 * Home of the BOM logins. BOM Studio is a separate app: the CRM has already checked the ID + MPIN, so this page asks the
 * backend for a short-lived hand-over address and opens BOM Studio, already signed in, in this tab.
 */
export function BomLauncher() {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const started = useRef(false);

  const open = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await launchBomStudio();
      window.location.assign(url);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return; // React strict mode runs effects twice; the token is single use
    started.current = true;
    void open();
  }, [open]);

  if (error) return <ErrorState title="BOM Studio could not be opened" error={error} onRetry={() => void open()} />;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-secondary text-primary">
        <Boxes className="size-6" aria-hidden />
      </span>
      <h1 className="mt-5 text-2xl font-semibold text-primary">BOM Studio</h1>
      <p className="mt-2 text-sm text-muted-foreground" role="status">
        {busy ? "Opening BOM Studio, you are already signed in…" : "BOM Studio is ready."}
      </p>
      {busy ? <Loader2 className="mt-4 size-5 animate-spin text-muted-foreground" aria-hidden /> : (
        <Button className="mt-4" onClick={() => void open()}><ExternalLink /> Open BOM Studio</Button>
      )}
    </div>
  );
}
