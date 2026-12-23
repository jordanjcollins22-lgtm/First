"use client";

import { useEffect } from "react";

import { trackLandingStep } from "@/lib/landing-step-client";
import type { LandingPage } from "@/lib/landing-steps";

/** Notes a landing-page step from a server page, such as "paid" on the thank-you page. */
export function TrackStep({ page, step }: { page: LandingPage; step: string }) {
  useEffect(() => {
    trackLandingStep(page, step);
  }, [page, step]);
  return null;
}
