"use client";

import * as React from "react";
import { createPortal } from "react-dom";

/** The two ends of the wizard's fixed bottom bar (the step flow sits between them). */
export interface FooterSlots {
  left: HTMLElement | null;
  right: HTMLElement | null;
}

/** A step's own buttons, drawn in the bottom bar so they stay in view while the step scrolls. */
export function FooterActions({ slots, left, right }: { slots: FooterSlots; left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <>
      {left && slots.left ? createPortal(left, slots.left) : null}
      {right && slots.right ? createPortal(right, slots.right) : null}
    </>
  );
}
