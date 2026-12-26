import { redirect } from "next/navigation";

import { FlipGame } from "@/components/flip/flip-game";
import { loadFlip } from "@/lib/data/flip-data";
import { getRealProfile } from "@/lib/data/team";
import { dateKeyIn } from "@/lib/time-zone";

export const dynamic = "force-dynamic";

export const metadata = { title: "JS Flip" };

/**
 * JS Flip (Jordan, Dec 26 2026): the company's buy-and-resell app, for
 * anyone with a company login. Shaped like a flipping game's phone, but
 * every item, offer, dollar and job in it is real.
 */
export default async function FlipPage() {
  const profile = await getRealProfile();
  if (!profile) redirect("/login?next=/flip");
  const { items, jobs, rigs, ready } = await loadFlip(profile.organization_id);
  return <FlipGame profileId={profile.id} name={profile.full_name || profile.email} ready={ready} items={items} jobs={jobs} rigs={rigs} today={dateKeyIn(new Date())} />;
}
