import { redirect } from "next/navigation";
import { currentPartner } from "@/lib/data/detail-quotes-data";
import { PartnerLogin } from "@/components/detail/partner-login";

/** Apex's sign-in. Already signed in goes straight to their quotes. */
export const dynamic = "force-dynamic";

export default async function DetailLoginPage() {
  if (await currentPartner()) redirect("/detail/partner");
  return <PartnerLogin />;
}
