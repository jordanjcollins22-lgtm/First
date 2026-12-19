import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { partnerFor } from "@/lib/partner-preview-image";
import { ArrowLeft, Settings } from "lucide-react";

import { PartnerHeader } from "@/components/partner-booking/partner-header";
import { outboundBaseUrl } from "@/lib/base-url";
import {
  bookingsFor,
  currentBookingPartner,
  demoBookings,
  demoPartner,
  referralCounts,
} from "@/lib/data/partner-booking-data";
import { HAIL, WIND } from "@/lib/data/storm-map-data";
import { easternToday } from "@/lib/partner-booking";
import { CopyLink, LogoutButton, ScheduleView, SettingsForm } from "./partner-ui";
import { StormMapLoader } from "./storm-map-loader";
import { TeamEditor } from "./team-ui";

export async function generateMetadata(): Promise<Metadata> {
  const partner = await partnerFor(undefined);
  return { title: `${partner.companyName} · Your schedule`, description: `${partner.companyName}: bookings, team and storm map.` };
}

export const dynamic = "force-dynamic";

const TABS = [
  { key: "schedule", label: "Schedule" },
  { key: "map", label: "Storm map" },
  { key: "team", label: "Team" },
] as const;
type Tab = (typeof TABS)[number]["key"] | "settings";

type Props = { searchParams: Promise<{ tab?: string; demo?: string }> };

/** The partner's own page: schedule (list or calendar) and team; settings behind the gear. */
export default async function SchedulePartnerPage({ searchParams }: Props) {
  const sp = await searchParams;
  // ?demo=1: the made-up company and sample bookings, no login, nothing saved.
  const demo = sp.demo === "1";
  const partner = demo ? demoPartner() : await currentBookingPartner();
  if (!partner) redirect("/booking/login");
  const tab: Tab = sp.tab === "team" || sp.tab === "map" || sp.tab === "settings" ? sp.tab : "schedule";
  const q = (t: string) => `/booking/partner?tab=${t}${demo ? "&demo=1" : ""}`;
  const color = partner.settings.brandColor;
  const base = ((await outboundBaseUrl()) || "https://app.jslandscapingmd.com").replace(/\/$/, "");
  const bookingLink = `${base}/booking/${partner.slug}`;
  const today = easternToday();
  const bookings = demo ? demoBookings(today) : await bookingsFor(partner.id);
  const refCounts = demo ? { js: 1 } : tab === "schedule" ? await referralCounts(partner.id) : {};

  return (
    <div className="min-h-screen w-full">
      <PartnerHeader
        companyName={partner.companyName}
        logoUrl={partner.logoUrl}
        color={color}
        sub={tab === "settings" ? "Settings" : "Your schedule"}
        right={
          <div className="flex items-center">
            <Link href={q(tab === "settings" ? "schedule" : "settings")} aria-label={tab === "settings" ? "Back" : "Settings"} className="rounded-lg p-2 text-white/90 hover:bg-white/10">
              {tab === "settings" ? <ArrowLeft className="h-5 w-5" /> : <Settings className="h-5 w-5" />}
            </Link>
            <LogoutButton />
          </div>
        }
      />
      {tab !== "settings" && (
        <nav className="sticky top-0 z-10 border-b border-neutral-200 bg-white">
          <div className="mx-auto flex w-full max-w-xl">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={q(t.key)}
                className="flex-1 border-b-2 py-3 text-center text-sm font-semibold"
                style={t.key === tab ? { borderColor: color, color } : { borderColor: "transparent", color: "#525252" }}
              >
                {t.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
      <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-4">
        {demo && (
          <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Preview with sample bookings and people. Nothing here is saved.</p>
        )}

        {tab === "schedule" && (
          <div className="space-y-4">
            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <h2 className="font-bold text-neutral-900">Your booking link</h2>
              <p className="mt-1 text-sm text-neutral-600">Send it to clients and put it on your website. They only see open times, so nobody gets double-booked.</p>
              <CopyLink url={bookingLink} color={color} />
              {partner.settings.referrers.map((r) => (
                <details key={r.code} className="mt-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-neutral-700">
                    {r.name} referral link · {(refCounts as Record<string, number>)[r.code] ?? 0} booked
                  </summary>
                  <p className="mt-1 text-neutral-600">Same page; bookings through it say &quot;Sent by {r.name}&quot;.</p>
                  <CopyLink url={`${bookingLink}?ref=${r.code}`} color={color} />
                </details>
              ))}
            </section>
            <ScheduleView bookings={bookings} reps={partner.team.reps} today={today} color={color} />
          </div>
        )}

        {tab === "map" && <StormMapLoader data={HAIL} wind={WIND} demo={demo} />}
        {tab === "team" && <TeamEditor team={partner.team} bookings={bookings} today={today} color={color} demo={demo} />}

        {tab === "settings" && <SettingsForm companyName={partner.companyName} logoUrl={partner.logoUrl} settings={partner.settings} />}
      </main>
    </div>
  );
}
