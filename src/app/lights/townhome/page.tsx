import type { Metadata } from "next";
import { Suspense } from "react";

import { INSTALL_DAYS } from "@/lib/townhome-lights";
import { TownhomeForm } from "./townhome-form";

export const metadata: Metadata = {
  title: "Townhome Christmas lights, $249 installed",
  description: "Leftover lights special: townhome roofline lights installed for $249. Book and pay in a minute. Harford County, MD.",
};

// Days drop off the list once they've passed (Eastern time).
export const dynamic = "force-dynamic";

/** /lights/townhome: pick a package, type your details, pay. */
export default function TownhomeLightsPage() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const days = INSTALL_DAYS.filter((d) => d.key === "any" || d.key >= today).map((d) => ({ key: d.key, label: d.label }));
  return (
    <Suspense fallback={null}>
      <TownhomeForm days={days} />
    </Suspense>
  );
}
