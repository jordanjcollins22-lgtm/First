import { Suspense } from "react";

import { LightsForm } from "../lights-form";
import { partnerSlug } from "@/lib/partner-lights";

/**
 * The Christmas lights sign-up a partner sends their customers (Jordan,
 * Dec 5: Harrison's lawn care customers). /lights/harrison saves every
 * sign-up under Harrison, so we can see what his link brought in. Nothing
 * is sent to the customer by itself: the team gets a text and builds their
 * picture and price by hand, like the Facebook leads.
 */
// The proposal is built after the thank-you (county map, measurements, picture).
export const maxDuration = 60;

export default async function PartnerLightsPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  return (
    <Suspense fallback={null}>
      <LightsForm partner={partnerSlug(ref)} />
    </Suspense>
  );
}
