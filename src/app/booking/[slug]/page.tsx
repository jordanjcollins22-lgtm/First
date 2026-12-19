import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { partnerBySlug, takenSlots } from "@/lib/data/partner-booking-data";
import { openPartnerDays } from "@/lib/partner-booking";
import { BookingForm } from "./booking-form";

// Open times change every time someone books.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const partner = await partnerBySlug((await params).slug);
  return partner
    ? { title: `Book with ${partner.companyName}`, description: `Book a ${partner.settings.appointmentName.toLowerCase()} with ${partner.companyName}.` }
    : { title: "Book a time" };
}

/** /booking/<slug>: pick an open time, send your details and photos. ?ref=<code> credits a referrer. */
export default async function PartnerBookingPage({ params }: Props) {
  const partner = await partnerBySlug((await params).slug);
  if (!partner) notFound();
  const days = openPartnerDays(partner.settings, await takenSlots(partner.id));
  return (
    <Suspense fallback={null}>
      <BookingForm
        slug={partner.slug}
        companyName={partner.companyName}
        logoUrl={partner.logoUrl}
        color={partner.settings.brandColor}
        appointmentName={partner.settings.appointmentName}
        minutes={partner.settings.minutes}
        phone={partner.settings.phone}
        website={partner.settings.website}
        days={days}
      />
    </Suspense>
  );
}
