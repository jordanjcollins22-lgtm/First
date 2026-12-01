import { Suspense } from "react";

import { JunkForm } from "./junk-form";

/**
 * JS Junk Removal's booking page (Jordan, Dec 1): one screen, the fewest
 * questions that still let us price it. Photos and their words are read
 * for the load size and the proposal is made and sent by itself
 * (lib/data/junk-autopilot.ts). ?test=1 builds it without sending anything.
 */

// Reading the photos takes a few seconds on top of the usual.
export const maxDuration = 60;

export default function JunkPage() {
  return (
    <Suspense fallback={null}>
      <JunkForm />
    </Suspense>
  );
}
