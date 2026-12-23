import { Suspense } from "react";

import { overnightNights } from "@/lib/actions/overnight-tree-actions";
import { TREE_OPTIONS, dollars } from "@/lib/overnight-tree";
import { TreeForm } from "./tree-form";

/**
 * The overnight Christmas tree booking (Jordan, Dec 6 2026). One screen:
 * pick the tree and the swap night, pay, done. Spots left per night are read
 * fresh on every visit, since Jordan does about 3 swaps a night.
 * ?test=1 saves a test booking without taking a card or texting anyone.
 */
export const dynamic = "force-dynamic";

export default async function OvernightTreePage() {
  const nights = await overnightNights();
  const trees = TREE_OPTIONS.map((t) => ({ id: t.id, label: `${t.label}: ${dollars(t.cents)}` }));
  return (
    <Suspense fallback={null}>
      <TreeForm nights={nights} trees={trees} />
    </Suspense>
  );
}
