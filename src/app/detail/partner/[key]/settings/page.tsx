import { notFound } from "next/navigation";
import { partnerByKey } from "@/lib/data/detail-quotes-data";
import { PartnerSettings } from "@/components/detail/partner-settings";

/** Apex's price list: vehicle prices, add-ons, and what a job costs them. */
export const dynamic = "force-dynamic";

export default async function PartnerSettingsPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  const partner = await partnerByKey(key);
  if (!partner) notFound();
  return (
    <PartnerSettings
      partnerKey={partner.key}
      settings={partner.settings}
      feeBps={partner.feeBps}
    />
  );
}
