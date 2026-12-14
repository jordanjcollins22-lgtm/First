import { notFound } from "next/navigation";
import { partnerByKey, partnerQuote } from "@/lib/data/detail-quotes-data";
import { QuoteEditor } from "@/components/detail/quote-editor";

/** Write one quote: the job, the price, the P&L, then the client link. */
export const dynamic = "force-dynamic";

export default async function PartnerQuotePage({
  params,
}: {
  params: Promise<{ key: string; id: string }>;
}) {
  const { key, id } = await params;
  const partner = await partnerByKey(key);
  if (!partner) notFound();
  const quote = await partnerQuote(partner, id);
  if (!quote) notFound();
  return (
    <QuoteEditor
      partnerKey={partner.key}
      quote={quote}
      settings={partner.settings}
      feeBps={partner.feeBps}
    />
  );
}
