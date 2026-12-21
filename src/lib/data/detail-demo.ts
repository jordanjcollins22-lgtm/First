import { randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import {
  DEFAULT_ADD_ONS,
  DEFAULT_EXTERIOR,
  DEFAULT_INTERIOR,
  DEFAULT_SETTINGS,
  mergeSettings,
  monthlyOffer,
  type DetailQuote,
  type DetailSettings,
} from "@/lib/detail-quotes";

/**
 * A demo of Apex's quote builder at /detail/partner/demo, for clicking through
 * before anything is set up. Nothing touches the database or Stripe: the demo
 * quotes live in a cookie in the visitor's own browser, so each person sees
 * only their own demo, and it resets if the cookie is cleared.
 */

export const DEMO_KEY = "demo";
export const DEMO_PARTNER_ID = "demo";
const DEMO_FEE_BPS = 500;
const COOKIE = "apex_demo_v3";
const SETTINGS_COOKIE = "apex_demo_settings_v1";

const cookieOpts = {
  path: "/detail",
  httpOnly: true,
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 7,
};

export async function demoSettings(): Promise<DetailSettings> {
  const raw = (await cookies()).get(SETTINGS_COOKIE)?.value;
  if (!raw) return DEFAULT_SETTINGS;
  try {
    return mergeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function demoSaveSettings(s: DetailSettings): Promise<void> {
  (await cookies()).set(SETTINGS_COOKIE, JSON.stringify(s), cookieOpts);
}

export async function demoPartner() {
  return {
    id: DEMO_PARTNER_ID,
    key: DEMO_KEY,
    name: "Demo · nothing saved",
    username: "demo",
    feeBps: DEMO_FEE_BPS,
    settings: await demoSettings(),
  };
}
const MAX = 4;

/** Demo client links start with this, so they can never collide with real ones. */
export function isDemoSlug(slug: string): boolean {
  return slug.startsWith("dddd");
}

export function newDemoSlug(): string {
  return `dddd${randomBytes(4).toString("hex")}`;
}

type Computed =
  | "exterior"
  | "interior"
  | "feeBps"
  | "cancellation"
  | "booking"
  | "picks"
  | "bookedFor"
  | "kind"
  | "doneAt"
  | "plan"
  | "monthlyOffer"
  | "referral"
  | "referredByName"
  | "referralRewardGivenAt"
  | "clientPhone"
  | "photos"
  | "affiliateName"
  | "source"
  | "jobPhotos";

type Stored = Omit<DetailQuote, Computed> &
  Partial<Pick<DetailQuote, Computed>>;

function seed(): Stored[] {
  return [
    {
      id: "00000000-0000-4000-8000-00000000d3e0",
      slug: "dddd0000aa",
      status: "draft",
      clientName: "Sample Customer",
      address: "123 Example Lane, Bel Air, MD 21014",
      serviceDate: "",
      vehicles: [
        {
          key: "truck",
          name: "Pickup Truck",
          type: "Truck",
        },
        {
          key: "suv",
          name: "SUV",
          type: "SUV",
        },
      ],
      request: "Complete detail, interior and exterior, on both vehicles.",
      serviceTitle: "Complete Detail",
      serviceSubtitle: "Interior & Exterior",
      serviceBlurb:
        "A deep clean inside and out to restore, refresh, and protect both vehicles.",
      baseCents: 42500,
      discount: null,
      completionTime: "6 – 8 Hours",
      addOns: DEFAULT_ADD_ONS.filter((a) => a.key !== "headlights"),
      expenses: [
        { label: "Technician pay (6 hrs × $20/hr)", cents: 12000, auto: true },
        { label: "Supplies (2 × $20)", cents: 4000, auto: true },
        { label: "Gas / travel", cents: 1500, auto: true },
      ],
      notes: [
        "Sample quote with made-up details, for practice only.",
        "Includes full interior and exterior detailing on both vehicles.",
        "Add-on services are optional and can be added to either vehicle.",
      ],
      amountPaidCents: null,
      paidAt: null,
      createdAt: "2026-12-14T15:00:00.000Z",
    },
  ];
}

async function read(): Promise<Stored[]> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return seed();
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as Stored[]) : seed();
  } catch {
    return seed();
  }
}

/** Only from a server action: cookies can't be set while rendering a page. */
async function write(list: Stored[]): Promise<void> {
  (await cookies()).set(COOKIE, JSON.stringify(list.slice(0, MAX)), cookieOpts);
}

function full(s: Stored, settings: DetailSettings): DetailQuote {
  return {
    ...s,
    discount: s.discount ?? null,
    exterior: DEFAULT_EXTERIOR,
    interior: DEFAULT_INTERIOR,
    feeBps: DEMO_FEE_BPS,
    cancellation: settings.cancellation,
    booking: settings.booking,
    picks: s.picks ?? [],
    bookedFor: s.bookedFor ?? null,
    kind: s.kind ?? "quote",
    doneAt: s.doneAt ?? null,
    plan: s.plan ?? null,
    monthlyOffer: monthlyOffer(settings, s.vehicles, DEMO_FEE_BPS),
    referral: settings.referral,
    referredByName: s.referredByName ?? null,
    referralRewardGivenAt: s.referralRewardGivenAt ?? null,
    clientPhone: s.clientPhone ?? "",
    photos: s.photos ?? [],
    affiliateName: s.affiliateName ?? null,
    source: s.source ?? null,
    jobPhotos: s.jobPhotos ?? [],
  };
}

export async function demoQuotes(): Promise<DetailQuote[]> {
  const settings = await demoSettings();
  return (await read()).map((q) => full(q, settings));
}

export async function demoCreate(): Promise<string> {
  const list = await read();
  const id = randomUUID();
  const fresh: Stored = {
    id,
    slug: newDemoSlug(),
    status: "draft",
    clientName: "",
    address: "",
    serviceDate: "",
    vehicles: [],
    request: "",
    serviceTitle: "Complete Detail",
    serviceSubtitle: "Interior & Exterior",
    serviceBlurb:
      "A deep clean inside and out to restore, refresh, and protect your vehicle.",
    baseCents: 0,
    discount: null,
    completionTime: "3 – 4 Hours",
    addOns: DEFAULT_ADD_ONS,
    expenses: [],
    notes: [],
    amountPaidCents: null,
    paidAt: null,
    createdAt: new Date().toISOString(),
  };
  // Newest first; the oldest drops off past the cap, so the cookie stays small.
  await write([fresh, ...list]);
  return id;
}

export async function demoUpdate(
  id: string,
  patch: Partial<Stored>,
): Promise<void> {
  const list = await read();
  await write(list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
}

export async function demoDelete(id: string): Promise<void> {
  const list = await read();
  await write(list.filter((q) => q.id !== id));
}
