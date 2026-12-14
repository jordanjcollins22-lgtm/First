import { notFound } from "next/navigation";
import { partnerByKey, partnerQuotes } from "@/lib/data/detail-quotes-data";
import { PartnerHome } from "@/components/detail/partner-home";

/**
 * Apex Shine's home screen: every quote they've written, and a button to
 * write a new one. The key in the link is their whole access.
 */
export const dynamic = "force-dynamic";

export default async function PartnerHomePage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  const partner = await partnerByKey(key);
  if (!partner) notFound();
  const quotes = await partnerQuotes(partner);
  return (
    <PartnerHome
      partnerKey={partner.key}
      partnerName={partner.name}
      feeBps={partner.feeBps}
      quotes={quotes}
    />
  );
}
