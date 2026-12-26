import { randomBytes, randomInt, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";

import { env, isAnthropicConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { askGeminiJson, isGeminiConfigured } from "@/lib/gemini-text";
import { normalizeBaseUrl } from "@/lib/app-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupAddress } from "@/lib/mapbox-geocoding";
import { insideHarford } from "@/lib/harford-shape";
import {
  milesFromBelAir,
  serviceZone,
  SERVICE_RADIUS_MILES,
} from "@/lib/service-area";
import { fetchLotFromCounty, LOT_VERSION } from "@/lib/data/lot-map";
import { layoutLot, type LotData } from "@/lib/lot-map";
import { drawStaticPicture } from "@/lib/data/imagery";
import { last10Digits } from "@/lib/sms";
import { isNegativeReply } from "@/lib/lead-quote";
import { handleNegativeReply } from "@/lib/data/lead-quote";
import {
  contactIdByPhone,
  conversationIdForContact,
  getContactRaw,
  getConversationMessages,
  sendEmailMessage,
  sendSmsMessage,
  upsertLeadContact,
} from "@/lib/ghl/client";
import { getLead, listFormLeads, listLeadForms } from "@/lib/meta/graph";
import { leadPages } from "@/lib/data/meta";
import {
  downloadPhoto,
  geminiKey,
  litUpPicture,
  putPictureOnProposal,
  yardDesignPicture,
  streetViewKey,
  streetViewPhoto,
} from "@/lib/data/house-picture";
import { houseCenter, photoUrls } from "@/lib/house-picture";
import {
  askAddressMessage,
  askPhotoMessage,
  askYardPhotoMessage,
  yardDesignMessage,
  yardPhotosThanksMessage,
  currentDeal,
  dotPoints,
  fallbackReply,
  holdingMessage,
  houseSizeFromLot,
  leadFromMeta,
  litUpMessage,
  priceLead,
  proposalMessage,
  readReply,
  readWants,
  replyBrief,
  replySystemPrompt,
  streetOfAddress,
  townOf,
  workAnswers,
  LIGHT_AREAS,
  type AdLeadInput,
  type DraftedReply,
  type LightArea,
  type ProposalChange,
  type Deal,
  type LeadPrice,
  type Outgoing,
  type Wants,
} from "@/lib/ad-leads";

/**
 * Facebook / Instagram lead forms, closed on autopilot (Jordan, Nov 30).
 *
 * A lead in (Meta's webhook, the every-minute Meta check, HighLevel, or a
 * test) -> Harford check -> measured from the county map -> proposal built
 * and opened with a satellite map and Zone dots -> text + email with the
 * link -> Jordan and Jace told. Their replies are drafted from the saved
 * answers and wait for a YES (lead_quotes). Acceptance and payment are
 * announced once each by the sweep.
 *
 * Jordan chose (Nov 30): the first proposal goes out on its own; replies
 * wait for a YES.
 */

type Db = SupabaseClient;

export const JS_ORG_ID = "00000000-0000-0000-0000-000000000001";

/** Jace Burgess and Jordan Collins, texted from the business line. AD_LEAD_ALERT_GHL_CONTACT_IDS overrides. */
const DEFAULT_ALERT_CONTACTS = ["Wfx8jJRDyF1WNk0DKtZa", "Pjtkpdry05FTM7EUr2Qb"];
/** Jace, the account manager the leads are his. */
const ACCOUNT_MANAGER_ID = "a58c4284-2f44-499f-90a7-2638ccdf1e46";
/** The same person again within this long is the same lead. */
const SAME_LEAD_DAYS = 3;

function alertContacts(): string[] {
  const set = (process.env.AD_LEAD_ALERT_GHL_CONTACT_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return set.length ? set : DEFAULT_ALERT_CONTACTS;
}

export function appBase(): string {
  return normalizeBaseUrl(env.appUrl) || "https://app.jslandscapingmd.com";
}

function deal(now = new Date()): Deal {
  return currentDeal(now, {
    name: process.env.AD_LEAD_DEAL_NAME ?? null,
    endsAt: process.env.AD_LEAD_DEAL_ENDS ?? null,
  });
}

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Jordan only (Dec 21: the capture alarm and missed-lead list don't go to Jace). */
const OWNER_GHL_CONTACT = "Pjtkpdry05FTM7EUr2Qb";

async function alertOwner(body: string): Promise<void> {
  await sendSmsMessage(
    process.env.OWNER_ALERT_GHL_CONTACT_ID || OWNER_GHL_CONTACT,
    body,
  ).catch((error) =>
    log.warn("ad-lead.owner-alert-failed", {
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}

/** Text Jordan and Jace. Never throws. */
export async function alertTeam(body: string): Promise<number> {
  let sent = 0;
  for (const id of alertContacts()) {
    try {
      await sendSmsMessage(id, body);
      sent += 1;
    } catch (error) {
      log.warn("ad-lead.alert-failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return sent;
}

export async function note(
  db: Db,
  id: string,
  patch: Record<string, unknown>,
  line?: string,
): Promise<void> {
  const update: Record<string, unknown> = {
    ...patch,
    updated_at: new Date().toISOString(),
  };
  if (line) {
    const { data } = await db
      .from("ad_leads")
      .select("log")
      .eq("id", id)
      .maybeSingle();
    const was = (data as { log?: unknown[] } | null)?.log ?? [];
    update.log = [...was, { at: new Date().toISOString(), what: line }].slice(
      -50,
    );
  }
  await db.from("ad_leads").update(update).eq("id", id);
}

/* ------------------------------------------------------------ sending */

export interface SendResult {
  sms: boolean;
  email: boolean;
  smsError: string | null;
  /** Held for a YES instead of sent: the code to answer with. */
  held?: string;
  /** Its /lead page, to read and send from the phone. */
  heldToken?: string;
}

/** Where a lead came from, in words for HighLevel, the client card and the job. */
function doorOf(lead: AdLeadInput): string {
  return lead.source === "partner"
    ? (lead.formName ?? "Partner lights link")
    : "Facebook lead form";
}

/**
 * The first message saved as a draft for a YES instead of sent (partner
 * links, Jordan Dec 5: their customers' proposals are built on their own,
 * and go out once Jordan or Jace says YES). Same lead_quotes row and
 * YES/NO code as an ad lead's reply.
 */
async function holdForYes(
  db: Db,
  lead: AdLeadInput,
  contactId: string,
  msg: Pick<Outgoing, "text">,
  what: string,
  priceCents: number | null,
): Promise<SendResult> {
  const code = String(randomInt(1000, 10000));
  const token = randomBytes(18).toString("base64url");
  const now = new Date().toISOString();
  const { error } = await db.from("lead_quotes").insert({
    organization_id: JS_ORG_ID,
    ghl_contact_id: contactId,
    token,
    code,
    contact_name: lead.name,
    phone: lead.phone,
    address: lead.address,
    source: lead.source === "partner" ? "partner lead" : "ad lead",
    lead_message: `Signed up: ${doorOf(lead)}`,
    work_summary: what,
    price_cents: priceCents,
    draft: msg.text,
    approver_texted_at: now,
    updated_at: now,
  });
  if (error) throw new Error(`Draft not saved: ${error.message}`);
  return {
    sms: false,
    email: false,
    smsError: null,
    held: code,
    heldToken: token,
  };
}

/** The YES / NO lines added to the team's text when the message was held. */
function heldLines(sent: SendResult, msg: Pick<Outgoing, "text">): string[] {
  if (!sent.held) return [];
  return [
    `Draft text to them:\n${msg.text}`,
    `Reply YES ${sent.held} to send it, or NO ${sent.held} to skip. Or open ${appBase()}/lead/${sent.heldToken}`,
  ];
}

/**
 * The message by text and by email, both from HighLevel (the one sender,
 * Jordan Nov 28). A landline gets the email only: HighLevel marks a number
 * it can't text (Twilio 30006) on the contact.
 */
export async function deliver(
  contactId: string,
  msg: Pick<Outgoing, "text" | "emailSubject" | "emailBody">,
  hasEmail: boolean,
  pictureUrl?: string,
): Promise<SendResult> {
  const contact = (await getContactRaw(contactId).catch(() => null)) ?? {};
  const dnd = JSON.stringify(
    (contact as Record<string, unknown>).dndSettings ?? {},
  );
  const landline = /30006|landline/i.test(dnd);
  let sms = false;
  let smsError: string | null = landline ? "landline" : null;
  if (!landline) {
    try {
      await sendSmsMessage(
        contactId,
        msg.text,
        pictureUrl ? [pictureUrl] : undefined,
      );
      sms = true;
    } catch (error) {
      smsError = error instanceof Error ? error.message : String(error);
    }
  }
  let email = false;
  if (hasEmail) {
    try {
      await sendEmailMessage(
        contactId,
        msg.emailSubject,
        pictureUrl
          ? `${msg.emailBody}\n\nYour house with the lights on:\n${pictureUrl}`
          : msg.emailBody,
      );
      email = true;
    } catch (error) {
      log.warn("ad-lead.email-failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { sms, email, smsError };
}

/* ------------------------------------------------- the satellite map */

interface SiteMap {
  imagePath: string | null;
  zones: { key: string; points: { x: number; y: number }[] }[];
}

/**
 * The county's newest aerial of the lot, the property line drawn on it in
 * white, and one dot for each area ("Zone 1"). Cleanups shade the whole
 * yard. Null picture when the county has no outline of the house (a new
 * build, the aerial still shows dirt): then we ask them for a photo.
 */
async function drawSiteMap(
  db: Db,
  jobId: string,
  lot: LotData,
  price: LeadPrice,
  kind: Wants["kind"],
): Promise<SiteMap> {
  if (!lot.footprint) return { imagePath: null, zones: [] };
  const W = 640;
  const H = 400;
  const layout = layoutLot(lot, W, H);
  const [lng, lat] = layout.center;
  const picture = await drawStaticPicture(
    `${lng.toFixed(6)},${lat.toFixed(6)},${layout.zoom},${layout.bearing.toFixed(1)}/${W}x${H}@2x`,
  );
  const sharp = (await import("sharp")).default;
  const meta = await sharp(picture.body).metadata();
  const sx = (meta.width ?? W * 2) / W;
  const sy = (meta.height ?? H * 2) / H;
  const line = layout.parcel
    .map(([x, y]) => `${(x * sx).toFixed(1)},${(y * sy).toFixed(1)}`)
    .join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}"><polygon points="${line}" fill="none" stroke="#ffffff" stroke-width="5" stroke-dasharray="18 12" opacity="0.95"/></svg>`;
  const body = await sharp(picture.body)
    .resize(1280, 800, { fit: "fill" })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .jpeg({ quality: 85 })
    .toBuffer();
  const path = `${jobId}/background-aerial-lot.jpg`;
  const { error } = await db.storage
    .from("canvas-images")
    .upload(path, body, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Map picture not saved: ${error.message}`);

  // Canvas space is 1280 x 800, twice the layout's.
  const k = 1280 / W;
  const house = layout.house ?? [];
  const xs = house.map((p) => p[0]);
  const ys = house.map((p) => p[1]);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys); // the street side: the picture is turned so the street is down
  const mid = (left + right) / 2;
  const spot: Record<string, [number, number]> = {
    roofline: [mid, bottom - (bottom - top) * 0.15],
    door: [mid, bottom + 6],
    bushes: [left + (right - left) * 0.2, bottom + 14],
    trees: [right + 20, bottom + 40],
    walkway: [mid + 25, bottom + 35],
  };
  const zones = price.areas.map((a) => {
    if (kind === "cleanup")
      return {
        key: a.key,
        points: layout.parcel.map(([x, y]) => ({
          x: Math.round(x * k * 10) / 10,
          y: Math.round(y * k * 10) / 10,
        })),
      };
    const [x, y] = spot[a.key] ?? [mid, bottom];
    return { key: a.key, points: dotPoints(x * k, y * k) };
  });
  return { imagePath: path, zones };
}

/* --------------------------------------------- the proposal in the app */

interface Built {
  customerId: string;
  jobId: string;
  token: string;
  price: LeadPrice;
  /** The middle of the house from the county outline, to aim Street View at. */
  house: { lat: number; lng: number } | null;
}

async function findOrMakeCustomer(
  db: Db,
  lead: AdLeadInput,
  ghlContactId: string | null,
): Promise<{ id: string; existed: boolean }> {
  const digits = lead.phone ? last10Digits(lead.phone) : "";
  if (digits.length === 10) {
    const { data } = await db
      .from("customers")
      .select("id, phone")
      .eq("organization_id", JS_ORG_ID)
      .ilike("phone", `%${digits.slice(-4)}%`);
    const hit = ((data ?? []) as { id: string; phone: string | null }[]).find(
      (c) => c.phone && last10Digits(c.phone) === digits,
    );
    if (hit) return { id: hit.id, existed: true };
  }
  if (lead.email) {
    const { data } = await db
      .from("customers")
      .select("id")
      .eq("organization_id", JS_ORG_ID)
      .ilike("email", lead.email)
      .limit(1);
    if (data?.[0]) return { id: (data[0] as { id: string }).id, existed: true };
  }
  const said = workAnswers(lead.answers).join("; ");
  const notes = `${lead.source === "partner" ? doorOf(lead) : `Facebook lead form${lead.formName ? ` (${lead.formName})` : ""}`}, ${new Date(lead.submittedAt ?? Date.now()).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" })}: ${said}`;
  const { data, error } = await db
    .from("customers")
    .insert({
      organization_id: JS_ORG_ID,
      name: lead.name ?? "Facebook lead",
      phone: lead.phone,
      email: lead.email,
      source: lead.source === "partner" ? "partner" : "facebook",
      tags:
        lead.source === "partner"
          ? [
              "partner-lead",
              ...(lead.campaignName
                ? [lead.campaignName.replace(":", "-")]
                : []),
            ]
          : ["facebook-lead-form", "ad-lead"],
      notes,
      contact_type: "client",
      account_manager_id: ACCOUNT_MANAGER_ID,
      ghl_contact_id: ghlContactId,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Client not saved: ${error?.message}`);
  return { id: (data as { id: string }).id, existed: false };
}

async function buildProposal(
  db: Db,
  row: { id: string },
  lead: AdLeadInput,
  wants: Wants,
  place: { address: string; lat: number; lng: number },
  ghlContactId: string | null,
  enforceMargin: boolean,
): Promise<Built | { needsHuman: string }> {
  const lot = await fetchLotFromCounty(
    place.lat,
    place.lng,
    place.address,
  ).catch(() => null);
  const house = houseSizeFromLot(lot);
  const street = streetOfAddress(place.address);
  const price = priceLead(wants, house, street, enforceMargin);
  if (!price)
    return { needsHuman: "Not lights or a cleanup, so it needs a hand price." };

  const customer = await findOrMakeCustomer(db, lead, ghlContactId);
  const { data: props } = await db
    .from("properties")
    .select("id, address")
    .eq("customer_id", customer.id);
  const sameStreet = (
    (props ?? []) as { id: string; address: string | null }[]
  ).find(
    (p) =>
      p.address &&
      streetOfAddress(p.address).toLowerCase() === street.toLowerCase(),
  );
  let propertyId = sameStreet?.id ?? null;
  const acres = house.acres;
  if (!propertyId) {
    const { data, error } = await db
      .from("properties")
      .insert({
        customer_id: customer.id,
        address: place.address,
        lat: place.lat,
        lng: place.lng,
        acreage: acres,
        parcel: lot ? { ...lot, v: LOT_VERSION } : null,
        parcel_fetched_at: new Date().toISOString(),
        notes: house.frontFeet
          ? `County: ${acres ?? "?"} acre lot, house about ${house.frontFeet} ft across the front${house.twoStory ? ", 2 story" : ""}.`
          : `County: ${acres ?? "?"} acre lot, no house outline yet (new build?).`,
      })
      .select("id")
      .single();
    if (error || !data)
      throw new Error(`Property not saved: ${error?.message}`);
    propertyId = (data as { id: string }).id;
  }

  const label =
    wants.kind === "lights" ? "Christmas lights" : "Leaf and storm cleanup";
  const town = townOf(place.address);
  const { data: job, error: jobError } = await db
    .from("jobs")
    .insert({
      property_id: propertyId,
      name: `${label} - ${street}${town ? `, ${town}` : ""}`,
      status: "quoted",
      evaluation_mode: "in_person",
      evaluation_status: "completed",
      client_notes: `${doorOf(lead)}: ${workAnswers(lead.answers).join("; ")}. Phone ${lead.phone ?? "none"}, email ${lead.email ?? "none"}.`,
      is_test: Boolean(lead.isTest),
    })
    .select("id")
    .single();
  if (jobError || !job) throw new Error(`Job not saved: ${jobError?.message}`);
  const jobId = (job as { id: string }).id;

  let map: SiteMap = { imagePath: null, zones: [] };
  if (lot) {
    map = await drawSiteMap(db, jobId, lot, price, wants.kind).catch(
      (error) => {
        log.warn("ad-lead.map-failed", {
          error: error instanceof Error ? error.message : String(error),
        });
        return { imagePath: null, zones: [] };
      },
    );
  }

  const color = wants.kind === "lights" ? "#16a34a" : "#ea580c";
  const snapshot = price.areas.map((a) => ({
    color,
    lines: [],
    points: map.zones.find((z) => z.key === a.key)?.points ?? [],
    shapes: [],
    zoneId: a.key,
    zoneName: a.zoneName,
    scopeText: a.scopeText,
    photoPaths: [],
    priceCents: a.priceCents,
    partnerName: null,
    performedBy: "own",
    priceDerived: false,
    serviceLabel: label,
  }));

  const options: Record<string, unknown> = {
    digitalEstimate: true,
    adLead: true,
  };
  if (price.addon) {
    options.addons = [
      {
        key: "christmas-lights",
        name: "Christmas lights: extra areas",
        note: "Same warm white Christmas lights, timer and January takedown as the rest. The lights are yours to keep.",
        areas: [
          {
            key: "roofline",
            name: "Roofline / gutters",
            priceCents: price.addon.priceCents,
          },
        ],
        lights: "ours",
        decorate: "The front roofline and gutters",
        takedown: "included",
        priceCents: price.addon.priceCents,
      },
    ];
  }

  const now = new Date();
  const d = deal(now);
  const token = randomUUID().replace(/-/g, "");
  const { error: propError } = await db.from("job_proposals").insert({
    job_id: jobId,
    organization_id: JS_ORG_ID,
    token,
    status: "sent",
    total_cost: price.totalCents / 100,
    scope_snapshot: snapshot,
    site_image_path: map.imagePath,
    site_image_transform: map.imagePath
      ? {
          x: 640,
          y: 400,
          scale: 1,
          rotation: 0,
          canvasWidth: 1280,
          canvasHeight: 800,
        }
      : null,
    generated_at: now.toISOString(),
    approved_at: now.toISOString(),
    sent_at: now.toISOString(),
    expires_at: d.endsAt.toISOString(),
    // Only 7 or 14 allowed (job_proposals_valid_days_check); expires_at holds the real deadline.
    valid_days: 7,
    options,
  });
  if (propError) throw new Error(`Proposal not saved: ${propError.message}`);

  await note(
    db,
    row.id,
    {
      customer_id: customer.id,
      job_id: jobId,
      proposal_token: token,
      price_cents: price.totalCents,
      price_basis: price.basis,
    },
    `Proposal built: ${money(price.totalCents)} (${price.basis}) margin ${(price.grossMargin * 100).toFixed(0)}%`,
  );
  return {
    customerId: customer.id,
    jobId,
    token,
    price,
    house: houseCenter(lot?.footprint as [number, number][] | null | undefined),
  };
}

/* ---------------------------------------------------------- one lead */

export interface AdLeadResult {
  ok: boolean;
  id?: string;
  status?: string;
  skipped?: string;
  error?: string;
}

/** Whether HighLevel has known this person for a while (then no "this is Jace" intro). */
export async function knownBefore(contactId: string | null): Promise<boolean> {
  if (!contactId) return false;
  const contact = await getContactRaw(contactId).catch(() => null);
  const added =
    typeof contact?.dateAdded === "string"
      ? new Date(contact.dateAdded).getTime()
      : Date.now();
  return Date.now() - added > SAME_LEAD_DAYS * 86_400_000;
}

/**
 * One lead form answer, start to finish. Safe to call twice with the same
 * lead: the row is claimed on its id first, and the second call stops.
 */
export async function handleAdLead(
  lead: AdLeadInput,
  options: {
    enforceMargin?: boolean;
    sameLead?: boolean;
    approveFirst?: boolean;
  } = {},
): Promise<AdLeadResult> {
  const db = createAdminClient() as unknown as Db;
  const enforceMargin =
    options.enforceMargin ?? process.env.AD_LEAD_ENFORCE_MARGIN !== "false";
  const wants = readWants(lead);

  const { data: claimed, error: claimError } = await db
    .from("ad_leads")
    .upsert(
      {
        organization_id: JS_ORG_ID,
        source: lead.source,
        external_id: lead.externalId,
        form_id: lead.formId ?? null,
        form_name: lead.formName ?? null,
        ad_name: lead.adName ?? null,
        campaign_name: lead.campaignName ?? null,
        submitted_at: lead.submittedAt ?? new Date().toISOString(),
        answers: lead.answers,
        name: lead.name,
        first_name: lead.firstName,
        phone: lead.phone,
        email: lead.email,
        address: lead.address,
        kind: wants.kind,
        wants: [...wants.lights, ...wants.cleanup],
        ghl_contact_id: lead.ghlContactId ?? null,
        is_test: Boolean(lead.isTest),
      },
      { onConflict: "organization_id,external_id", ignoreDuplicates: true },
    )
    .select("id");
  if (claimError) return { ok: false, error: claimError.message };
  const id = (claimed?.[0] as { id: string } | undefined)?.id;
  if (!id) return { ok: true, skipped: "already handled" };

  try {
    // The same person through another door (Meta and HighLevel both, or the form twice).
    const since = new Date(
      Date.now() - SAME_LEAD_DAYS * 86_400_000,
    ).toISOString();
    const digits = lead.phone ? last10Digits(lead.phone) : "";
    const { data: recent } = await db
      .from("ad_leads")
      .select("id, phone, email")
      .eq("organization_id", JS_ORG_ID)
      .neq("id", id)
      .neq("status", "duplicate")
      .gte("created_at", since);
    const same = (
      (recent ?? []) as {
        id: string;
        phone: string | null;
        email: string | null;
      }[]
    ).find(
      (r) =>
        (digits.length === 10 && r.phone && last10Digits(r.phone) === digits) ||
        (lead.email &&
          r.email &&
          r.email.toLowerCase() === lead.email.toLowerCase()),
    );
    if (same && !options.sameLead) {
      await note(
        db,
        id,
        { status: "duplicate" },
        `Same person as lead ${same.id}`,
      );
      return { ok: true, id, status: "duplicate" };
    }

    // Their HighLevel contact: the conversation everything goes through.
    let contactId =
      lead.ghlContactId ??
      (lead.phone
        ? await contactIdByPhone(lead.phone).catch(() => null)
        : null);
    const isNew = !(await knownBefore(contactId));
    const [firstName, ...rest] = (lead.name ?? "").split(" ");
    const zip =
      (lead.address ?? lead.answers._zip_only ?? "").match(/\b2\d{4}\b/)?.[0] ??
      null;
    contactId = await upsertLeadContact({
      firstName: firstName || lead.firstName,
      lastName: rest.join(" ") || null,
      email: lead.email,
      phone: lead.phone,
      address1: lead.address ? streetOfAddress(lead.address) : null,
      city: townOf(lead.address),
      postalCode: zip,
      source: doorOf(lead),
      tags:
        lead.source === "partner"
          ? [
              "partner-lead",
              "christmas-lights",
              ...(lead.campaignName
                ? [lead.campaignName.replace(":", "-")]
                : []),
              ...(lead.isTest ? ["test-lead"] : []),
            ]
          : [
              "ad-lead",
              "facebook-lead-form",
              ...(lead.isTest ? ["test-lead"] : []),
            ],
    });
    await note(db, id, { ghl_contact_id: contactId });

    const now = new Date();
    const who = lead.name ?? "Someone";
    const base = { firstName: lead.firstName, isNew, now };
    const send = (
      msg: Outgoing,
      what: string,
      priceCents: number | null = null,
      pictureUrl?: string,
    ) =>
      options.approveFirst
        ? holdForYes(
            db,
            lead,
            contactId,
            msg,
            pictureUrl ? `${what} (picture: ${pictureUrl})` : what,
            priceCents,
          )
        : deliver(contactId, msg, Boolean(lead.email), pictureUrl);

    // No street address: no price before the address (Jordan, Nov 29).
    const found = lead.address
      ? await lookupAddress(lead.address, undefined, { autocomplete: false })
      : null;
    const place = found?.ok ? found.suggestions[0] : undefined;
    if (!lead.address || !place) {
      const msg = askAddressMessage({ ...base, wants });
      const sent = await send(msg, "Ask for their street address");
      await note(
        db,
        id,
        {
          status: "needs_address",
          sms_sent: sent.sms,
          email_sent: sent.email,
          first_message: msg.text,
        },
        "Asked for the address",
      );
      await alertTeam(
        `NEW AD LEAD: ${who} wants ${wants.phrase}, no street address on the form${lead.address ? ` (couldn't find "${lead.address}")` : ""}. I asked them for it by ${channels(sent)}. Their proposal goes out on its own once they answer.${heldLines(
          sent,
          msg,
        )
          .map((l) => `\n\n${l}`)
          .join("")}`,
      );
      return { ok: true, id, status: "needs_address" };
    }
    const address = place.fullAddress.replace(/, United States$/, "");
    const inHarford = insideHarford(place.lat, place.lng);
    await note(db, id, {
      address,
      lat: place.lat,
      lng: place.lng,
      in_harford: inHarford,
    });

    // Landscape pre-book (Dec 21): the free design starts from their yard
    // photos. They're asked at once; the picture goes back on its own when
    // the photos come in, and the team prices Good / Better / Best.
    if (wants.kind === "landscape") {
      const ask = askYardPhotoMessage({ ...base, wants });
      const asked = await deliver(contactId, ask, Boolean(lead.email));
      await note(
        db,
        id,
        {
          status: "needs_photo",
          sms_sent: asked.sms,
          email_sent: asked.email,
          first_message: ask.text,
        },
        `Landscape: asked for yard photos by ${channels(asked)}`,
      );
      const miles = Math.round(milesFromBelAir(place.lat, place.lng));
      await alertTeam(
        [
          `NEW LANDSCAPE LEAD${lead.isTest ? " (TEST)" : ""}: ${who}, ${address}${inHarford ? "" : ` (outside Harford, about ${miles} miles from Bel Air)`}.`,
          `They said: ${workAnswers(lead.answers).join("; ").slice(0, 300) || "nothing ticked"}.`,
          `I asked for 2 or 3 yard photos by ${channels(asked)}. When they come in, the design picture goes back to them on its own and you get it here to price Good / Better / Best.`,
        ].join("\n\n"),
      );
      return { ok: true, id, status: "needs_photo" };
    }

    // Outside Harford we still do the work (Jordan, Dec 8): nobody gets an
    // automatic no. There's no county map outside Harford to size the house
    // from, so Jace prices these by hand (plus any travel charge), and past
    // the radius he decides whether to take it.
    if (!inHarford) {
      const zone = serviceZone(place.lat, place.lng);
      const miles = Math.round(milesFromBelAir(place.lat, place.lng));
      const why =
        zone === "nearby"
          ? `Outside Harford (${townOf(address) ?? "nearby"}, about ${miles} miles from Bel Air) but in our area. No county map there, so price it by hand from the aerial and add the travel charge.`
          : `About ${miles} miles from Bel Air, past our usual ${SERVICE_RADIUS_MILES}-mile area. Decide whether to take it before you price it.`;
      return await needsHuman(
        db,
        id,
        contactId,
        lead,
        wants,
        base,
        address,
        why,
        send,
      );
    }

    if (wants.kind === "other")
      return await needsHuman(
        db,
        id,
        contactId,
        lead,
        wants,
        base,
        address,
        "Not lights or a cleanup.",
        send,
      );

    const built = await buildProposal(
      db,
      { id },
      lead,
      wants,
      { address, lat: place.lat, lng: place.lng },
      contactId,
      enforceMargin,
    );
    if ("needsHuman" in built)
      return await needsHuman(
        db,
        id,
        contactId,
        lead,
        wants,
        base,
        address,
        built.needsHuman,
        send,
      );

    const link = `${appBase()}/proposal/${built.token}`;
    const p = built.price;
    await db
      .from("customers")
      .update({ ghl_contact_id: contactId })
      .eq("id", built.customerId)
      .is("ghl_contact_id", null);

    // Lights (Jordan, Dec 7): a photo of the house online -> the lit-up
    // picture and the price right away; none -> ask them for one first.
    if (wants.kind === "lights") {
      const aim = built.house ?? { lat: place.lat, lng: place.lng };
      const shot = await streetViewPhoto(aim.lat, aim.lng);
      if (!shot) {
        await db
          .from("job_proposals")
          .update({ status: "needs_approval", sent_at: null })
          .eq("token", built.token);
        const ask = askPhotoMessage({
          ...base,
          wants,
          street: streetOfAddress(address),
        });
        const asked = await send(
          ask,
          "Ask for a photo of the house",
          p.totalCents,
        );
        await note(
          db,
          id,
          {
            status: "needs_photo",
            sms_sent: asked.sms,
            email_sent: asked.email,
            first_message: ask.text,
          },
          `No Street View${streetViewKey() ? "" : " (no Google key)"}: asked for a photo by ${channels(asked)}`,
        );
        await alertTeam(
          [
            `NEW AD LEAD${lead.isTest ? " (TEST)" : ""}: ${who}, ${address}. Wants ${wants.phrase}.`,
            `No street photo of the house online, so I asked them for one by ${channels(asked)}. Their ${money(p.totalCents)} proposal is ready and goes out with the lit-up picture when the photo comes in.`,
            `Preview: ${link}?preview=1`,
            ...heldLines(asked, ask),
          ].join("\n\n"),
        );
        return { ok: true, id, status: "needs_photo" };
      }
      const picture = await litUpPicture(shot.body, wants.lights).catch(
        (error) => {
          log.warn("ad-lead.lit-up-failed", {
            error: error instanceof Error ? error.message : String(error),
          });
          return null;
        },
      );
      if (picture) {
        const pictureUrl = await putPictureOnProposal(
          db,
          built.jobId,
          built.token,
          picture,
          "lights-picture",
        );
        const lit = litUpMessage({
          ...base,
          wants,
          link,
          deal: deal(now),
          fromTheirPhoto: false,
        });
        const sentLit = await send(
          lit,
          `Lit-up picture + proposal for ${wants.phrase}`,
          p.totalCents,
          pictureUrl,
        );
        await note(
          db,
          id,
          {
            status: "proposal_sent",
            sms_sent: sentLit.sms,
            email_sent: sentLit.email,
            first_message: lit.text,
          },
          `Lit-up picture (Street View${shot.date ? ` ${shot.date}` : ""}) + proposal sent by ${channels(sentLit)}`,
        );
        await alertTeam(
          [
            `NEW AD LEAD${lead.isTest ? " (TEST)" : ""}: ${who}, ${address}. Wants ${wants.phrase}.`,
            `Sent their house lit up + ${money(p.totalCents)} proposal by ${channels(sentLit)}${sentLit.smsError && sentLit.smsError !== "landline" ? ` (text failed: ${sentLit.smsError.slice(0, 80)})` : ""}.`,
            `Picture: ${pictureUrl}`,
            `Review: ${link}?preview=1`,
            ...heldLines(sentLit, lit),
          ].join("\n\n"),
        );
        return { ok: true, id, status: "proposal_sent" };
      }
      // Street View but no picture made (no Gemini key or it failed): the
      // satellite proposal, which asks for a photo to light up.
    }

    const msg = proposalMessage({
      ...base,
      wants,
      link,
      price: built.price,
      deal: deal(now),
    });
    const sent = await send(
      msg,
      `Proposal for ${wants.phrase}`,
      built.price.totalCents,
    );
    await note(
      db,
      id,
      {
        status: "proposal_sent",
        sms_sent: sent.sms,
        email_sent: sent.email,
        first_message: msg.text,
      },
      sent.held
        ? `Proposal built, text held for YES ${sent.held}`
        : `Proposal sent by ${channels(sent)}`,
    );

    await alertTeam(
      [
        `${lead.source === "partner" ? `NEW SIGN-UP (${doorOf(lead)})` : "NEW AD LEAD"}${lead.isTest ? " (TEST)" : ""}: ${who}, ${address}. Wants ${wants.phrase}.`,
        `Proposal ${money(p.totalCents)}${p.addon ? ` (+${money(p.addon.priceCents)} roofline option)` : ""} sent by ${channels(sent)}${sent.smsError && sent.smsError !== "landline" ? ` (text failed: ${sent.smsError.slice(0, 80)})` : ""}.`,
        `${p.basis} Margin ${(p.grossMargin * 100).toFixed(0)}%.${p.needsPhoto ? " No house outline on the county map yet, so I asked for a photo." : ""}`,
        `Review: ${link}?preview=1`,
        ...heldLines(sent, msg),
      ].join("\n\n"),
    );
    return { ok: true, id, status: "proposal_sent" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("ad-lead.failed", error);
    await note(
      db,
      id,
      { status: "failed", error: message.slice(0, 500) },
      `Failed: ${message.slice(0, 200)}`,
    );
    await alertTeam(
      `AD LEAD needs you: ${lead.name ?? "someone"} (${lead.phone ?? lead.email ?? "no contact"}) wants ${wants.phrase}${lead.address ? ` at ${lead.address}` : ""}. The autopilot stopped: ${message.slice(0, 160)}. Please reply to them by hand.`,
    );
    return { ok: false, id, error: message };
  }
}

export function channels(sent: SendResult): string {
  if (sent.held) return "nobody yet (held for your YES)";
  if (sent.sms && sent.email) return "text and email";
  if (sent.sms) return "text";
  if (sent.email)
    return sent.smsError === "landline" ? "email (landline, no text)" : "email";
  return "nothing (text and email both failed)";
}

async function needsHuman(
  db: Db,
  id: string,
  contactId: string,
  lead: AdLeadInput,
  wants: Wants,
  base: { firstName: string | null; isNew: boolean; now: Date },
  address: string,
  why: string,
  send: (msg: Outgoing, what: string) => Promise<SendResult>,
): Promise<AdLeadResult> {
  const msg = holdingMessage({ ...base, wants });
  const sent = await send(msg, "Holding note: their proposal is coming");
  await note(
    db,
    id,
    {
      status: "needs_human",
      sms_sent: sent.sms,
      email_sent: sent.email,
      first_message: msg.text,
    },
    why,
  );
  await alertTeam(
    `AD LEAD needs a hand price: ${lead.name ?? "someone"}, ${address}. They said: ${workAnswers(lead.answers).join("; ").slice(0, 300)}. ${why} I told them their proposal is coming shortly (by ${channels(sent)}).${heldLines(
      sent,
      msg,
    )
      .map((l) => `\n\n${l}`)
      .join("")}`,
  );
  return { ok: true, id, status: "needs_human" };
}

/* -------------------------------------------------------------- replies */

function messageList(payload: unknown): Record<string, unknown>[] {
  const nested = (payload as Record<string, unknown> | null)?.messages as
    | Record<string, unknown>
    | unknown[]
    | undefined;
  return (
    Array.isArray(nested)
      ? nested
      : Array.isArray((nested as Record<string, unknown>)?.messages)
        ? (nested as { messages: unknown[] }).messages
        : []
  ) as Record<string, unknown>[];
}

async function threadFor(
  contactId: string,
): Promise<{ from: "us" | "them"; text: string }[]> {
  const conversationId = await conversationIdForContact(contactId).catch(
    () => null,
  );
  if (!conversationId) return [];
  const list = messageList(
    await getConversationMessages(conversationId, 20).catch(() => null),
  );
  return [...list]
    .reverse()
    .filter(
      (m) =>
        typeof m.body === "string" &&
        m.body.trim() &&
        !/ACTIVITY|CAMPAIGN/i.test(String(m.messageType ?? "")),
    )
    .map((m) => ({
      from:
        String(m.direction).toLowerCase() === "inbound"
          ? ("them" as const)
          : ("us" as const),
      text: String(m.body).slice(0, 600),
    }));
}

type ProposalNow = {
  id: string;
  status: string | null;
  total: number;
  snapshot: Record<string, unknown>[];
  options: Record<string, unknown>;
  propertyId: string | null;
};

async function proposalNow(db: Db, token: string): Promise<ProposalNow | null> {
  const { data } = await db
    .from("job_proposals")
    .select("id, status, total_cost, scope_snapshot, options, job_id")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const row = data as {
    id: string;
    status: string | null;
    total_cost: number | null;
    scope_snapshot: unknown;
    options: unknown;
    job_id: string;
  };
  const { data: job } = await db
    .from("jobs")
    .select("property_id")
    .eq("id", row.job_id)
    .maybeSingle();
  return {
    id: row.id,
    status: row.status,
    total: Number(row.total_cost ?? 0),
    snapshot: Array.isArray(row.scope_snapshot)
      ? (row.scope_snapshot as Record<string, unknown>[])
      : [],
    options: (row.options as Record<string, unknown> | null) ?? {},
    propertyId:
      (job as { property_id: string | null } | null)?.property_id ?? null,
  };
}

function areasOn(p: ProposalNow): LightArea[] {
  return p.snapshot
    .map((z) => String(z.zoneId ?? ""))
    .filter((k): k is LightArea => (LIGHT_AREAS as string[]).includes(k));
}

/**
 * They asked for more lit or another bulb color: re-price the proposal with
 * it, keeping what's already on it (Jordan, Dec 7: "it could just update the
 * proposal"). Returns a line for Jace, or null when nothing changed.
 */
async function applyProposalChange(
  db: Db,
  lead: OpenLead,
  change: ProposalChange,
): Promise<
  { summary: string; totalCents: number } | { blocked: string } | null
> {
  if (!lead.proposal_token) return { blocked: "no proposal yet" };
  const now = await proposalNow(db, lead.proposal_token);
  if (!now) return { blocked: "proposal not found" };
  if (now.status && !["sent", "viewed", "needs_approval"].includes(now.status))
    return { blocked: `proposal is ${now.status}` };
  const before = areasOn(now);
  const added = change.add.filter((a) => !before.includes(a));
  const oldColor =
    typeof now.options.bulbColor === "string" ? now.options.bulbColor : null;
  const color = change.color ?? oldColor;
  if (!added.length && color === oldColor) return null;

  let parcel: Parameters<typeof houseSizeFromLot>[0] = null;
  if (now.propertyId) {
    const { data } = await db
      .from("properties")
      .select("parcel")
      .eq("id", now.propertyId)
      .maybeSingle();
    parcel =
      ((data as { parcel: unknown } | null)?.parcel as Parameters<
        typeof houseSizeFromLot
      >[0]) ?? null;
  }
  const house = houseSizeFromLot(parcel);
  const street = lead.address ? streetOfAddress(lead.address) : "";
  const lights = [
    ...(before.length ? before : (["roofline"] as LightArea[])),
    ...added,
  ];
  const wants: Wants = {
    kind: "lights",
    lights,
    cleanup: [],
    other: false,
    phrase: "",
    color,
  };
  const price = priceLead(
    wants,
    house,
    street,
    process.env.AD_LEAD_ENFORCE_MARGIN !== "false",
  );
  if (!price) return { blocked: "could not price it" };

  const lightsColor = "#16a34a";
  const snapshot = price.areas.map((a) => {
    const old = now.snapshot.find((z) => z.zoneId === a.key) ?? {};
    return {
      color: lightsColor,
      lines: [],
      points: [],
      shapes: [],
      photoPaths: [],
      partnerName: null,
      performedBy: "own",
      priceDerived: false,
      serviceLabel: "Christmas lights",
      ...old,
      zoneId: a.key,
      zoneName: a.zoneName,
      scopeText: a.scopeText,
      priceCents: a.priceCents,
    };
  });
  const options: Record<string, unknown> = { ...now.options, bulbColor: color };
  // Sides or back now on the proposal: the roofline add-on offer stays only while the roofline isn't.
  if (lights.includes("roofline") && Array.isArray(options.addons))
    options.addons = (options.addons as { key?: string }[]).filter(
      (a) => a.key !== "christmas-lights",
    );
  const { error } = await db
    .from("job_proposals")
    .update({
      total_cost: price.totalCents / 100,
      scope_snapshot: snapshot,
      options,
    })
    .eq("id", now.id);
  if (error) return { blocked: `not saved: ${error.message}` };
  const what = [
    added.length ? `added ${added.join(", ")}` : null,
    color !== oldColor ? `${color ?? "warm white"} bulbs` : null,
  ]
    .filter(Boolean)
    .join(", ");
  await note(
    db,
    lead.id,
    { price_cents: price.totalCents, price_basis: price.basis },
    `Proposal updated from their reply: ${what}; ${money(Math.round(now.total * 100))} -> ${money(price.totalCents)}`,
  );
  return {
    summary: `Proposal updated: ${what}. Total ${money(Math.round(now.total * 100))} -> ${money(price.totalCents)}.`,
    totalCents: price.totalCents,
  };
}

/** Gemini 3.7 Flash (Jordan, Dec 7); Claude only when Gemini isn't set up. */
async function draftReply(
  input: Parameters<typeof replyBrief>[0],
): Promise<DraftedReply | null> {
  if (isGeminiConfigured())
    return readReply(
      await askGeminiJson(replySystemPrompt(), replyBrief(input), {
        maxOutputTokens: 3000,
        timeoutMs: 40_000,
      }),
    );
  if (!isAnthropicConfigured) return null;
  const client = new Anthropic({ apiKey: env.anthropicApiKey });
  const response = await client.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 1500,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    system: replySystemPrompt(),
    messages: [{ role: "user", content: replyBrief(input) }],
  });
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  return readReply(text);
}

type OpenLead = {
  id: string;
  status: string;
  name: string | null;
  first_name: string | null;
  kind: string | null;
  answers: Record<string, string>;
  form_name: string | null;
  proposal_token: string | null;
  price_cents: number | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  is_test: boolean;
  job_id: string | null;
};

/**
 * A text or email from somebody who came in on an ad. Returns true when it
 * was theirs (so message capture doesn't also price it as a new lead).
 * Their answer is drafted from the saved answers and waits for a YES from
 * Jace or Jordan; a STOP takes them off everything.
 */
export async function handleAdLeadReply(
  contactId: string,
  body: string,
  organizationId = JS_ORG_ID,
): Promise<boolean> {
  const db = createAdminClient() as unknown as Db;
  const { data } = await db
    .from("ad_leads")
    .select(
      "id, status, name, first_name, kind, answers, form_name, proposal_token, price_cents, address, phone, email, is_test, job_id",
    )
    .eq("organization_id", organizationId)
    .eq("ghl_contact_id", contactId)
    .in("status", [
      "proposal_sent",
      "needs_address",
      "needs_photo",
      "needs_human",
      "accepted",
      "declined_area",
    ])
    .order("created_at", { ascending: false })
    .limit(1);
  const lead = (data?.[0] as OpenLead | undefined) ?? null;
  if (!lead) return false;
  const who = lead.name ?? "An ad lead";

  // Outside the county: nothing more to sell. Jace hears it, no draft.
  if (lead.status === "declined_area") {
    await alertTeam(
      `${who} (outside Harford) replied: "${body.slice(0, 200)}". No answer drafted; reply by hand if needed.`,
    );
    return true;
  }

  // We asked for their address: this may be it. Then the proposal goes out on its own.
  if (lead.status === "needs_address" && /\d+\s+\w+/.test(body)) {
    const found = await lookupAddress(body, undefined, {
      autocomplete: false,
    }).catch(() => null);
    const place = found?.ok ? found.suggestions[0] : undefined;
    if (place && /\bMD\b|Maryland/i.test(place.fullAddress)) {
      await db
        .from("ad_leads")
        .update({
          status: "duplicate",
          error: "Carried on with the address they texted",
        })
        .eq("id", lead.id);
      const again: AdLeadInput = {
        source: "ghl",
        externalId: `${lead.id}:address`,
        formName: lead.form_name,
        name: lead.name,
        firstName: lead.first_name,
        phone: lead.phone,
        email: lead.email,
        address: place.fullAddress,
        answers: lead.answers,
        ghlContactId: contactId,
        isTest: lead.is_test,
      };
      // The same lead carried on, not the same person twice.
      await handleAdLead(again, { sameLead: true });
      return true;
    }
  }

  // Landscape: their yard photos came in. Design picture back at once.
  if (lead.status === "needs_photo" && lead.kind === "landscape") {
    const photos = await theirRecentPhotos(contactId);
    if (photos.length) {
      await sendYardDesign(db, lead, contactId, photos, body);
      return true;
    }
  }

  // We asked for a photo of the house: light it up and send the proposal (Jordan, Dec 7).
  if (lead.status === "needs_photo" && lead.proposal_token && lead.job_id) {
    const photos = await theirRecentPhotos(contactId);
    if (photos.length) {
      await sendForTheirPhoto(db, lead, contactId, photos[0]);
      return true;
    }
  }

  // Junk removal (app/junk): the saved answers are about lights and cleanups, so no draft.
  if (lead.kind === "junk") {
    const junkLink = lead.proposal_token
      ? `${appBase()}/proposal/${lead.proposal_token}?preview=1`
      : null;
    await alertTeam(
      `JUNK REMOVAL reply from ${who}: "${body.slice(0, 300)}"\n\nPlease reply by hand.${junkLink ? `\n\nTheir proposal: ${junkLink}` : ""}`,
    );
    return true;
  }

  const negative = isNegativeReply(body);
  const thread = await threadFor(contactId);
  if (!thread.some((m) => m.from === "them" && m.text === body))
    thread.push({ from: "them", text: body });
  const link = lead.proposal_token
    ? `${appBase()}/proposal/${lead.proposal_token}`
    : null;
  const wants = readWants({
    answers: lead.answers,
    formName: lead.form_name,
    adName: null,
    campaignName: null,
  });

  const current =
    lead.kind === "lights" && lead.proposal_token
      ? await proposalNow(db, lead.proposal_token).catch(() => null)
      : null;
  let drafted: DraftedReply | null = null;
  let draftError: string | null = null;
  try {
    drafted = await draftReply({
      firstName: lead.first_name,
      wants: wants.phrase,
      link,
      priceText: lead.price_cents != null ? money(lead.price_cents) : null,
      deal: deal(),
      now: new Date(),
      thread: thread.slice(-12),
      onProposal: current
        ? {
            areas: areasOn(current),
            color:
              typeof current.options.bulbColor === "string"
                ? current.options.bulbColor
                : null,
          }
        : null,
    });
  } catch (error) {
    draftError = error instanceof Error ? error.message : String(error);
    log.warn("ad-lead.reply-draft-failed", { error: draftError });
  }
  // A second no after we asked "price or what was included?" is a stop.
  const askedWhy = thread.some(
    (m) => m.from === "us" && /price, or what was included/i.test(m.text),
  );
  if (!drafted && negative)
    drafted = askedWhy
      ? { intent: "stop", reply: "" }
      : fallbackReply(lead.first_name, true);

  if (drafted?.intent === "stop") {
    await handleNegativeReply(contactId, organizationId).catch((error) =>
      log.error("negative-reply.failed", error),
    );
    await db
      .from("ad_leads")
      .update({
        status: "not_interested",
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id);
    await alertTeam(
      `${who} said no: "${body.slice(0, 200)}". Taken off all follow-ups.`,
    );
    return true;
  }

  if (!drafted?.reply) {
    await alertTeam(
      `REPLY from ${who}: "${body.slice(0, 300)}"\n\nNo answer drafted${draftError ? ` (the AI is down: ${draftError.slice(0, 80)})` : ""}. Please reply by hand.${link ? `\n\nTheir proposal: ${link}?preview=1` : ""}`,
    );
    return true;
  }

  // They asked for more lit or another color: the proposal changes now, the text still waits for a YES.
  let changeLine: string | null = null;
  let priceCents = lead.price_cents;
  if (drafted.change && lead.kind === "lights") {
    const changed = await applyProposalChange(db, lead, drafted.change).catch(
      (error) => ({
        blocked: error instanceof Error ? error.message : String(error),
      }),
    );
    if (changed && "blocked" in changed)
      changeLine = `The draft says the proposal was updated, but it was NOT (${changed.blocked}). Update it by hand or say NO.`;
    else if (changed) {
      changeLine = changed.summary;
      priceCents = changed.totalCents;
    }
  }

  // Waits for a YES (Jordan, Nov 30): the lead quote's YES / NO by text.
  const { data: open } = await db
    .from("lead_quotes")
    .select("id, code")
    .eq("organization_id", organizationId)
    .eq("ghl_contact_id", contactId)
    .eq("status", "pending")
    .limit(1);
  let code = (open?.[0] as { code: string } | undefined)?.code ?? null;
  const fields = {
    contact_name: lead.name,
    phone: lead.phone,
    address: lead.address,
    source: "ad-lead reply",
    lead_message: body.slice(0, 4000),
    work_summary: `Reply (${drafted.intent}) to the ${wants.phrase} proposal`,
    price_cents: priceCents,
    draft: drafted.reply,
    approver_texted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (open?.[0]) {
    await db
      .from("lead_quotes")
      .update(fields)
      .eq("id", (open[0] as { id: string }).id);
  } else {
    code = String(randomInt(1000, 10000));
    const { error } = await db
      .from("lead_quotes")
      .insert({
        ...fields,
        organization_id: organizationId,
        ghl_contact_id: contactId,
        token: randomBytes(18).toString("base64url"),
        code,
      });
    if (error) log.warn("ad-lead.reply-save-failed", { error: error.message });
  }
  await db
    .from("ad_leads")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", lead.id);
  await alertTeam(
    [
      `REPLY from ${who}: "${body.slice(0, 300)}"`,
      `Draft answer:\n${drafted.reply}`,
      ...(changeLine ? [changeLine] : []),
      `Reply YES ${code} to send it, or NO ${code} to skip.${link ? `\n\nTheir proposal: ${link}?preview=1` : ""}`,
    ].join("\n\n"),
  );
  return true;
}

/** Picture links they texted us in the last two days, newest first. */
async function theirRecentPhotos(contactId: string): Promise<string[]> {
  const conversationId = await conversationIdForContact(contactId).catch(
    () => null,
  );
  if (!conversationId) return [];
  const since = Date.now() - 2 * 86_400_000;
  const out: string[] = [];
  for (const m of messageList(
    await getConversationMessages(conversationId, 20).catch(() => null),
  )) {
    if (String(m.direction).toLowerCase() !== "inbound") continue;
    const at =
      typeof m.dateAdded === "string"
        ? new Date(m.dateAdded).getTime()
        : Date.now();
    if (at < since) continue;
    out.push(...photoUrls(m.attachments));
  }
  return out;
}

/**
 * Their photo came in: the lit-up picture on the proposal, the proposal
 * opened, the text sent. No picture made (no Gemini key, or it failed):
 * their photo goes to the team to light up by hand.
 */
async function sendForTheirPhoto(
  db: Db,
  lead: OpenLead,
  contactId: string,
  photoUrl: string,
): Promise<void> {
  const who = lead.name ?? "An ad lead";
  const token = lead.proposal_token!;
  const jobId = lead.job_id!;
  const link = `${appBase()}/proposal/${token}`;
  const wants = readWants({
    answers: lead.answers,
    formName: lead.form_name,
    adName: null,
    campaignName: null,
  });
  const photo = await downloadPhoto(photoUrl);
  let picture: Buffer | null = null;
  let why = geminiKey()
    ? "the picture model gave nothing back"
    : "no Gemini key in the app yet";
  if (photo) {
    picture = await litUpPicture(photo, wants.lights).catch((error) => {
      why =
        error instanceof Error ? error.message.slice(0, 120) : String(error);
      return null;
    });
  } else {
    why = "couldn't download their photo";
  }
  if (!picture) {
    await db
      .from("ad_leads")
      .update({ status: "needs_human", updated_at: new Date().toISOString() })
      .eq("id", lead.id);
    await alertTeam(
      `PHOTO IN from ${who} for their lights. I couldn't make the lit-up picture (${why}), so it needs one by hand.\n\nTheir photo: ${photoUrl}\n\nTheir proposal (not sent yet): ${link}?preview=1`,
    );
    return;
  }
  const pictureUrl = await putPictureOnProposal(
    db,
    jobId,
    token,
    picture,
    "lights-picture",
  );
  const now = new Date();
  const d = deal(now);
  await db
    .from("job_proposals")
    .update({
      status: "sent",
      sent_at: now.toISOString(),
      approved_at: now.toISOString(),
      expires_at: d.endsAt.toISOString(),
    })
    .eq("token", token);
  const msg = litUpMessage({
    firstName: lead.first_name,
    isNew: false,
    now,
    wants,
    link,
    deal: d,
    fromTheirPhoto: true,
  });
  const sent = await deliver(contactId, msg, Boolean(lead.email), pictureUrl);
  await note(
    db,
    lead.id,
    { status: "proposal_sent", sms_sent: sent.sms, email_sent: sent.email },
    `Their photo lit up + proposal sent by ${channels(sent)}`,
  );
  await alertTeam(
    `${who} sent their house photo. Sent it back lit up with their ${lead.price_cents != null ? money(lead.price_cents) : ""} proposal by ${channels(sent)}.\n\nPicture: ${pictureUrl}\n\nReview: ${link}?preview=1`,
  );
}

/**
 * Landscape lead's yard photos are in: Gemini redraws the yard (Jordan's
 * rendering rules), the picture goes straight back to them, and the team
 * gets the photos + picture to price Good / Better / Best. No picture
 * (no key, or the model failed): they still hear back at once.
 */
async function sendYardDesign(
  db: Db,
  lead: OpenLead,
  contactId: string,
  photos: string[],
  body: string,
): Promise<void> {
  const who = lead.name ?? "A landscape lead";
  const wanted = [
    ...workAnswers(lead.answers),
    body && !/^\s*$/.test(body) ? body : "",
  ]
    .filter(Boolean)
    .join("; ");
  let pictureUrl: string | null = null;
  let why = "";
  const photo = await downloadPhoto(photos[0]);
  if (!photo) why = "couldn't download their photo";
  else if (!geminiKey()) why = "no Gemini key in the app";
  else {
    const picture = await yardDesignPicture(photo, wanted).catch((error) => {
      why =
        error instanceof Error ? error.message.slice(0, 120) : String(error);
      return null;
    });
    if (picture) {
      const path = `ad-leads/${lead.id}/yard-design-${Date.now()}.jpg`;
      const { error } = await db.storage
        .from("canvas-images")
        .upload(path, picture, { contentType: "image/jpeg", upsert: true });
      if (error) why = `picture not saved: ${error.message}`;
      else
        pictureUrl = db.storage.from("canvas-images").getPublicUrl(path)
          .data.publicUrl;
    } else if (!why) why = "the picture model gave nothing back";
  }
  const msg = pictureUrl
    ? yardDesignMessage({ firstName: lead.first_name })
    : yardPhotosThanksMessage({ firstName: lead.first_name });
  const sent = await deliver(
    contactId,
    msg,
    Boolean(lead.email),
    pictureUrl ?? undefined,
  );
  await note(
    db,
    lead.id,
    { status: "needs_human", sms_sent: sent.sms, email_sent: sent.email },
    pictureUrl
      ? `Yard design picture sent by ${channels(sent)}`
      : `Yard photos in, no picture (${why}); thanked them by ${channels(sent)}`,
  );
  await alertTeam(
    [
      `YARD PHOTOS IN from ${who}${lead.address ? `, ${lead.address}` : ""}.`,
      pictureUrl
        ? `I sent them this design picture by ${channels(sent)}: ${pictureUrl}`
        : `No design picture made (${why}). I told them it's coming today, so please make one.`,
      `Their photos: ${photos.slice(0, 4).join(" ")}`,
      `They want: ${wanted.slice(0, 300) || "not said"}.`,
      "Next: send their Good / Better / Best proposal today (add-ons: solar path lights, landscape lighting, walkway). Pay in full by Jan 31 saves 20%.",
    ].join("\n\n"),
  );
}

/* ------------------------------------------------- acceptance, payment */

/** Tells Jordan and Jace once when an ad lead accepts, and once when they pay. */
async function announceOutcomes(db: Db): Promise<void> {
  const { data } = await db
    .from("ad_leads")
    .select(
      "id, name, kind, job_id, proposal_token, price_cents, status, accepted_notified_at, paid_notified_at, address",
    )
    .eq("organization_id", JS_ORG_ID)
    .in("status", ["proposal_sent", "accepted"])
    .not("job_id", "is", null)
    .gte("created_at", new Date(Date.now() - 45 * 86_400_000).toISOString());
  for (const lead of (data ?? []) as {
    id: string;
    name: string | null;
    kind: string | null;
    job_id: string;
    proposal_token: string | null;
    price_cents: number | null;
    status: string;
    accepted_notified_at: string | null;
    paid_notified_at: string | null;
    address: string | null;
  }[]) {
    const { data: proposal } = await db
      .from("job_proposals")
      .select("status, paid_at, total_cost")
      .eq("job_id", lead.job_id)
      .maybeSingle();
    const p = proposal as {
      status: string;
      paid_at: string | null;
      total_cost: number | null;
    } | null;
    if (!p) continue;
    const { data: paidInvoice } = await db
      .from("invoices")
      .select("id, amount_paid, total")
      .eq("job_id", lead.job_id)
      .eq("status", "paid")
      .limit(1);
    const paid = Boolean(p.paid_at) || Boolean(paidInvoice?.length);
    const amount =
      p.total_cost != null
        ? money(Math.round(Number(p.total_cost) * 100))
        : lead.price_cents != null
          ? money(lead.price_cents)
          : "";
    const who = lead.name ?? "An ad lead";
    if ((p.status === "accepted" || paid) && !lead.accepted_notified_at) {
      await db
        .from("ad_leads")
        .update({
          status: "accepted",
          accepted_notified_at: new Date().toISOString(),
        })
        .eq("id", lead.id);
      await alertTeam(
        `ACCEPTED: ${who} accepted their ${amount} proposal${lead.address ? ` (${lead.address})` : ""}. ${paid ? "Already paid." : "Waiting on payment."}\n\n${appBase()}/jobs/${lead.job_id}`,
      );
    }
    if (paid && !lead.paid_notified_at) {
      await db
        .from("ad_leads")
        .update({ status: "paid", paid_notified_at: new Date().toISOString() })
        .eq("id", lead.id);
      await alertTeam(
        `PAID: ${who} paid ${amount}. ${lead.kind === "junk" ? "Junk removal: put them on the schedule." : lead.kind === "lights" ? "Order their lights and put them on the schedule." : "Put them on the schedule."}\n\n${appBase()}/jobs/${lead.job_id}`,
      );
    }
    if (p.status === "declined" && lead.status === "proposal_sent") {
      await db
        .from("ad_leads")
        .update({
          status: "not_interested",
          updated_at: new Date().toISOString(),
        })
        .eq("id", lead.id);
      await alertTeam(
        `DECLINED on the proposal page: ${who} (${amount}). ${appBase()}/jobs/${lead.job_id}`,
      );
    }
  }
}

/* ----------------------------------------------- reading Meta directly */

/** One lead by the id Meta's webhook sent. */
export async function handleMetaLeadId(
  leadId: string,
  pageId: string | null,
  formId?: string | null,
): Promise<AdLeadResult> {
  const pages = await leadPages(JS_ORG_ID);
  const page = pages.find((p) => p.pageId === pageId) ?? pages[0];
  if (!page)
    return { ok: false, error: "No Facebook page connected in the app." };
  const raw = await getLead(leadId, page.token);
  let formName: string | null = null;
  if (formId ?? raw.form_id) {
    const forms = await listLeadForms(page.pageId, page.token).catch(() => []);
    formName =
      forms.find((f) => f.id === (formId ?? raw.form_id))?.name ?? null;
  }
  return handleAdLead(leadFromMeta(raw, formName));
}

/** How far back the first check of a form reaches. */
const FIRST_LOOK_MS = 2 * 3600_000;

/**
 * A lead older than this when the sweep first sees it (the connection was
 * down) isn't texted a quote days late: the team gets it to call by hand.
 * AD_LEAD_MAX_AUTO_HOURS overrides.
 */
function maxAutoAgeMs(): number {
  const hours = Number(process.env.AD_LEAD_MAX_AUTO_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 3600_000;
}

/** The sweep's own health row in ad_lead_sweep: when the alarm last went. */
const HEALTH_ROW = "_alarm";
const ALARM_EVERY_MS = 6 * 3600_000;

/**
 * Lead capture is broken (Meta refused us, or no page is connected): Jordan
 * (not Jace) is texted, at most every 6 hours, with the one-minute fix.
 * Facebook leads went unanswered Dec 8-21 because nobody was told.
 */
async function alarmCaptureDown(db: Db, why: string): Promise<void> {
  const { data } = await db
    .from("ad_lead_sweep")
    .select("checked_through")
    .eq("organization_id", JS_ORG_ID)
    .eq("form_id", HEALTH_ROW)
    .maybeSingle();
  const last = (data as { checked_through: string } | null)?.checked_through;
  if (last && Date.now() - new Date(last).getTime() < ALARM_EVERY_MS) return;
  await db.from("ad_lead_sweep").upsert({
    organization_id: JS_ORG_ID,
    form_id: HEALTH_ROW,
    checked_through: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  await alertOwner(
    `FACEBOOK LEADS ARE NOT COMING IN. The app can't read your lead forms: ${why.slice(0, 160)}\n\nFix (1 minute, Jordan): open ${appBase()}/api/meta/connect, sign in, and tick every page and permission. Until then new form leads get no text.`,
  );
}

/** Capture works again: the alarm clears so the next outage alarms at once. */
async function clearCaptureAlarm(db: Db): Promise<void> {
  await db
    .from("ad_lead_sweep")
    .delete()
    .eq("organization_id", JS_ORG_ID)
    .eq("form_id", HEALTH_ROW);
}

/** Leads found late: listed for the team to call, not auto-texted. */
async function holdLateLeads(
  db: Db,
  late: AdLeadInput[],
): Promise<number> {
  const fresh: AdLeadInput[] = [];
  for (const lead of late) {
    const { data } = await db
      .from("ad_leads")
      .upsert(
        {
          organization_id: JS_ORG_ID,
          source: lead.source,
          external_id: lead.externalId,
          form_id: lead.formId ?? null,
          form_name: lead.formName ?? null,
          ad_name: lead.adName ?? null,
          campaign_name: lead.campaignName ?? null,
          submitted_at: lead.submittedAt ?? null,
          answers: lead.answers,
          name: lead.name,
          first_name: lead.firstName,
          phone: lead.phone,
          email: lead.email,
          address: lead.address,
          kind: readWants(lead).kind,
          status: "needs_human",
          error: "Came in while Facebook lead capture was down; call by hand",
          is_test: Boolean(lead.isTest),
        },
        { onConflict: "organization_id,external_id", ignoreDuplicates: true },
      )
      .select("id");
    if (data?.length) fresh.push(lead);
  }
  if (!fresh.length) return 0;
  const lines = fresh.slice(0, 15).map((l) => {
    const day = l.submittedAt
      ? new Date(l.submittedAt).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "America/New_York",
        })
      : "?";
    return `${day}: ${l.name ?? "no name"} ${l.phone ?? l.email ?? ""} (${l.formName ?? "form"})`;
  });
  await alertOwner(
    `MISSED FACEBOOK LEADS (${fresh.length}) found late, so no automatic text went out. Please call or text them:\n\n${lines.join("\n")}${fresh.length > 15 ? `\n...and ${fresh.length - 15} more in Sales > Leads` : ""}`,
  );
  return fresh.length;
}

/**
 * The every-minute safety net under Meta's webhook: each connected page's
 * forms, any answer newer than the last check. Doubles are dropped on the
 * claim in handleAdLead.
 */
export async function sweepMetaLeads(): Promise<{
  checked: number;
  found: number;
}> {
  const db = createAdminClient() as unknown as Db;
  const pages = await leadPages(JS_ORG_ID);
  let checked = 0;
  let found = 0;
  let failure: string | null = pages.length
    ? null
    : "no Facebook page is connected to the app";
  let worked = false;
  const late: AdLeadInput[] = [];
  for (const page of pages) {
    const forms = await listLeadForms(page.pageId, page.token)
      .then((list) => {
        worked = true;
        return list;
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        log.warn("ad-lead.forms-failed", { error: message });
        failure ??= message.replace(/\s+/g, " ");
        return [];
      });
    for (const form of forms.filter(
      (f) => !f.status || /active/i.test(f.status),
    )) {
      const { data: state } = await db
        .from("ad_lead_sweep")
        .select("checked_through")
        .eq("organization_id", JS_ORG_ID)
        .eq("form_id", form.id)
        .maybeSingle();
      const through = (state as { checked_through: string } | null)
        ?.checked_through;
      // A minute of overlap: a lead saved as the last check ran isn't missed.
      const since = through
        ? new Date(new Date(through).getTime() - 60_000)
        : new Date(Date.now() - FIRST_LOOK_MS);
      const startedAt = new Date();
      const leads = await listFormLeads(form.id, page.token, since).catch(
        (error) => {
          const message =
            error instanceof Error ? error.message : String(error);
          log.warn("ad-lead.leads-failed", { form: form.id, error: message });
          failure ??= message.replace(/\s+/g, " ");
          return null;
        },
      );
      checked += 1;
      if (!leads) continue;
      for (const raw of leads) {
        const lead = leadFromMeta(raw, form.name ?? null);
        const at = lead.submittedAt ? new Date(lead.submittedAt).getTime() : NaN;
        if (Number.isFinite(at) && Date.now() - at > maxAutoAgeMs()) {
          late.push(lead);
          continue;
        }
        const r = await handleAdLead(lead);
        if (!r.skipped) found += 1;
      }
      await db
        .from("ad_lead_sweep")
        .upsert({
          organization_id: JS_ORG_ID,
          form_id: form.id,
          checked_through: startedAt.toISOString(),
          updated_at: new Date().toISOString(),
        });
    }
  }
  if (late.length) found += await holdLateLeads(db, late);
  if (failure && !worked) await alarmCaptureDown(db, failure);
  else if (worked) await clearCaptureAlarm(db);
  return { checked, found };
}

/** Everything the every-minute sweep does for ad leads. Never throws. */
export async function adLeadSweep(): Promise<void> {
  const db = createAdminClient() as unknown as Db;
  await sweepMetaLeads().catch((error) =>
    log.warn("ad-lead.meta-sweep-failed", {
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  await announceOutcomes(db).catch((error) =>
    log.warn("ad-lead.outcomes-failed", {
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}

/** Is this HighLevel contact an ad lead the autopilot already has? */
export async function isAdLeadContact(contactId: string): Promise<boolean> {
  const db = createAdminClient() as unknown as Db;
  const { data } = await db
    .from("ad_leads")
    .select("id")
    .eq("organization_id", JS_ORG_ID)
    .eq("ghl_contact_id", contactId)
    .limit(1);
  return Boolean(data?.length);
}

/**
 * A HighLevel contact made by its Facebook sync (if Jordan's reconnect
 * makes it work): read like a Meta lead and closed the same way.
 */
export async function handleGhlFacebookContact(
  contactId: string,
): Promise<AdLeadResult> {
  const contact = await getContactRaw(contactId);
  if (!contact) return { ok: false, error: "No such contact." };
  const s = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : null;
  const answers: Record<string, string> = {};
  for (const f of Array.isArray(contact.customFields)
    ? (contact.customFields as Record<string, unknown>[])
    : []) {
    const value = f.value ?? f.fieldValue;
    if (
      value == null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    )
      continue;
    answers[String(f.id)] = Array.isArray(value)
      ? value.join(", ")
      : String(value);
  }
  const address = [
    s(contact.address1),
    s(contact.city),
    s(contact.state) ?? "MD",
    s(contact.postalCode),
  ]
    .filter(Boolean)
    .join(", ");
  const name =
    s(contact.contactName) ??
    ([s(contact.firstName), s(contact.lastName)].filter(Boolean).join(" ") ||
      null);
  return handleAdLead({
    source: "ghl",
    externalId: `ghl:${contactId}`,
    formName:
      s(
        (contact.attributionSource as Record<string, unknown> | undefined)
          ?.formName,
      ) ?? s(contact.source),
    name,
    firstName: s(contact.firstName),
    phone: s(contact.phone),
    email: s(contact.email),
    address: s(contact.address1) ? address : null,
    answers,
    ghlContactId: contactId,
  });
}
