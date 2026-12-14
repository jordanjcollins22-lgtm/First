/**
 * Jobs we sub out, each with a public bid page at /bid/<ref>. The sub prices
 * the job, not us (Jordan, Dec 8: "we need to get a price from someone else").
 *
 * The page shows the town and the map only: no client name and no street
 * address. A contractor who wins the bid gets the address from Jace.
 */
export interface SubBidSide {
  letter: string;
  name: string;
  feet: number;
  note: string;
}

export interface SubBidJob {
  ref: string;
  title: string;
  town: string;
  /** Under /public. */
  mapImage: string;
  mapAlt: string;
  summary: string;
  totalFeet: number;
  scope: string[];
  sides: SubBidSide[];
  terrain: string[];
  /** Questions under the price box, so every bid prices the same thing. */
  priceIncludes: string[];
  /** Shown while the job is open; a closed job's page says so. */
  open: boolean;
}

export const SUB_BID_JOBS: Record<string, SubBidJob> = {
  "elkton-pond-fence": {
    ref: "elkton-pond-fence",
    title: "Pond fence: 2-strand high tensile, about 760 ft",
    town: "Elkton, MD (Cecil County)",
    mapImage: "/bids/elkton-pond-fence.jpg",
    mapAlt:
      "Aerial map of a farm pond with the fence line drawn around it in yellow, corners numbered 1 to 4, each side labeled with its length, and the walk gate marked in orange at the south tip",
    summary:
      "A fence around a farm pond, set a few feet back from the water, with one small walk gate. The owner wants it done this winter.",
    totalFeet: 760,
    scope: [
      "About 760 ft of 2-strand 12.5 ga high tensile wire around the pond (the owner said about 750 ft; the aerial measures about 760 ft)",
      "4 main corners (blue 1 to 4 on the map), each needing an H-brace",
      "Small bends along sides A, C and D that may need angle or pull posts",
      "1 small walk gate with its 2 brace/gate posts, at the south tip (orange dot). The owner picks the final spot.",
      "Wood line posts, in-line strainers and tension springs, or what you'd normally use for 2-strand high tensile",
      "Call Miss Utility (811) before setting posts",
    ],
    sides: [
      { letter: "A", name: "North side", feet: 250, note: "Corner 1 to corner 2. Runs along the tree line and brush, with a farm path next to it." },
      { letter: "B", name: "East end", feet: 30, note: "Corner 2 to corner 3. Short side by the trees." },
      { letter: "C", name: "South-east side", feet: 170, note: "Corner 3 to the gate. Open pasture with 2 slight bends." },
      { letter: "D", name: "South-west side", feet: 260, note: "Gate to corner 4. Open pasture with 3 slight bends." },
      { letter: "E", name: "North-west end", feet: 50, note: "Corner 4 to corner 1. Open grass." },
    ],
    terrain: [
      "Open grass pasture on the south, west and east sides, so a tractor or skid steer can reach most of the line",
      "Trees and brush along the north side (side A). Some trimming may be needed to keep the line clear.",
      "The pond edge looks shallow and soft in spots. The line sits a few feet back from the water, but expect wet ground near the edge.",
      "Farm fields and barns nearby. Access is from the farm lane. We'll send the exact address once we pick a contractor.",
      "Slope can't be read from the aerial. The pasture looks gently rolling, with the low point at the pond.",
    ],
    priceIncludes: ["All materials", "Labor and equipment", "Haul-away of any scrap"],
    open: true,
  },
};

export function subBidJob(ref: string): SubBidJob | null {
  return Object.prototype.hasOwnProperty.call(SUB_BID_JOBS, ref) ? SUB_BID_JOBS[ref] : null;
}

/** "$4,450", "$4,450.50" or "4450" to cents; null when it isn't a price. */
export function parsePriceCents(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 ? cents : null;
}
