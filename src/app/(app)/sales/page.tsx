import Link from "next/link";
import { redirect } from "next/navigation";

import { OnlyApp } from "@/components/phone/only-app";
import { LeadsList } from "@/components/phone/leads-list";
import { Card, Screen, Sm } from "@/components/phone/parts";
import { AccountManagerPhone } from "@/components/phone/screens/account-manager";
import { loadAllLeads } from "@/lib/data/all-leads";
import { getCurrentProfile } from "@/lib/data/team";
import { dateKeyIn } from "@/lib/time-zone";
import { meScreenFor } from "@/lib/me-screen";

export const dynamic = "force-dynamic";

// Three tabs (Jordan, Dec 1): Leads, Evaluations, Proposals. Closed projects
// need no action, so they sit at the bottom of Proposals.
const TABS = [
  { key: "leads", label: "Leads", cards: ["s-every-lead"] },
  { key: "evaluations", label: "Evaluations", cards: ["s-evaluations"] },
  { key: "proposals", label: "Proposals", cards: ["s-proposals", "s-closed-projects"] },
] as const;

/**
 * The Sales app (Jordan, Nov 28): Leads (every lead from every place, and
 * whether each is on the calendar; Jordan, Dec 1), Evaluations (book, go, price on the map),
 * Proposals (approve and send, then the ones waiting on an answer) and Closed
 * projects. Each tab is the account manager's own card, so every button works
 * exactly as it does there.
 */
export default async function SalesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?next=/sales");
  const { tab: asked } = await searchParams;
  const tab = TABS.find((t) => t.key === (asked === "closed" ? "proposals" : asked)) ?? TABS[0];
  const screen = meScreenFor(profile, "account-manager");
  if (screen !== "account-manager") {
    return (
      <Screen hello="Sales" role="">
        <div className="vx-card">
          <div className="vx-sm">Sales is for the account manager and the owner.</div>
        </div>
      </Screen>
    );
  }

  return (
    <div className="vx-only vx-with-tabs">
      <style>{`.vx-only .vx-screen > :not(${tab.cards.map((c) => `#${c}`).join(", ")}) { display: none; }`}</style>
      <OnlyApp id={tab.cards[0]} home="/me" />
      {tab.key === "leads" ? <EveryLead organizationId={profile.organization_id} /> : <AccountManagerPhone profile={profile} />}
      <div className="vx-app vx-tabs-wrap">
        <nav className="vx-tabs is-fixed" aria-label="Sales">
          {TABS.map((t) => (
            <Link key={t.key} href={`/sales?tab=${t.key}`} className={t.key === tab.key ? "on" : ""} aria-current={t.key === tab.key ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** Every lead: the app, Facebook ads, texted-in leads and HighLevel, one row a person. */
async function EveryLead({ organizationId }: { organizationId: string }) {
  const now = new Date();
  const { leads, missing, ghlLocationId } = await loadAllLeads(organizationId, now);
  return (
    <Screen hello="Sales" role="Leads">
      <Card title="Every lead" right={`${leads.length}`}>
        <Sm>
          From the app (booked online, by phone, added by hand), Facebook ad forms, leads that texted in, and HighLevel&apos;s open opportunities. One row
          a person. The ones that need action soonest are at the top; no action at the bottom.
        </Sm>
        {missing.length > 0 && <Sm>Couldn&apos;t read just now: {missing.join(", ")}.</Sm>}
        <LeadsList leads={leads} ghlLocationId={ghlLocationId} today={dateKeyIn(now)} />
      </Card>
    </Screen>
  );
}
