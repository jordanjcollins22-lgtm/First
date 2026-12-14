import { notFound, redirect } from "next/navigation";
import { currentPartner, partnerQuote } from "@/lib/data/detail-quotes-data";
import { QuoteEditor } from "@/components/detail/quote-editor";

/** Write one quote: the job, the P&L, then the client link. Logged-in only. */
export const dynamic = "force-dynamic";

export default async function PartnerQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const partner = await currentPartner();
  if (!partner) redirect("/detail/login");
  const quote = await partnerQuote(partner, id);
  if (!quote) notFound();
  return <QuoteEditor quote={quote} settings={partner.settings} feeBps={partner.feeBps} />;
}
