import { redirect } from "next/navigation";
import {
  currentPartner,
  partnerPortfolio,
  partnerQuotes,
} from "@/lib/data/detail-quotes-data";
import { PartnerHome } from "@/components/detail/partner-home";

/** Apex's home screen: every quote they've written. Logged-in only. */
export const dynamic = "force-dynamic";

export default async function PartnerHomePage() {
  const partner = await currentPartner();
  if (!partner) redirect("/detail/login");
  const [quotes, portfolio] = await Promise.all([
    partnerQuotes(partner),
    partnerPortfolio(partner.id),
  ]);
  return (
    <PartnerHome
      partnerName={partner.name}
      feeBps={partner.feeBps}
      quotes={quotes}
      booking={partner.settings.booking}
      bookingUrl={
        partner.username ? `/detail/book/${partner.username}` : undefined
      }
      affiliatePct={partner.settings.affiliatePct}
      portfolio={portfolio}
    />
  );
}
