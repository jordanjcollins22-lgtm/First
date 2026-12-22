import { randomBytes, randomInt, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";

import { env, isAnthropicConfigured } from "@/lib/env";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupAddress } from "@/lib/mapbox-geocoding";
import { insideHarford } from "@/lib/harford-shape";
import {
  insideServiceArea,
  milesFromBelAir,
  SERVICE_RADIUS_MILES,
} from "@/lib/service-area";
import { last10Digits } from "@/lib/sms";
import { upsertLeadContact } from "@/lib/ghl/client";
import { firstNameOf, streetOfAddress, townOf } from "@/lib/ad-leads";
import {
  JS_ORG_ID,
  alertTeam,
  appBase,
  channels,
  deliver,
  knownBefore,
  note,
  type SendResult,
} from "@/lib/data/ad-lead-autopilot";
import {
  junkBrief,
  junkHoldingMessage,
  junkProposalMessage,
  junkSystemPrompt,
  needsHandPrice,
  priceJunk,
  readJunkReading,
  type JunkOutgoing,
  type JunkPrice,
  type JunkReading,
} from "@/lib/junk-removal";

/**
 * JS Junk Removal's booking funnel, start to finish (Jordan, Dec 1):
 * name, phone, email, address, what they want gone and photos -> photos
 * read for the load size -> proposal built with their photos -> text +
 * email with the link -> Jordan and Jace told.
 *
 * The proposal and its text go out on their own (JUNK_AUTOSEND=false holds
 * them for a YES by text instead, the same YES / NO as lead quotes).
 *
 * The lead is an ad_leads row (source 'junk', kind 'junk'), so it shows in
 * Sales > Leads and the every-minute sweep announces acceptance and payment.
 */

type Db = SupabaseClient;

/** Their photos, in the public site-photo bucket, one folder per form. */
export const JUNK_BUCKET = "canvas-images";
export const MAX_JUNK_PHOTOS = 10;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const ACCOUNT_MANAGER_ID = "a58c4284-2f44-499f-90a7-2638ccdf1e46";
const DRAFT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function autosendOn(): boolean {
  // Jordan, Dec 20: prices that pass the price rules go out with no
  // approval. JUNK_AUTOSEND=false holds them for a YES again.
  return process.env.JUNK_AUTOSEND !== "false";
}

export const isDraftId = (id: string) => DRAFT_ID.test(id);
const folderOf = (draftId: string) => `junk/${draftId}`;

async function photosIn(db: Db, draftId: string): Promise<string[]> {
  const { data } = await db.storage
    .from(JUNK_BUCKET)
    .list(folderOf(draftId), { limit: 50 });
  return (data ?? [])
    .filter((f) => /\.(jpg|png|webp)$/.test(f.name))
    .map((f) => `${folderOf(draftId)}/${f.name}`);
}

/** A place for one photo, which the phone uploads to straight. */
export async function junkPhotoSlot(input: {
  draftId: string;
  type: string;
  size: number;
}): Promise<
  { ok: true; path: string; uploadToken: string } | { ok: false; error: string }
> {
  if (!isDraftId(input.draftId))
    return { ok: false, error: "Reload the page and try again." };
  if (!/^image\/(jpeg|png|webp)$/.test(input.type))
    return {
      ok: false,
      error: "That isn't a photo we can open. Try a JPEG or PNG.",
    };
  if (!(input.size > 0) || input.size > MAX_PHOTO_BYTES)
    return { ok: false, error: "That photo is too big. Try a smaller one." };
  const db = createAdminClient() as unknown as Db;
  if ((await photosIn(db, input.draftId)).length >= MAX_JUNK_PHOTOS)
    return {
      ok: false,
      error: `${MAX_JUNK_PHOTOS} photos is plenty. Remove one to add another.`,
    };
  const ext =
    input.type === "image/png"
      ? "png"
      : input.type === "image/webp"
        ? "webp"
        : "jpg";
  const path = `${folderOf(input.draftId)}/${randomUUID()}.${ext}`;
  const { data, error } = await db.storage
    .from(JUNK_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    log.error("junk.photo_slot_failed", { error: error?.message });
    return {
      ok: false,
      error: "Couldn't get that photo ready to send. Try again in a moment.",
    };
  }
  return { ok: true, path, uploadToken: data.token };
}

export async function removeJunkPhoto(input: {
  draftId: string;
  path: string;
}): Promise<void> {
  if (
    !isDraftId(input.draftId) ||
    !input.path.startsWith(`${folderOf(input.draftId)}/`) ||
    input.path.includes("..")
  )
    return;
  const db = createAdminClient() as unknown as Db;
  await db.storage.from(JUNK_BUCKET).remove([input.path]);
}

/* ------------------------------------------------------ reading photos */

async function readPhotos(
  db: Db,
  what: string,
  paths: string[],
): Promise<JunkReading | null> {
  if (!isAnthropicConfigured) return null;
  const images: Anthropic.ImageBlockParam[] = [];
  for (const path of paths.slice(0, 6)) {
    const { data: file } = await db.storage.from(JUNK_BUCKET).download(path);
    if (!file) continue;
    const type = path.endsWith(".png")
      ? "image/png"
      : path.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";
    images.push({
      type: "image",
      source: {
        type: "base64",
        media_type: type,
        data: Buffer.from(await file.arrayBuffer()).toString("base64"),
      },
    });
  }
  if (!images.length) return null;
  const client = new Anthropic({ apiKey: env.anthropicApiKey });
  const response = await client.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 2000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    system: junkSystemPrompt(),
    messages: [
      {
        role: "user",
        content: [
          ...images,
          { type: "text", text: junkBrief(what, images.length) },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") return null;
  return readJunkReading(
    response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n"),
  );
}

/* ------------------------------------------------------------ records */

export interface JunkRequestInput {
  draftId: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  what: string;
  isTest?: boolean;
}

export type JunkResult =
  | {
      ok: true;
      status:
        | "proposal_sent"
        | "awaiting_ok"
        | "needs_human"
        | "declined_area"
        | "duplicate";
      link?: string;
    }
  | { ok: false; error: string };

async function findOrMakeCustomer(
  db: Db,
  input: JunkRequestInput,
  contactId: string | null,
): Promise<string> {
  const digits = last10Digits(input.phone);
  if (digits.length === 10) {
    const { data } = await db
      .from("customers")
      .select("id, phone")
      .eq("organization_id", JS_ORG_ID)
      .ilike("phone", `%${digits.slice(-4)}%`);
    const hit = ((data ?? []) as { id: string; phone: string | null }[]).find(
      (c) => c.phone && last10Digits(c.phone) === digits,
    );
    if (hit) return hit.id;
  }
  const { data: byEmail } = await db
    .from("customers")
    .select("id")
    .eq("organization_id", JS_ORG_ID)
    .ilike("email", input.email)
    .limit(1);
  if (byEmail?.[0]) return (byEmail[0] as { id: string }).id;
  const { data, error } = await db
    .from("customers")
    .insert({
      organization_id: JS_ORG_ID,
      name: input.name,
      phone: input.phone,
      email: input.email,
      source: "junk-removal",
      tags: ["junk-removal"],
      notes: `JS Junk Removal booking: ${input.what.slice(0, 500)}`,
      contact_type: "client",
      account_manager_id: ACCOUNT_MANAGER_ID,
      ghl_contact_id: contactId,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Client not saved: ${error?.message}`);
  return (data as { id: string }).id;
}

async function makeJob(
  db: Db,
  customerId: string,
  input: JunkRequestInput,
  place: { address: string; lat: number; lng: number },
): Promise<string> {
  const street = streetOfAddress(place.address);
  const { data: props } = await db
    .from("properties")
    .select("id, address")
    .eq("customer_id", customerId);
  let propertyId =
    ((props ?? []) as { id: string; address: string | null }[]).find(
      (p) =>
        p.address &&
        streetOfAddress(p.address).toLowerCase() === street.toLowerCase(),
    )?.id ?? null;
  if (!propertyId) {
    const { data, error } = await db
      .from("properties")
      .insert({
        customer_id: customerId,
        address: place.address,
        lat: place.lat,
        lng: place.lng,
      })
      .select("id")
      .single();
    if (error || !data)
      throw new Error(`Property not saved: ${error?.message}`);
    propertyId = (data as { id: string }).id;
  }
  const town = townOf(place.address);
  const { data: job, error } = await db
    .from("jobs")
    .insert({
      property_id: propertyId,
      name: `Junk removal - ${street}${town ? `, ${town}` : ""}`,
      status: "quoted",
      evaluation_mode: "in_person",
      evaluation_status: "completed",
      client_notes: `JS Junk Removal booking: ${input.what.slice(0, 1500)}. Phone ${input.phone}, email ${input.email}.`,
      is_test: Boolean(input.isTest),
    })
    .select("id")
    .single();
  if (error || !job) throw new Error(`Job not saved: ${error?.message}`);
  return (job as { id: string }).id;
}

async function makeProposal(
  db: Db,
  jobId: string,
  price: JunkPrice,
  photos: string[],
  reading: JunkReading,
): Promise<string> {
  const now = new Date();
  const token = randomUUID().replace(/-/g, "");
  const validDays = 14;
  const snapshot = [
    {
      color: "#0f766e",
      lines: [],
      points: [],
      shapes: [],
      zoneId: "junk",
      zoneName: "Junk removal",
      scopeText: price.scopeText,
      photoPaths: photos,
      priceCents: price.totalCents,
      partnerName: null,
      performedBy: "own",
      priceDerived: false,
      serviceLabel: "Junk removal",
    },
  ];
  const { error } = await db.from("job_proposals").insert({
    job_id: jobId,
    organization_id: JS_ORG_ID,
    token,
    status: "sent",
    total_cost: price.totalCents / 100,
    scope_snapshot: snapshot,
    generated_at: now.toISOString(),
    approved_at: now.toISOString(),
    sent_at: now.toISOString(),
    expires_at: new Date(now.getTime() + validDays * 86_400_000).toISOString(),
    valid_days: validDays,
    options: {
      digitalEstimate: true,
      junk: true,
      brand: "junk",
      junkReading: reading,
      junkBasis: price.basis,
    },
  });
  if (error) throw new Error(`Proposal not saved: ${error.message}`);
  return token;
}

/** The message waits for a YES (or NO) from Jordan or Jace by text. Returns the code. */
async function holdForYes(
  db: Db,
  input: {
    contactId: string;
    name: string;
    phone: string;
    address: string;
    what: string;
    priceCents: number;
    draft: string;
  },
): Promise<string> {
  const code = String(randomInt(1000, 10000));
  const now = new Date().toISOString();
  const { error } = await db.from("lead_quotes").insert({
    organization_id: JS_ORG_ID,
    ghl_contact_id: input.contactId,
    token: randomBytes(18).toString("base64url"),
    code,
    contact_name: input.name,
    phone: input.phone,
    address: input.address,
    source: "junk removal",
    lead_message: input.what.slice(0, 4000),
    work_summary: "Junk removal proposal",
    price_cents: input.priceCents,
    draft: input.draft,
    approver_texted_at: now,
    updated_at: now,
  });
  if (error)
    throw new Error(`Couldn't hold the message for a YES: ${error.message}`);
  return code;
}

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/* ----------------------------------------------------------- one form */

export async function handleJunkRequest(
  input: JunkRequestInput,
): Promise<JunkResult> {
  if (!isDraftId(input.draftId))
    return { ok: false, error: "Reload the page and try again." };
  const db = createAdminClient() as unknown as Db;
  const photos = await photosIn(db, input.draftId);
  if (!photos.length)
    return {
      ok: false,
      error: "Add at least one photo of what you want removed.",
    };

  const firstName = firstNameOf(input.name);
  const { data: claimed, error: claimError } = await db
    .from("ad_leads")
    .upsert(
      {
        organization_id: JS_ORG_ID,
        source: "junk",
        external_id: `junk:${input.draftId}`,
        form_name: "JS Junk Removal booking",
        submitted_at: new Date().toISOString(),
        answers: { what: input.what, photos: photos.join(" ") },
        name: input.name,
        first_name: firstName,
        phone: input.phone,
        email: input.email,
        address: input.address,
        kind: "junk",
        wants: ["junk removal"],
        is_test: Boolean(input.isTest),
      },
      { onConflict: "organization_id,external_id", ignoreDuplicates: true },
    )
    .select("id");
  if (claimError)
    return {
      ok: false,
      error: "Something went wrong saving that. Please try again.",
    };
  const id = (claimed?.[0] as { id: string } | undefined)?.id;
  if (!id) return { ok: true, status: "duplicate" };

  const test = Boolean(input.isTest);
  const tag = test ? " (TEST)" : "";
  let contactId: string | null = null;
  try {
    // HighLevel: the one sender (Jordan Nov 28). A test sends nothing to anyone.
    let isNew = true;
    if (!test) {
      const [first, ...rest] = input.name.trim().split(/\s+/);
      contactId = await upsertLeadContact({
        firstName: first ?? null,
        lastName: rest.join(" ") || null,
        email: input.email,
        phone: input.phone,
        address1: streetOfAddress(input.address),
        city: townOf(input.address),
        postalCode: input.address.match(/\b2\d{4}\b/)?.[0] ?? null,
        source: "JS Junk Removal booking",
        tags: ["junk-removal"],
      });
      isNew = !(await knownBefore(contactId));
      await note(db, id, { ghl_contact_id: contactId });
    }
    const send = async (msg: JunkOutgoing): Promise<SendResult> =>
      contactId
        ? deliver(contactId, msg, true)
        : { sms: false, email: false, smsError: "test" };
    const base = { firstName, isNew };

    const found = await lookupAddress(input.address, undefined, {
      autocomplete: false,
    });
    const place = found.ok ? found.suggestions[0] : undefined;
    if (!place) throw new Error(`Couldn't find the address "${input.address}"`);
    const address = place.fullAddress.replace(/, United States$/, "");
    const inHarford = insideHarford(place.lat, place.lng);
    await note(db, id, {
      address,
      lat: place.lat,
      lng: place.lng,
      in_harford: inHarford,
    });

    // We work outside Harford too (Jordan, Dec 8). Junk is priced from the
    // photos, so anywhere in our area goes through as normal; past the
    // radius Jace decides instead of the code saying no.
    if (!insideServiceArea(place.lat, place.lng)) {
      const miles = Math.round(milesFromBelAir(place.lat, place.lng));
      const sent = await send(junkHoldingMessage(base));
      await note(
        db,
        id,
        { status: "needs_human", sms_sent: sent.sms, email_sent: sent.email },
        `About ${miles} miles from Bel Air: Jace decides`,
      );
      if (!test)
        await alertTeam(
          `JUNK REMOVAL lead far away: ${input.name}, ${address}, ${input.phone}, about ${miles} miles from Bel Air (past our usual ${SERVICE_RADIUS_MILES}). They want: ${input.what.slice(0, 200)}. I told them their price is coming shortly (by ${channels(sent)}). Decide whether to take it and price it by hand.`,
        );
      return { ok: true, status: "needs_human" };
    }

    let reading: JunkReading | null = null;
    let aiError: string | null = null;
    try {
      reading = await readPhotos(db, input.what, photos);
    } catch (error) {
      aiError = error instanceof Error ? error.message : String(error);
      log.warn("junk.read-failed", { error: aiError });
    }
    const why = needsHandPrice(reading) ?? null;

    const customerId = await findOrMakeCustomer(db, input, contactId);
    const jobId = await makeJob(db, customerId, input, {
      address,
      lat: place.lat,
      lng: place.lng,
    });
    await note(db, id, { customer_id: customerId, job_id: jobId });
    const jobLink = `${appBase()}/jobs/${jobId}`;
    const photoLinks = photos
      .slice(0, 3)
      .map(
        (p) =>
          `${env.supabaseUrl}/storage/v1/object/public/${JUNK_BUCKET}/${p}`,
      )
      .join("\n");

    if (why || !reading) {
      const reason = aiError
        ? `The photo reader is down (${aiError.slice(0, 80)}).`
        : (why ?? "The photos couldn't be read.");
      const sent = await send(junkHoldingMessage(base));
      await note(
        db,
        id,
        { status: "needs_human", sms_sent: sent.sms, email_sent: sent.email },
        reason,
      );
      if (!test)
        await alertTeam(
          `JUNK REMOVAL lead needs a hand price: ${input.name}, ${address}, ${input.phone}.\n\nThey want: ${input.what.slice(0, 300)}\n\n${reason} I told them their price is coming shortly (by ${channels(sent)}).\n\nPhotos:\n${photoLinks}\n\nJob: ${jobLink}`,
        );
      return { ok: true, status: "needs_human" };
    }

    const price = priceJunk(reading);
    const token = await makeProposal(db, jobId, price, photos, reading);
    const link = `${appBase()}/proposal/${token}`;
    await note(
      db,
      id,
      {
        proposal_token: token,
        price_cents: price.totalCents,
        price_basis: price.basis,
      },
      `Proposal built: ${money(price.totalCents)} (${price.basis})`,
    );
    const msg = junkProposalMessage({ ...base, link });
    const facts = `${price.basis}. Crew ${price.crewHours} hr at $190 + dump about ${money(price.dumpCents)} = ${money(price.costCents)}.${reading.access ? ` Access: ${reading.access}.` : ""}`;

    if (test) {
      await note(db, id, { status: "proposal_sent" }, "Test: nothing sent");
      return { ok: true, status: "proposal_sent", link };
    }

    if (autosendOn() && contactId) {
      const sent = await send(msg);
      await note(
        db,
        id,
        {
          status: "proposal_sent",
          sms_sent: sent.sms,
          email_sent: sent.email,
          first_message: msg.text,
        },
        `Proposal sent by ${channels(sent)}`,
      );
      await alertTeam(
        `NEW JUNK REMOVAL lead: ${input.name}, ${address}.\n\nWants: ${input.what.slice(0, 200)}\n\nProposal ${money(price.totalCents)} sent by ${channels(sent)}. ${facts}\n\nReview: ${link}?preview=1`,
      );
      return { ok: true, status: "proposal_sent", link };
    }

    // Prices not OK'd yet: the proposal is built, the message waits for a YES.
    const code = await holdForYes(db, {
      contactId: contactId!,
      name: input.name,
      phone: input.phone,
      address,
      what: input.what,
      priceCents: price.totalCents,
      draft: msg.text,
    });
    await note(
      db,
      id,
      { status: "proposal_sent", first_message: msg.text },
      `Waiting for YES ${code}`,
    );
    await alertTeam(
      `NEW JUNK REMOVAL lead: ${input.name}, ${address}.\n\nWants: ${input.what.slice(0, 200)}\n\nProposal ${money(price.totalCents)} is built. ${facts}\n\nCheck it: ${link}?preview=1\n\nReply YES ${code} to text them the link, or NO ${code} to skip.`,
    );
    return { ok: true, status: "awaiting_ok" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("junk.failed", error);
    await note(
      db,
      id,
      { status: "failed", error: message.slice(0, 500) },
      `Failed: ${message.slice(0, 200)}`,
    );
    if (!test)
      await alertTeam(
        `JUNK REMOVAL lead needs you${tag}: ${input.name} (${input.phone}, ${input.email}) at ${input.address} wants: ${input.what.slice(0, 200)}. The autopilot stopped: ${message.slice(0, 160)}. Please reply to them by hand.`,
      );
    // They still get a thank-you: the team has it.
    return { ok: true, status: "needs_human" };
  }
}
