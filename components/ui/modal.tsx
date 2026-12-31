"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Accessible dialog (centered) or drawer (right side) with subtle motion. */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  variant = "dialog",
  className,
  titleClassName,
  dismissible = true,
  persistent,
  headerAction,
  titleExtra,
  side = "right",
  icon,
  locked,
}: {
  /** A save is running: the Close button is disabled and Esc / outside clicks do nothing until it ends. */
  locked?: boolean;
  /** Optional tile before the title (for example a module icon). */
  icon?: React.ReactNode;
  /** Drawer only: the edge it slides in from. */
  side?: "left" | "right";
  /** A button beside the close icon (for example "History"). */
  headerAction?: React.ReactNode;
  /** Shown beside the title (for example the chosen file). */
  titleExtra?: React.ReactNode;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  variant?: "dialog" | "drawer";
  className?: string;
  titleClassName?: string;
  /** false: closes only through its Close button (or the caller's Cancel), not by Escape or a click outside. */
  dismissible?: boolean;
  /** Forms: a click, toast or another popup outside must not close it and lose what was typed. Only Close / Cancel (and Esc) do. */
  persistent?: boolean;
}) {
  const keep = (e: Event) => {
    if (!dismissible || locked) e.preventDefault();
  };
  const drawer = variant === "drawer";
  const dx = side === "left" ? -48 : 48;
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!(locked && !o)) onOpenChange(o); }}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/40"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </Dialog.Overlay>
            <div
              className={cn(
                "pointer-events-none fixed inset-0 z-50 flex",
                drawer ? (side === "left" ? "justify-start" : "justify-end") : "items-center justify-center p-4",
              )}
            >
              <Dialog.Content asChild forceMount onEscapeKeyDown={keep} onPointerDownOutside={keep} onInteractOutside={persistent || locked ? (e: Event) => e.preventDefault() : keep}>
                <motion.div
                  className={cn(
                    "pointer-events-auto flex max-h-full min-h-0 flex-col bg-surface shadow-card focus:outline-none",
                    drawer ? "h-full w-full max-w-xl" : "w-full max-w-lg rounded-lg border border-border",
                    className,
                  )}
                  initial={drawer ? { x: dx, opacity: 0 } : { y: 12, opacity: 0, scale: 0.98 }}
                  animate={drawer ? { x: 0, opacity: 1 } : { y: 0, opacity: 1, scale: 1 }}
                  exit={drawer ? { x: dx, opacity: 0 } : { y: 8, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                    {icon}
                    <div className="min-w-0">
                      <Dialog.Title className={cn("text-base font-semibold text-primary", titleClassName)}>{title}</Dialog.Title>
                      <Dialog.Description className={cn("mt-0.5 text-sm text-muted-foreground", !description && "sr-only")}>
                        {description ?? title}
                      </Dialog.Description>
                    </div>
                    {titleExtra}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {headerAction}
                      <Dialog.Close
                        aria-label="Close"
                        disabled={locked}
                        title={locked ? "Saving, please wait" : undefined}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <X className="size-5" aria-hidden />
                      </Dialog.Close>
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
                  {footer && (
                    <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
                  )}
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
