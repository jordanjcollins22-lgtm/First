import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { partnerFor } from "@/lib/partner-preview-image";

import { currentBookingPartner } from "@/lib/data/partner-booking-data";
import { ScheduleLogin } from "./schedule-login";

export async function generateMetadata(): Promise<Metadata> {
  const partner = await partnerFor(undefined);
  return { title: `${partner.companyName} · Log in`, description: `${partner.companyName}: bookings, team and storm map.` };
}

export const dynamic = "force-dynamic";

/** The partner's sign-in. Already signed in goes straight to their schedule. */
export default async function ScheduleLoginPage() {
  if (await currentBookingPartner()) redirect("/booking/partner");
  return <ScheduleLogin />;
}
