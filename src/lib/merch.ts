/**
 * The merch we drop-ship through Printful, and how it is priced.
 *
 * Pure: no network, so the page, the checkout and the tests all read the same
 * catalog. The price is always Printful's own quote for the exact order
 * (items, print, shipping, tax) plus one flat dollar. We never mark it up
 * more than that, and we never trust a price the browser sends back: the
 * checkout asks Printful again.
 */

/** Our flat fee on top of Printful's cost, in cents. */
export const MERCH_FEE_CENTS = 100;

/** Where a file goes on the garment, in Printful's own placement names. */
export interface MerchPrint {
  placement: "front" | "back" | "embroidery_front";
  /** Path under /public. */
  file: string;
  /**
   * Where the file sits inside Printful's print area, in pixels of a 150 DPI
   * canvas the size of that area. Left out, Printful fits the file to the area.
   */
  position?: { area_width: number; area_height: number; width: number; height: number; top: number; left: number };
}

/**
 * An all-over print: every panel Printful sews (front, back, sleeves, hood,
 * pocket) is covered. Front and back carry the composed art; every other
 * panel gets the plain pattern. All three files are 4500 x 5400 (15 x 18 in
 * at 300 DPI) and are scaled to cover each panel, so the safe area for words
 * is the middle two thirds.
 */
export interface AllOverPrint {
  front: string;
  back: string;
  pattern: string;
  width: number;
  height: number;
}

export interface MerchItem {
  id: string;
  name: string;
  /** Printful catalog product, when we know its id. */
  productId?: number;
  /** Otherwise the start of its catalog title, looked up at run time. */
  productSearch?: string;
  productName: string;
  /** Printful's color name for the variant we sell; empty for all-over prints. */
  color: string;
  sizes: string[];
  prints: MerchPrint[];
  allOver?: AllOverPrint;
  /** Our own mockup, shown until Printful's arrives. */
  mockup: string;
  blurb: string;
}

const aop = (design: string): AllOverPrint => ({
  front: `/merch/aop/${design}-front.jpg`,
  back: `/merch/aop/${design}-back.jpg`,
  pattern: `/merch/aop/${design}-pattern-panel.jpg`,
  width: 4500,
  height: 5400,
});

const AOP_SIZES = ["XS", "S", "M", "L", "XL", "2XL"];
const AOP_HOODIE = { productSearch: "All-Over Print Recycled Unisex Hoodie", productName: "All-Over Print Recycled Unisex Hoodie" };
const AOP_TEE = { productSearch: "All-Over Print Men's Crew Neck T-Shirt", productName: "All-Over Print Men's Crew Neck T-Shirt" };

/** What we order from Printful: things we can't make in-house. */
export const MERCH_ITEMS: MerchItem[] = [
  {
    id: "aop-hoodie-topo",
    name: "All-over hoodie: Topo Turf",
    ...AOP_HOODIE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("topo-turf"),
    mockup: "/merch/aop/mockup-topo-turf-hoodie.jpg",
    blurb:
      "Every inch printed: teal topographic map lines with lime logo marks. Chest logo up front; big logo, name, phone and services across the back. Sleeves and hood carry the pattern.",
  },
  {
    id: "aop-tee-topo",
    name: "All-over tee: Topo Turf",
    ...AOP_TEE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("topo-turf"),
    mockup: "/merch/aop/mockup-topo-turf-tee.jpg",
    blurb: "Same Topo Turf design on a tee, printed edge to edge, sleeves included.",
  },
  {
    id: "aop-hoodie-lights",
    name: "All-over hoodie: Holiday Lights",
    ...AOP_HOODIE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("holiday-lights"),
    mockup: "/merch/aop/mockup-holiday-lights-hoodie.jpg",
    blurb:
      "Night-blue hoodie covered in glowing C9 light strings. Gold logo, name and phone on the back with 'Christmas lights installed & removed'.",
  },
  {
    id: "aop-tee-lights",
    name: "All-over tee: Holiday Lights",
    ...AOP_TEE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("holiday-lights"),
    mockup: "/merch/aop/mockup-holiday-lights-tee.jpg",
    blurb: "The Holiday Lights design on a tee, printed edge to edge.",
  },
  {
    id: "aop-tee-leaves",
    name: "All-over tee: Fall Leaf Camo",
    ...AOP_TEE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("fall-leaf-camo"),
    mockup: "/merch/aop/fall-leaf-camo-front.jpg",
    blurb: "Oak and maple leaves in fall colors, printed edge to edge. Chest logo up front; name and phone across the back.",
  },
  {
    id: "aop-hoodie-leaves",
    name: "All-over hoodie: Fall Leaf Camo",
    ...AOP_HOODIE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("fall-leaf-camo"),
    mockup: "/merch/aop/fall-leaf-camo-front.jpg",
    blurb: "The Fall Leaf Camo design on a hoodie, sleeves and hood included.",
  },
  {
    id: "aop-tee-snow",
    name: "All-over tee: Snow & Salt",
    ...AOP_TEE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("snow-salt"),
    mockup: "/merch/aop/snow-salt-front.jpg",
    blurb: "Icy blue snowflakes edge to edge. Chest logo up front; name, phone and snow services across the back.",
  },
  {
    id: "aop-hoodie-snow",
    name: "All-over hoodie: Snow & Salt",
    ...AOP_HOODIE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("snow-salt"),
    mockup: "/merch/aop/snow-salt-front.jpg",
    blurb: "The Snow & Salt design on a hoodie, sleeves and hood included.",
  },
  {
    id: "aop-tee-stripes",
    name: "All-over tee: Mowing Stripes",
    ...AOP_TEE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("mowing-stripes"),
    mockup: "/merch/aop/mowing-stripes-front.jpg",
    blurb: "Fresh-cut lawn stripes edge to edge. Chest logo up front; name and phone across the back.",
  },
  {
    id: "aop-hoodie-stripes",
    name: "All-over hoodie: Mowing Stripes",
    ...AOP_HOODIE,
    color: "",
    sizes: AOP_SIZES,
    prints: [],
    allOver: aop("mowing-stripes"),
    mockup: "/merch/aop/mowing-stripes-front.jpg",
    blurb: "The Mowing Stripes design on a hoodie, sleeves and hood included.",
  },
  {
    id: "hat",
    name: "Crew hat",
    productId: 206,
    productName: "Classic Dad Hat (Yupoong 6245CM)",
    color: "Black",
    sizes: ["One size"],
    prints: [{ placement: "embroidery_front", file: "/merch/03-hat-front-2.25in-lime.png" }],
    mockup: "/merch/hat.jpg",
    blurb: "Black dad hat, lime embroidered logo on the front, no words.",
  },
];

export function merchItem(id: string): MerchItem | null {
  return MERCH_ITEMS.find((m) => m.id === id) ?? null;
}

export interface MerchLine {
  item: string;
  size: string;
  quantity: number;
}

export interface MerchRecipient {
  name: string;
  address1: string;
  address2?: string;
  city: string;
  state_code: string;
  zip: string;
  email: string;
  phone?: string;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

const MAX_PER_LINE = 50;

/** Clean up an order from the browser before it goes anywhere near a price. */
export function checkMerchOrder(input: { lines: unknown; recipient: unknown }): Checked<{
  lines: MerchLine[];
  recipient: MerchRecipient;
}> {
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    return { ok: false, message: "Pick at least one item." };
  }
  if (input.lines.length > 10) return { ok: false, message: "That's too many lines for one order." };

  const lines: MerchLine[] = [];
  for (const raw of input.lines as Array<Record<string, unknown>>) {
    const item = merchItem(String(raw?.item ?? ""));
    if (!item) return { ok: false, message: "One of those items isn't sold here." };
    const size = String(raw?.size ?? "");
    if (!item.sizes.includes(size)) return { ok: false, message: `Pick a size for the ${item.name.toLowerCase()}.` };
    const quantity = Math.floor(Number(raw?.quantity));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_PER_LINE) {
      return { ok: false, message: `Quantity must be between 1 and ${MAX_PER_LINE}.` };
    }
    lines.push({ item: item.id, size, quantity });
  }

  const r = (input.recipient ?? {}) as Record<string, unknown>;
  const text = (k: string, max = 100) => String(r[k] ?? "").trim().slice(0, max);
  const recipient: MerchRecipient = {
    name: text("name"),
    address1: text("address1"),
    address2: text("address2") || undefined,
    city: text("city"),
    state_code: text("state_code", 2).toUpperCase(),
    zip: text("zip", 10),
    email: text("email", 200),
    phone: text("phone", 30) || undefined,
  };
  if (!recipient.name) return { ok: false, message: "Add the name to ship to." };
  if (!recipient.address1 || !recipient.city) return { ok: false, message: "Add the street and city." };
  if (!/^[A-Z]{2}$/.test(recipient.state_code)) return { ok: false, message: "Use the 2-letter state, like MD." };
  if (!/^\d{5}(-\d{4})?$/.test(recipient.zip)) return { ok: false, message: "Add a 5-digit ZIP code." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email)) return { ok: false, message: "Add an email for the receipt." };

  return { ok: true, value: { lines, recipient } };
}

/** Printful's quoted total (a decimal string like "41.27") plus our fee, in cents. */
export function priceWithFee(printfulTotal: string | number): number {
  const cents = Math.round(Number(printfulTotal) * 100);
  if (!Number.isFinite(cents) || cents <= 0) throw new Error(`bad Printful total: ${printfulTotal}`);
  return cents + MERCH_FEE_CENTS;
}

/**
 * The order squeezed into Stripe metadata (values cap at 500 characters), so
 * the webhook can place exactly what was paid for without a table of our own.
 * "hoodie:L:2,hat:One size:1".
 */
export function encodeLines(lines: MerchLine[]): string {
  return lines.map((l) => `${l.item}:${l.size}:${l.quantity}`).join(",");
}

export function decodeLines(encoded: string): MerchLine[] {
  return encoded
    .split(",")
    .filter(Boolean)
    .map((part) => {
      const [item, size, quantity] = part.split(":");
      return { item, size, quantity: Number(quantity) };
    });
}

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * The rest of the merch designs. Staples and 4imprint take no orders from
 * other apps, so these show the design and send you to the vendor's page to
 * upload the print file and pay there.
 */
export interface VendorMerch {
  id: string;
  name: string;
  detail: string;
  vendor: "Staples" | "4imprint";
  url: string;
  mockup: string;
  files: Array<{ label: string; file: string }>;
  starter: string;
}

export const VENDOR_MERCH: VendorMerch[] = [
  {
    id: "ornament",
    name: "Lights ornament",
    detail: "3 in round. Front: 'Lit by JS Landscaping 2026'. Back: QR with 'Scan to book next year' and the phone number.",
    vendor: "Staples",
    url: "https://www.staples.com/Custom-Ornaments/product_305962",
    mockup: "/merch/ornament-tree.jpg",
    files: [
      { label: "Front", file: "/merch/04-ornament-front-3in.png" },
      { label: "Back with QR", file: "/merch/04-ornament-back-3in.png" },
    ],
    starter: "25 for about $449.75",
  },
  {
    id: "sign",
    name: "Job yard sign",
    detail: "24 x 18 in. 'Another yard by JS Landscaping', a 3 in phone number, and an 8 in QR with 'Scan for your price'.",
    vendor: "Staples",
    url: "https://www.staples.com/services/printing/yard-lawn-signs",
    mockup: "/merch/yard-sign-lawn.jpg",
    files: [{ label: "Sign (both sides)", file: "/merch/05-yard-sign-24x18in-150dpi.png" }],
    starter: "10 for about $179.90",
  },
  {
    id: "flag",
    name: "Lights yard sign",
    detail: "12 x 18 in. 'Lights by JS Landscaping', phone number, and a QR with 'Scan to light up yours'.",
    vendor: "Staples",
    url: "https://www.staples.com/services/printing/yard-lawn-signs",
    mockup: "/merch/lights-sign-dusk.jpg",
    files: [{ label: "Lights sign", file: "/merch/08-lights-yard-flag-12x18in-150dpi.png" }],
    starter: "15 for about $225 (estimate)",
  },
  {
    id: "scraper",
    name: "Ice scraper",
    detail: "10 in scraper, one-color imprint: logo, 'JS Landscaping', 'Snow & Salting', phone.",
    vendor: "4imprint",
    url: "https://www.4imprint.com/product/570/Ice-Scraper-10",
    mockup: "/merch/ice-scraper-snow.jpg",
    files: [{ label: "Handle imprint", file: "/merch/06-ice-scraper-imprint-4x1.5in-black.png" }],
    starter: "200 minimum, about $453",
  },
  {
    id: "koozie",
    name: "Koozie",
    detail: "Teal can cooler, white imprint: logo, name, phone.",
    vendor: "4imprint",
    url: "https://4imprint.com/product/160161/Koozie-Slim-Can-Cooler",
    mockup: "/merch/koozie.jpg",
    files: [{ label: "Imprint", file: "/merch/07-koozie-imprint-3.5x3in-white.png" }],
    starter: "200 minimum, about $333",
  },
];

/**
 * Simple one-logo shirts: made in-house with iron-on transfer paper, not
 * ordered. Sheets are US letter at 300 DPI. Plain versions are for
 * dark-fabric paper (opaque, print as is); mirrored versions are for
 * light-fabric paper, which is ironed face down.
 */
export const IRON_ON = {
  mockups: ["/merch/hoodie-back.jpg", "/merch/tee-back.jpg"],
  sheets: [
    { label: "Chest logo, 4 in", file: "/merch/iron-on/chest-logo-4in-letter.png", mirrored: "/merch/iron-on/chest-logo-4in-letter-mirrored.png" },
    { label: "Back print, 10 in", file: "/merch/iron-on/back-print-10in-letter-landscape.png", mirrored: "/merch/iron-on/back-print-10in-letter-landscape-mirrored.png" },
  ],
};
