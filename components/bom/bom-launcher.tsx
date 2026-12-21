"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Boxes, ExternalLink, Loader2, LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";
import { launchBomStudio, takeBomAutoLaunch } from "@/lib/api/bomLink";

/**
 * Home of the BOM logins. BOM Studio is a separate app: the CRM has already checked the ID + MPIN, so this page asks the
 * backend for a short-lived hand-over address and opens BOM Studio, already signed in, in this tab.
 * It opens by itself only right after a BOM login; a visit with a kept session shows the button and Sign out instead,
 * so the person can always get back to the login screen.
 */
export function BomLauncher() {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const { logout } = useAuth();
  const router = useRouter();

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
    if (takeBomAutoLaunch()) void open();
  }, [open]);

  if (error) return <ErrorState title="BOM Studio could not be opened" error={error} onRetry={() => void open()} />;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-secondary text-primary">
        <Boxes className="size-6" aria-hidden />
      </span>
      <h1 className="mt-5 text-2xl font-semibold text-primary">BOM Studio</h1>
      <p className="mt-2 text-sm text-muted-foreground" role="status">
        {busy ? "Opening BOM Studio, you are already signed in…" : "You are signed in. Open BOM Studio, or sign out to use another login."}
      </p>
      {busy ? <Loader2 className="mt-4 size-5 animate-spin text-muted-foreground" aria-hidden /> : (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button onClick={() => void open()}><ExternalLink /> Open BOM Studio</Button>
          <Button variant="outline" onClick={async () => { await logout(); router.replace("/login"); }}><LogOut /> Sign out</Button>
        </div>
      )}
    </div>
  );
}
