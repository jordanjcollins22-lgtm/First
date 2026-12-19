import { redirect } from "next/navigation";

import { currentBookingPartner } from "@/lib/data/partner-booking-data";
import { ScheduleLogin } from "./schedule-login";

export const dynamic = "force-dynamic";

/** The partner's sign-in. Already signed in goes straight to their schedule. */
export default async function ScheduleLoginPage() {
  if (await currentBookingPartner()) redirect("/booking/partner");
  return <ScheduleLogin />;
}
