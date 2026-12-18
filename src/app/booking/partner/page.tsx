import Link from "next/link";
import { redirect } from "next/navigation";

import { PartnerHeader } from "@/components/partner-booking/partner-header";
import { outboundBaseUrl } from "@/lib/base-url";
import { bookingsFor, currentBookingPartner, demoBookings, demoPartner, referralCounts } from "@/lib/data/partner-booking-data";
import { easternToday } from "@/lib/partner-booking";
import { SAMPLE_ROOF_REQUESTS } from "@/lib/data/roof-requests-sample";
import { BookingList, CopyLink, LogoutButton, SettingsForm } from "./partner-ui";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "schedule", label: "Schedule" },
  { key: "links", label: "Links" },
  { key: "found", label: "Found" },
  { key: "hiring", label: "Team" },
  { key: "settings", label: "Settings" },
] as const;
type Tab = (typeof TABS)[number]["key"];

type Props = { searchParams: Promise<{ tab?: string; demo?: string }> };

/** The partner's own page: schedule, booking links, hiring (soon) and settings. */
export default async function SchedulePartnerPage({ searchParams }: Props) {
  const sp = await searchParams;
  // ?demo=1: the made-up company and sample bookings, no login, nothing saved.
  const demo = sp.demo === "1";
  const partner = demo ? demoPartner() : await currentBookingPartner();
  if (!partner) redirect("/booking/login");
  const want = sp.tab;
  // "Found" (requests our system pulled) is on the demo only until Jordan OKs it.
  const tabs = TABS.filter((t) => t.key !== "found" || demo);
  const tab: Tab = tabs.some((t) => t.key === want) ? (want as Tab) : "schedule";
  const color = partner.settings.brandColor;
  const base = ((await outboundBaseUrl()) || "https://app.jslandscapingmd.com").replace(/\/$/, "");
  const bookingLink = `${base}/booking/${partner.slug}`;

  return (
    <div className="min-h-screen w-full">
      <PartnerHeader companyName={partner.companyName} logoUrl={partner.logoUrl} color={color} sub="Your schedule" right={<LogoutButton />} />
      <nav className="sticky top-0 z-10 border-b border-neutral-200 bg-white">
        <div className="mx-auto flex w-full max-w-xl">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={`/booking/partner?tab=${t.key}${demo ? "&demo=1" : ""}`}
              className="flex-1 border-b-2 py-3 text-center text-sm font-semibold"
              style={t.key === tab ? { borderColor: color, color } : { borderColor: "transparent", color: "#525252" }}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </nav>
      <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-4">
        {tab === "schedule" && <BookingList bookings={demo ? demoBookings(easternToday()) : await bookingsFor(partner.id)} today={easternToday()} color={color} />}

        {tab === "links" && (
          <LinksTab
            bookingLink={bookingLink}
            referrers={partner.settings.referrers}
            counts={demo ? { js: 1 } : await referralCounts(partner.id)}
            color={color}
          />
        )}

        {tab === "found" && <FoundTab color={color} />}

        {tab === "hiring" && (
          <div className="space-y-3">
            {[
              {
                title: "Who does what",
                body: "One owner for every job in the company: sales, scheduling, inspections, crews, office. No more two people doing the same thing, or nobody doing it.",
              },
              {
                title: "Sales team",
                body: "Hire sales reps to run your inspections and close, with a simple script, a scoreboard and commission per closed roof.",
              },
              {
                title: "Technicians",
                body: "Your Indeed applicants show up here once your Indeed account is linked: each applicant, where they are in the process, and who to call next.",
              },
            ].map((c) => (
              <section key={c.title} className="rounded-2xl bg-white p-5 shadow-sm">
                <h2 className="text-lg font-bold text-neutral-900">{c.title}</h2>
                <p className="mt-2 text-neutral-700">{c.body}</p>
                <p className="mt-3 rounded-xl bg-neutral-100 p-3 text-sm text-neutral-600">Coming soon</p>
              </section>
            ))}
          </div>
        )}

        {tab === "settings" && (
          <SettingsForm companyName={partner.companyName} logoUrl={partner.logoUrl} settings={partner.settings} />
        )}
      </main>
    </div>
  );
}

function LinksTab({
  bookingLink,
  referrers,
  counts,
  color,
}: {
  bookingLink: string;
  referrers: { code: string; name: string }[];
  counts: Record<string, number>;
  color: string;
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-neutral-900">Your booking link</h2>
        <p className="mt-1 text-sm text-neutral-600">Send this to clients, put it on your website, Google profile and texts. They can only pick open times, so nobody gets double-booked.</p>
        <CopyLink url={bookingLink} color={color} />
      </section>
      {referrers.map((r) => (
        <section key={r.code} className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-neutral-900">{r.name}&apos;s referral link</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Same page, but every booking through it is marked &quot;Sent by {r.name}&quot; on your schedule.
          </p>
          <CopyLink url={`${bookingLink}?ref=${r.code}`} color={color} />
          <p className="mt-3 text-sm font-semibold text-neutral-800">
            {counts[r.code] ?? 0} booking{(counts[r.code] ?? 0) === 1 ? "" : "s"} so far
          </p>
        </section>
      ))}
    </div>
  );
}

function FoundTab({ color }: { color: string }) {
  const byTown = new Map<string, string[]>();
  for (const r of SAMPLE_ROOF_REQUESTS) byTown.set(r.town, [...(byTown.get(r.town) ?? []), r.need]);
  const towns = [...byTown.entries()].sort((a, b) => b[1].length - a[1].length);
  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <div className="text-4xl font-black" style={{ color }}>{SAMPLE_ROOF_REQUESTS.length}</div>
        <h2 className="mt-1 text-lg font-bold text-neutral-900">Roofing requests our system found</h2>
        <p className="mt-2 text-sm text-neutral-600">
          Pulled from local Facebook groups across Harford County in one sweep. Many are older posts and most were
          already handled by someone, so this shows the kind of demand out there, not open leads. Names and contact info are left out.
        </p>
      </section>
      {towns.map(([town, needs]) => (
        <section key={town} className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-baseline justify-between">
            <h3 className="font-bold text-neutral-900">{town}</h3>
            <span className="text-sm font-semibold" style={{ color }}>{needs.length}</span>
          </div>
          <ul className="mt-2 space-y-1 text-sm text-neutral-700">
            {needs.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
