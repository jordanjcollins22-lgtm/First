"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { CLARITY_PROJECT_ID, clarityAllowed, validClarityId } from "@/lib/clarity";

declare global {
  interface Window {
    clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
    __jsClarityLoaded?: boolean;
  }
}

/**
 * Loads Clarity on the public pages listed in src/lib/clarity.ts, and on no
 * other page.
 *
 * Each public folder has its own root layout, so moving to a page under a
 * different layout (a proposal, a receipt) is a full page load and Clarity
 * goes with the old page. Inside one layout the move is client-side, and
 * Clarity has no documented way to stop, so if it was loaded and the visitor
 * lands on a page that is not on the list (the salt order page after
 * booking, say) the page is reloaded once, without it.
 */
export function ClarityTag() {
  const pathname = usePathname();

  useEffect(() => {
    const id = CLARITY_PROJECT_ID;
    if (!id || !validClarityId(id)) return;

    const allowed = clarityAllowed(pathname);
    if (!allowed) {
      if (window.__jsClarityLoaded) window.location.reload();
      return;
    }
    if (window.__jsClarityLoaded) return;
    window.__jsClarityLoaded = true;

    const queue: unknown[] = [];
    const stub = ((...args: unknown[]) => {
      queue.push(args);
    }) as NonNullable<Window["clarity"]>;
    stub.q = queue;
    window.clarity = window.clarity ?? stub;

    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.clarity.ms/tag/${id}`;
    document.head.appendChild(script);
  }, [pathname]);

  return null;
}
