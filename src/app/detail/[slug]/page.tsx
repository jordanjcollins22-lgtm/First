import { notFound } from "next/navigation";
import {
  detailQuoteBySlug,
  settleDetailQuote,
} from "@/lib/data/detail-quotes-data";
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
  const { paid, preview, embed } = await searchParams;

  // Back from the card form: mark it paid here, so the page stops asking.
  if (typeof paid === "string") await settleDetailQuote(slug, paid);

  const quote = await detailQuoteBySlug(slug, preview === "1");
  if (!quote) notFound();

  return <DetailQuoteView quote={quote} preview={quote.status === "draft"} embedded={embed === "1"} />;
}
