import { isPrintfulConfigured, isStripeConfigured } from "@/lib/env";
import { IRON_ON, MERCH_ITEMS, VENDOR_MERCH } from "@/lib/merch";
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
  return (
    <MerchShop
      items={MERCH_ITEMS}
      vendorItems={VENDOR_MERCH}
      ironOn={IRON_ON}
      ready={isPrintfulConfigured && isStripeConfigured}
      paid={Boolean(paid)}
      focus={typeof item === "string" ? item : null}
    />
  );
}
