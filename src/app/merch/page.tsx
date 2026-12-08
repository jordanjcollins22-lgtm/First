import { isPrintfulConfigured, isStripeConfigured } from "@/lib/env";
import { IRON_ON, MERCH_DESIGNS, MERCH_ITEMS, VENDOR_MERCH } from "@/lib/merch";
import { readDesignDecisions } from "@/lib/data/merch-approvals";
import { getCurrentProfile } from "@/lib/data/team";
import { isOwnerLevel } from "@/lib/roles";
import { MerchShop } from "@/components/merch/merch-shop";

/**
 * The merch page the marketing map's Order buttons open.
 *
 * Pick sizes, enter where it ships, see Printful's exact price plus $1, pay by
 * card. The Stripe webhook then places the order with Printful, which prints
 * it and ships it straight to that address.
 */
export const dynamic = "force-dynamic";

export default async function MerchPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { paid, item } = await searchParams;
  const [decisions, profile] = await Promise.all([
    readDesignDecisions().catch(() => ({})),
    getCurrentProfile().catch(() => null),
  ]);
  return (
    <MerchShop
      designs={MERCH_DESIGNS}
      decisions={decisions}
      canApprove={Boolean(profile && isOwnerLevel(profile.roles))}
      items={MERCH_ITEMS}
      vendorItems={VENDOR_MERCH}
      ironOn={IRON_ON}
      ready={isPrintfulConfigured && isStripeConfigured}
      paid={Boolean(paid)}
      focus={typeof item === "string" ? item : null}
    />
  );
}
