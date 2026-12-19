import { redirect } from "next/navigation";
import { currentPartner } from "@/lib/data/detail-quotes-data";
import { PartnerSettings } from "@/components/detail/partner-settings";

/** Apex's price list, costs and cancellation policy. Logged-in only. */
export const dynamic = "force-dynamic";

export default async function PartnerSettingsPage() {
  const partner = await currentPartner();
  if (!partner) redirect("/detail/login");
  return <PartnerSettings settings={partner.settings} feeBps={partner.feeBps} username={partner.username} />;
}
