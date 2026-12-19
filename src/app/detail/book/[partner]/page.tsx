import { notFound } from "next/navigation";
import {
  partnerByUsername,
  partnerPortfolio,
} from "@/lib/data/detail-quotes-data";
import { RequestForm } from "@/components/detail/request-form";

/**
 * Apex's public booking link: anyone asks for a quote with photos of their
 * vehicles. ?ref=<code> credits the affiliate who sent them (Settings).
 */
export const dynamic = "force-dynamic";

export default async function DetailBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ partner: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { partner: username } = await params;
  const { ref } = await searchParams;
  const partner = await partnerByUsername(username);
  if (!partner) notFound();
  const code = typeof ref === "string" ? ref.toLowerCase() : "";
  const aff = partner.settings.affiliates.find((a) => a.code === code) ?? null;
  const portfolio = await partnerPortfolio(partner.id, 6);
  return (
    <RequestForm
      mode="book"
      portfolio={portfolio}
      partner={username.toLowerCase()}
      refCode={aff?.code ?? null}
      refName={aff?.name ?? null}
      demo={username.toLowerCase() === "demo"}
    />
  );
}
