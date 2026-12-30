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
  /** Heading over the picture; defaults to none (an aerial map). */
  imageTitle?: string;
  /** An optional site photo under the map, under /public. */
  photo?: { src: string; alt: string; caption: string };
  summary: string;
  /** Fence-style jobs: footage per side. Other jobs leave these out. */
  totalFeet?: number;
  sides?: SubBidSide[];
  /** Plain sizes, for jobs that aren't measured in sides (a ramp, a deck). */
  measurements?: { label: string; value: string }[];
  scope: string[];
  terrain: string[];
  /** Heading over the terrain list. */
  terrainTitle?: string;
  /** Which subs this job was sent to: their list page is /bid/for/<slug>. */
  forSubs?: string[];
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
  "jarrettsville-shed-ramp": {
    ref: "jarrettsville-shed-ramp",
    title: "Shed ramp: pressure treated, 50 in wide x 55 in long, 13 in high",
    town: "Jarrettsville, MD (Harford County)",
    mapImage: "/bids/jarrettsville-shed-ramp.svg",
    mapAlt:
      "Drawing of the shed ramp from the side and from above: 13 inches high at the shed door, sloping down to the ground over 55 inches, and 50 inches wide",
    imageTitle: "Ramp sizes (from the homeowner)",
    summary:
      "A small wooden ramp up to the door of a backyard shed. The homeowner gave the sizes: 13 in high at the door, 50 in wide and 55 in long, all pressure treated.",
    measurements: [
      { label: "Height at the shed door", value: "13 in" },
      { label: "Width", value: "50 in" },
      { label: "Length (door to ground)", value: "55 in" },
      { label: "Material", value: "Pressure treated lumber" },
    ],
    scope: [
      "Build one ramp to the shed door, 50 in wide x 55 in long, rising 13 in at the door",
      "Framed base (stringers or sleepers) with pressure treated deck boards across the width",
      "Top edge flush with the shed door threshold, bottom edge meeting the ground",
      "Ground-contact rated lumber for anything touching the ground",
      "Fasten it to the shed or leave it free-standing, whatever you'd normally do (say which in the notes)",
    ],
    terrainTitle: "Site",
    terrain: [
      "Residential backyard shed in Jarrettsville",
      "We'll send the exact address as soon as you need it (just ask), or once the job is yours",
    ],
    priceIncludes: ["All materials", "Labor", "Haul-away of any scrap"],
    forSubs: ["jared"],
    open: true,
  },
  "bel-air-asphalt-raise": {
    ref: "bel-air-asphalt-raise",
    title: "Raise one sunk asphalt driveway section, about 16 x 18 ft",
    town: "Bel Air, MD (Harford County)",
    mapImage: "/bids/bel-air-asphalt-raise.jpg",
    mapAlt:
      "Aerial of a driveway with one section outlined in red, about 16 by 18 feet, and an orange arrow showing the finished surface should shed water to the east edge",
    imageTitle: "Where it is (2025 county aerial)",
    photo: {
      src: "/bids/bel-air-asphalt-raise-photo.jpg",
      alt: "Asphalt driveway with a wide puddle standing across it in front of a garage",
      caption: "The low spot today, looking toward the garage. The water stands on the section to be raised.",
    },
    summary:
      "Add a layer of asphalt over one sunk section of a residential driveway so it sits higher and water runs off its east edge instead of standing on it.",
    measurements: [
      { label: "Section size", value: "About 16 x 18 ft (about 280 sq ft)" },
      { label: "Width", value: "The full width of the driveway at the low spot" },
      { label: "Standing water today", value: "1 to 2 in deep after rain" },
      { label: "Finished grade", value: "Sheds water to the east edge, toward the woods" },
    ],
    scope: [
      "Clean and prep the sunk section",
      "Add asphalt over it to raise it level with the driveway on each side, pitched to the east edge",
      "Tie the edges into the existing driveway with no bump and no seam that lets water under",
      "Compact, finish and clean up. All materials and equipment included.",
      "In the notes, please say how thick you'd make the new layer, how you'd tie the edges in, and any recommendation you have for this spot",
    ],
    terrainTitle: "Site",
    terrain: [
      "Paved asphalt driveway, recently redone. This one section has sunk.",
      "Sizes are measured from the county aerial, not field-checked. Please confirm on site.",
      "We'll send the exact address as soon as you need it (just ask), or once the job is yours",
    ],
    priceIncludes: ["All materials", "Labor and equipment", "Clean-up"],
    open: true,
  },
};

/** The people we send bids to, by the slug in /bid/for/<slug>. */
export const BID_SUBS: Record<string, { name: string; company: string }> = {
  jared: { name: "Jared", company: "Signature Restoration" },
};

export function subBidSub(slug: string) {
  return Object.prototype.hasOwnProperty.call(BID_SUBS, slug) ? BID_SUBS[slug] : null;
}

/** Every open job sent to one sub, for their list page. */
export function subBidJobsFor(slug: string): SubBidJob[] {
  return Object.values(SUB_BID_JOBS).filter((job) => job.open && job.forSubs?.includes(slug));
}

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
