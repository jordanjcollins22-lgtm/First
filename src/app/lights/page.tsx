import { Suspense } from "react";

import { LightsLanding } from "./landing";

/**
 * /lights with no partner in the link: the Christmas lights landing page
 * for ads and our own posts. Sign-ups are saved as "direct". Partner links
 * (/lights/<partner>) keep their own plain form, which doesn't name us.
 */
export default function LightsPage() {
  return (
    <Suspense fallback={null}>
      <LightsLanding partner="direct" />
    </Suspense>
  );
}
