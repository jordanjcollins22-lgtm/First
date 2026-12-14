/**
 * Apex Shine mobile detailing quotes: a client link to tick add-ons and pay.
 *
 * Written in code rather than in the database on purpose. Detailing is a
 * separate brand from the landscaping company, so these quotes stay out of
 * the landscaping jobs, proposals and revenue. Each quote is one entry here,
 * reached by its unguessable slug at /detail/<slug>.
 *
 * Prices live only here and are read by the server when the card form opens,
 * so a client can never change what they are charged from the page.
 */

export interface DetailAddOn {
  key: string;
  label: string;
  /** Per vehicle. */
  cents: number;
}

export interface DetailVehicle {
  key: string;
  name: string;
  /** Shown above the name, e.g. "Vehicle 1". */
  tag: string;
  photo: string;
}

export interface DetailQuote {
  slug: string;
  serviceTitle: string;
  serviceSubtitle: string;
  serviceBlurb: string;
  vehicles: DetailVehicle[];
  /** The service date, as the client reads it. */
  serviceDate: string;
  location: string;
  baseLabel: string;
  baseCents: number;
  completionTime: string;
  exterior: string[];
  interior: string[];
  addOns: DetailAddOn[];
  notes: string[];
}

/** Every add-on Apex Shine offers, per vehicle. */
export const ADD_ONS: Record<string, DetailAddOn> = {
  "pet-hair": { key: "pet-hair", label: "Pet Hair Removal", cents: 2500 },
  carpet: { key: "carpet", label: "Carpet Extraction / Shampoo", cents: 4000 },
  odor: { key: "odor", label: "Odor Treatment", cents: 4000 },
  headlights: { key: "headlights", label: "Headlight Restoration", cents: 4000 },
  ceramic: { key: "ceramic", label: "Ceramic Spray Topper", cents: 4000 },
  leather: { key: "leather", label: "Leather Conditioning", cents: 2500 },
};

const EXTERIOR = [
  "Hand wash & dry",
  "Wheel & tire cleaning",
  "Bug and road grime removal",
  "Exterior window cleaning",
  "Tire dressing",
  "Spray wax protection",
];

const INTERIOR = [
  "Thorough vacuuming",
  "Seat and carpet cleaning",
  "Floor mat cleaning",
  "Dashboard & console detailing",
  "Door panel cleaning",
  "Interior window cleaning",
  "Final wipe down",
];

export const DETAIL_QUOTES: DetailQuote[] = [
  {
    // 8710 Summit Ave, Parkville. Jordan 2026-12-14: same as the quote
    // picture, without headlight restoration.
    slug: "0c7dffd22cbe",
    serviceTitle: "Complete Detail",
    serviceSubtitle: "Interior & Exterior",
    serviceBlurb: "A deep clean inside and out to restore, refresh, and protect both vehicles.",
    vehicles: [
      { key: "chevy", name: "Chevy Truck", tag: "Vehicle 1", photo: "/detail/chevy-truck.jpg" },
      { key: "durango", name: "Dodge Durango", tag: "Vehicle 2", photo: "/detail/dodge-durango.jpg" },
    ],
    serviceDate: "Saturday, December 19",
    location: "8710 Summit Ave, Baltimore, MD 21234",
    baseLabel: "Complete Detail (2 Vehicles)",
    baseCents: 42500,
    completionTime: "6 – 8 Hours",
    exterior: EXTERIOR,
    interior: INTERIOR,
    addOns: [ADD_ONS["pet-hair"], ADD_ONS.carpet, ADD_ONS.odor, ADD_ONS.ceramic, ADD_ONS.leather],
    notes: [
      "Complete detail for two vehicles: Chevy Truck and Dodge Durango.",
      "Includes full interior and exterior detailing on both vehicles.",
      "Add-on services are optional and can be added to either vehicle.",
    ],
  },
];

export function detailQuoteBySlug(slug: string): DetailQuote | null {
  return DETAIL_QUOTES.find((q) => q.slug === slug) ?? null;
}

/** A pick is "<vehicle key>:<add-on key>". */
export type DetailPick = string;

export interface PricedPick {
  vehicle: DetailVehicle;
  addOn: DetailAddOn;
}

/** Only picks this quote actually offers, each once. Anything else is dropped. */
export function pricePicks(quote: DetailQuote, picks: DetailPick[]): PricedPick[] {
  const seen = new Set<string>();
  const out: PricedPick[] = [];
  for (const pick of picks) {
    if (seen.has(pick)) continue;
    const [vehicleKey, addOnKey] = pick.split(":");
    const vehicle = quote.vehicles.find((v) => v.key === vehicleKey);
    const addOn = quote.addOns.find((a) => a.key === addOnKey);
    if (!vehicle || !addOn) continue;
    seen.add(pick);
    out.push({ vehicle, addOn });
  }
  return out;
}

export function totalCents(quote: DetailQuote, picks: PricedPick[]): number {
  return quote.baseCents + picks.reduce((sum, p) => sum + p.addOn.cents, 0);
}

export function money(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
