import { notFound } from "next/navigation";
import { detailQuoteBySlug } from "@/lib/detail-quotes";
import { detailPaid } from "@/lib/actions/public-detail-actions";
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
  const { paid } = await searchParams;
  const quote = detailQuoteBySlug(slug);
  if (!quote) notFound();

  const result = typeof paid === "string" ? await detailPaid(slug, paid) : { paid: false, amountCents: 0 };

  return <DetailQuoteView quote={quote} paidCents={result.paid ? result.amountCents : null} />;
}
