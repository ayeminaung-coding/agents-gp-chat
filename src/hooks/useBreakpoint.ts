"use client";

import { useEffect, useState } from "react";

export type Breakpoint = "mobile" | "tablet" | "desktop";

// Mirrors Tailwind's md/lg defaults so the classes and the JS agree on where
// the layout changes shape.
const TABLET_MIN = 768;
const DESKTOP_MIN = 1024;

export function breakpointFor(width: number): Breakpoint {
  if (width >= DESKTOP_MIN) return "desktop";
  if (width >= TABLET_MIN) return "tablet";
  return "mobile";
}

/**
 * Current viewport bucket, recomputed on resize.
 *
 * Server-renders as "desktop" and corrects on mount. Callers that must not
 * flash the wrong layout should gate on their own mounted flag — App does.
 */
export function useBreakpoint(): Breakpoint {
  const [breakpoint, setBreakpoint] = useState<Breakpoint>("desktop");

  useEffect(() => {
    const tablet = window.matchMedia(`(min-width: ${TABLET_MIN}px)`);
    const desktop = window.matchMedia(`(min-width: ${DESKTOP_MIN}px)`);

    function sync() {
      setBreakpoint(desktop.matches ? "desktop" : tablet.matches ? "tablet" : "mobile");
    }

    sync();
    tablet.addEventListener("change", sync);
    desktop.addEventListener("change", sync);
    return () => {
      tablet.removeEventListener("change", sync);
      desktop.removeEventListener("change", sync);
    };
  }, []);

  return breakpoint;
}

/**
 * Whether the device can actually hover.
 *
 * Hover-revealed controls are invisible on a touch screen, so components use
 * this to offer a tap affordance instead.
 */
export function useHasHover(): boolean {
  const [hasHover, setHasHover] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(hover: hover)");
    const sync = () => setHasHover(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return hasHover;
}
