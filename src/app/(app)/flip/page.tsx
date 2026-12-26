import { redirect } from "next/navigation";

import { FlipGame } from "@/components/flip/flip-game";
import { loadFlip } from "@/lib/data/flip-data";
import { getRealProfile } from "@/lib/data/team";
import { isOwnerLevel } from "@/lib/roles";

export const dynamic = "force-dynamic";

export const metadata = { title: "JS Flip" };

/**
 * JS Flip (Jordan, Dec 26 2026): the flipping game, for anyone with a
 * company login. The Market holds real items the owner adds; it starts
 * empty. Each player's game (cash, deals, garage, sales) is their own.
 */
export default async function FlipPage() {
  const profile = await getRealProfile();
  if (!profile) redirect("/login?next=/flip");
  const { items, state, ready } = await loadFlip(profile.organization_id, profile.id);
  return <FlipGame profileId={profile.id} name={profile.full_name || profile.email} isOwner={isOwnerLevel(profile.roles)} ready={ready} items={items} state={state} />;
}
