import { Suspense } from "react";

import { LightsForm } from "./lights-form";

/** /lights with no partner in the link: the same sign-up, saved as "direct". */
// The proposal is built after the thank-you (county map, measurements, picture).
export const maxDuration = 60;

export default function LightsPage() {
  return (
    <Suspense fallback={null}>
      <LightsForm partner="direct" />
    </Suspense>
  );
}
