import { notFound } from "next/navigation";
import { detailQuoteBySlug } from "@/lib/data/detail-quotes-data";
import { RequestForm } from "@/components/detail/request-form";

/** A client's refer-a-friend link: their friend asks Apex for a quote with money off. */
export const dynamic = "force-dynamic";

export default async function FriendPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const referrer = await detailQuoteBySlug(slug, false);
  if (!referrer || referrer.status !== "paid" || !referrer.referral.enabled)
    notFound();
  return (
    <RequestForm
      mode="friend"
      refSlug={slug}
      referrerFirst={referrer.clientName.trim().split(" ")[0] || "Your friend"}
      friendOffCents={referrer.referral.friendOffCents}
    />
  );
}
