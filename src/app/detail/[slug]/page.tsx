import { notFound } from "next/navigation";
import {
  detailQuoteBySlug,
  partnerIdForSlug,
  settleDetailQuote,
  takenSlots,
  planVisits,
} from "@/lib/data/detail-quotes-data";
import { settleDetailPlan } from "@/lib/data/detail-plan-data";
import { openDays, type OpenDay } from "@/lib/detail-quotes";
import { isDemoSlug } from "@/lib/data/detail-demo";
import { DetailQuoteView } from "@/components/detail/detail-quote-view";

/** An Apex Shine detailing quote the client can tick add-ons on and pay. */
export const dynamic = "force-dynamic";

export default async function DetailQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const { paid, plan, preview, embed } = await searchParams;

  // Back from the card form: mark it paid here, so the page stops asking.
  if (typeof paid === "string") await settleDetailQuote(slug, paid);
  // Back from signing up for the Monthly plan: switch it on and make the first visit.
  if (typeof plan === "string") await settleDetailPlan(slug, plan);

  const quote = await detailQuoteBySlug(slug, preview === "1");
  if (!quote) notFound();

  // Paid and no time yet: show the days and start times still open.
  let open: OpenDay[] = [];
  if (quote.status === "paid" && !quote.bookedFor) {
    const partnerId = isDemoSlug(slug) ? null : await partnerIdForSlug(slug);
    open = openDays(quote.booking, partnerId ? await takenSlots(partnerId) : []);
  }

  const visits = quote.plan ? await planVisits(quote.id) : [];

  return (
    <DetailQuoteView
      visits={visits}
      quote={quote}
      preview={quote.status === "draft"}
      embedded={embed === "1"}
      openDays={open}
    />
  );
}
