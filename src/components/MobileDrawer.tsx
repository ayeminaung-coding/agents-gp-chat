"use client";

import { useEffect } from "react";

interface MobileDrawerProps {
  open: boolean;
  side: "left" | "right";
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Off-canvas host for the side panels below the desktop breakpoint.
 *
 * The panel stays mounted while closed so its scroll position and any local
 * state survive a toggle; it is just translated off-screen and hidden from
 * assistive tech.
 */
export default function MobileDrawer({ open, side, label, onClose, children }: MobileDrawerProps) {
  // Escape closes whichever drawer is showing.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const hidden = side === "left" ? "-translate-x-full" : "translate-x-full";

  return (
    <>
      {/* Backdrop — only interactive while open, so a closed drawer cannot
          swallow taps meant for the chat underneath. */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 z-[var(--z-drawer-backdrop)] transition-opacity duration-200 ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)" }}
      />

      {/* A div, not an aside: the panels it wraps are asides themselves and
          nesting the landmarks would double them up for screen readers. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        inert={!open}
        className={`drawer-panel fixed inset-y-0 z-[var(--z-drawer)] flex w-[min(85vw,300px)] max-w-[300px] ${
          side === "left" ? "left-0" : "right-0"
        } ${open ? "translate-x-0" : hidden}`}
        style={{ background: "var(--background)" }}
      >
        {children}
      </div>
    </>
  );
}
