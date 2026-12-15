"use client";

import * as React from "react";
import * as P from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

export const Popover = P.Root;
export const PopoverAnchor = P.Anchor;
export const PopoverTrigger = P.Trigger;

/**
 * Floating panel that opens under its anchor and flips to stay on screen. It sits above the app's dialogs and drawers
 * (z-50). A wheel turned over it is kept away from a dialog's scroll lock, so a list inside it can still be scrolled.
 */
export const PopoverContent = React.forwardRef<React.ComponentRef<typeof P.Content>, React.ComponentProps<typeof P.Content>>(function PopoverContent(
  { className, align = "start", sideOffset = 6, onWheel, ...props },
  ref,
) {
  return (
    <P.Portal>
      <P.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        onWheel={(e) => {
          e.stopPropagation();
          onWheel?.(e);
        }}
        className={cn(
          "picker-in z-[70] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-border bg-surface text-foreground shadow-card outline-none",
          className,
        )}
        {...props}
      />
    </P.Portal>
  );
});
