"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";

import { outboundBaseUrl } from "@/lib/base-url";
import { sendOutbound } from "@/lib/email/outbound";
import {
  bookingPhotoSlot,
  currentBookingPartner,
  db,
  isDraftId,
  partnerBySlug,
  PHOTO_BUCKET,
  photoFolder,
  photosInDraft,
  SCHEDULE_COOKIE,
  sessionKeyForLogin,
  upcomingByRep,
  type BookingPartner,
} from "@/lib/data/partner-booking-data";
import { mergeTeam, nextRep, type PartnerTeam } from "@/lib/partner-team";
import { cleanBox, doorsInBox, HAIL, housesByAddress, housesInBox, type Box, type Door } from "@/lib/data/storm-map-data";
import { hailHistory, toDoorStatus, type DoorStatus, type House } from "@/lib/storm-map";
import {
  bookingLabel,
  isBookable,
  isDate,
  isEmail,
  isTime,
  mergePartnerBooking,
  referrerFor,
  toStatus,
  type BookingStatus,
  type PartnerBookingSettings,
} from "@/lib/partner-booking";

type Failed = { ok: false; message: string };

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

function fail(err: unknown): Failed {
  console.error("schedule action failed:", err);
  return { ok: false, message: "Something went wrong on our end. Please try again." };
}

/* ----------------------------------------------------------- client side */

export async function startBookingPhoto(input: { draftId: string; type: string; size: number; slug?: string }) {
  if (input.slug === "demo") return { ok: false as const, error: "Photos upload on the real page (this is the demo)." };
  try {
    return await bookingPhotoSlot(input);
  } catch (err) {
    console.error("booking photo slot failed:", err);
    return { ok: false as const, error: "Couldn't get that photo ready. Try again in a moment." };
  }
}

export async function dropBookingPhoto(input: { draftId: string; path: string }) {
  if (
    isDraftId(input.draftId) &&
    typeof input.path === "string" &&
    input.path.startsWith(`${photoFolder(input.draftId)}/`) &&
    !input.path.includes("..")
  )
    await db().storage.from(PHOTO_BUCKET).remove([input.path]).catch(() => undefined);
  return { ok: true };
}

/**
 * A client books a time. The unique index on (partner, day, time) is what
 * stops double-booking: if two people press Book on the same time at once,
 * the second insert fails and they're asked to pick another time.
 */
export async function bookPartnerTime(raw: {
  slug: string;
  draftId: string;
  date: string;
  time: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  ref?: string | null;
  test?: boolean;
  /** A field people never see; a bot fills it. */
  website?: string;
}): Promise<{ ok: true; label: string } | Failed> {
  try {
    if (clean(raw.website, 200)) return { ok: true, label: "" };
    const partner = await partnerBySlug(clean(raw.slug, 60));
    if (!partner) return { ok: false, message: "This booking page isn't set up yet." };
    const name = clean(raw.name, 120);
    const email = clean(raw.email, 200);
    const phone = clean(raw.phone, 40);
    const address = clean(raw.address, 300);
    const notes = typeof raw.notes === "string" ? raw.notes.trim().slice(0, 3000) : "";
    const digits = phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (!isDate(raw.date) || !isTime(raw.time)) return { ok: false, message: "Pick a day and time." };
    if (name.length < 2) return { ok: false, message: "Enter your name." };
    if (!isEmail(email)) return { ok: false, message: "Enter your email." };
    if (digits.length !== 10) return { ok: false, message: "Enter a 10-digit phone number." };
    if (address.length < 5) return { ok: false, message: "Enter the address." };
    if (!isBookable(partner.settings, raw.date, raw.time))
      return { ok: false, message: "That time isn't open anymore. Please pick another." };
    // The demo page shows the whole flow but saves and sends nothing.
    if (partner.id === "demo") return { ok: true, label: bookingLabel(raw.date, raw.time) };
    const ref = referrerFor(partner.settings, raw.ref);
    const photos = await photosInDraft(raw.draftId);
    // Hand it to the sales rep with the fewest upcoming inspections.
    const rep = nextRep(partner.team.reps, await upcomingByRep(partner.id));
    const { error } = await db()
      .from("partner_bookings")
      .insert({
        partner_id: partner.id,
        slot_date: raw.date,
        slot_time: raw.time,
        name,
        email,
        phone: `+1${digits}`,
        address,
        notes: notes || null,
        photos,
        ref_code: ref?.code ?? null,
        ref_name: ref?.name ?? null,
        assigned_to: rep?.id ?? null,
        is_test: Boolean(raw.test),
      });
    if (error) {
      if (error.code === "23505")
        return { ok: false, message: "Someone just booked that time. Please pick another." };
      throw error;
    }
    const label = bookingLabel(raw.date, raw.time);
    // Emails never undo a booking.
    await sendBookingEmails(partner, {
      label,
      name,
      email,
      phone: `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`,
      address,
      notes,
      photos: photos.length,
      refName: ref?.name ?? null,
      repName: rep?.name ?? null,
    }).catch((err) => console.error("booking emails failed:", err));
    return { ok: true, label };
  } catch (err) {
    return fail(err);
  }
}

async function senderOrg(): Promise<string | null> {
  // Partners have no organization of their own: send from JS's verified domain.
  const { data } = await db()
    .from("email_domains")
    .select("organization_id")
    .eq("stream", "transactional")
    .eq("status", "verified")
    .limit(1)
    .maybeSingle();
  return data?.organization_id ?? null;
}

async function sendBookingEmails(
  partner: BookingPartner,
  b: { label: string; name: string; email: string; phone: string; address: string; notes: string; photos: number; refName: string | null; repName: string | null },
) {
  const org = await senderOrg();
  if (!org) return console.error("no verified email domain for partner booking emails");
  const s = partner.settings;
  const base = ((await outboundBaseUrl()) || "https://app.jslandscapingmd.com").replace(/\/$/, "");
  if (s.notifyEmail) {
    const res = await sendOutbound({
      organizationId: org,
      to: s.notifyEmail,
      subject: `New booking: ${b.name}, ${b.label}`,
      text: [
        `${b.name} just booked a ${s.appointmentName.toLowerCase()}.`,
        "",
        `When: ${b.label}`,
        `Where: ${b.address}`,
        `Phone: ${b.phone}`,
        `Email: ${b.email}`,
        ...(b.notes ? ["", `What they want done: ${b.notes}`] : []),
        ...(b.photos ? [`Photos: ${b.photos} (on your schedule)`] : []),
        ...(b.repName ? [`Sales rep: ${b.repName}`] : []),
        ...(b.refName ? ["", `Sent by ${b.refName}`] : []),
        "",
        `Your schedule: ${base}/booking/partner`,
      ].join("\n"),
      fromName: `${partner.companyName} bookings`,
      replyTo: b.email,
    });
    if (!res.ok) console.error("partner booking email failed:", res.message);
  }
  const res = await sendOutbound({
    organizationId: org,
    to: b.email,
    toName: b.name,
    subject: `You're booked: ${s.appointmentName}, ${b.label}`,
    text: [
      `Hi ${b.name.split(" ")[0]},`,
      "",
      `You're booked with ${partner.companyName}.`,
      "",
      `${s.appointmentName}`,
      `When: ${b.label}`,
      `Where: ${b.address}`,
      "",
      s.phone
        ? `Need to change it? Call or text ${s.phone}.`
        : "Need to change it? Just reply to this email.",
      "",
      `${partner.companyName}`,
    ].join("\n"),
    fromName: partner.companyName,
    replyTo: s.notifyEmail || null,
  });
  if (!res.ok) console.error("client booking email failed:", res.message);
}

/* ---------------------------------------------------------- partner side */

const SESSION = {
  path: "/booking",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 60,
};

/** Log the partner in. A wrong try waits a second, so guessing is slow. */
export async function loginSchedulePartner(username: string, password: string): Promise<{ ok: true } | Failed> {
  try {
    const key = await sessionKeyForLogin(String(username ?? ""), String(password ?? ""));
    if (!key) {
      await new Promise((r) => setTimeout(r, 1000));
      return { ok: false, message: "That username and password don't match." };
    }
    (await cookies()).set(SCHEDULE_COOKIE, key, SESSION);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function logoutSchedulePartner(): Promise<{ ok: true }> {
  (await cookies()).delete({ name: SCHEDULE_COOKIE, path: "/booking" });
  return { ok: true };
}

async function signedIn(): Promise<BookingPartner | null> {
  return currentBookingPartner();
}

/** Move a booking along the pipeline, or cancel it (frees the time). */
export async function setBookingStatus(id: string, status: BookingStatus): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    if (toStatus(status) !== status) return { ok: false, message: "Bad status." };
    const { error } = await db()
      .from("partner_bookings")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) {
      if (error.code === "23505")
        return { ok: false, message: "Someone else has that time now, so it can't go back on." };
      throw error;
    }
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Save Settings: company name, color, contact, days and times. */
export async function saveScheduleSettings(input: {
  companyName: string;
  settings: Partial<PartnerBookingSettings>;
}): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    const companyName = clean(input.companyName, 80);
    if (companyName.length < 2) return { ok: false, message: "Enter your company name." };
    // Referrer codes aren't the partner's to change: they're how referrals get credit.
    const settings = mergePartnerBooking({ ...input.settings, referrers: partner.settings.referrers });
    if (!settings.days.length) return { ok: false, message: "Pick at least one day." };
    if (!settings.times.length) return { ok: false, message: "Add at least one start time." };
    const { error } = await db()
      .from("booking_partners")
      .update({ company_name: companyName, settings })
      .eq("id", partner.id);
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A place in storage for the partner's logo; the browser uploads straight to it. */
export async function startLogoUpload(input: { type: string; size: number }) {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false as const, error: "Log in again." };
    if (!/^image\/(jpeg|png|webp)$/.test(input.type))
      return { ok: false as const, error: "Use a PNG or JPEG logo." };
    if (!(input.size > 0) || input.size > 5 * 1024 * 1024)
      return { ok: false as const, error: "That logo is too big (5 MB max)." };
    const ext = input.type === "image/png" ? "png" : input.type === "image/webp" ? "webp" : "jpg";
    const path = `partner-logos/${partner.id}/${randomBytes(8).toString("hex")}.${ext}`;
    const { data, error } = await db().storage.from(PHOTO_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false as const, error: "Couldn't get the upload ready. Try again." };
    return { ok: true as const, path, uploadToken: data.token };
  } catch (err) {
    console.error("logo slot failed:", err);
    return { ok: false as const, error: "Couldn't get the upload ready. Try again." };
  }
}

export async function saveLogo(path: string): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    if (!path.startsWith(`partner-logos/${partner.id}/`) || path.includes(".."))
      return { ok: false, message: "That upload didn't work. Try again." };
    const { error } = await db().from("booking_partners").update({ logo_path: path }).eq("id", partner.id);
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Save the whole Team section (roles, reps, applicants). */
export async function saveTeam(team: PartnerTeam): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    const { error } = await db().from("booking_partners").update({ team: mergeTeam(team) }).eq("id", partner.id);
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Give a booking to a sales rep (or nobody). */
export async function assignBooking(id: string, repId: string | null): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    if (repId && !partner.team.reps.some((r) => r.id === repId)) return { ok: false, message: "That rep isn't on your team." };
    const { error } = await db()
      .from("partner_bookings")
      .update({ assigned_to: repId, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("partner_id", partner.id);
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/* ------------------------------------------------------------- storm map */

/**
 * The houses in the map's view, each with its hail history and what the
 * roofer has logged there. The sample page (demo) shows real county houses
 * and hail but no owner names, and nothing it logs is saved.
 */
export async function loadStormHouses(input: { box: Box; demo?: boolean }): Promise<
  { ok: true; houses: (House & { hail: { date: string; mm: number }[] })[]; doors: Door[] } | Failed
> {
  try {
    const box = cleanBox(input.box);
    if (!box) return { ok: false, message: "Zoom in closer to see the houses." };
    const partner = input.demo ? null : await signedIn();
    if (!input.demo && !partner) return { ok: false, message: "Log in again." };
    const [houses, doors] = await Promise.all([housesInBox(box), partner ? doorsInBox(partner.id, box) : Promise.resolve([])]);
    return {
      ok: true,
      houses: houses.map((h) => ({ ...h, owner: partner ? h.owner : null, hail: hailHistory(HAIL, h.lat, h.lng) })),
      doors,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveDoor(input: {
  key: string;
  address: string;
  lat: number;
  lng: number;
  status: DoorStatus;
  note: string;
}): Promise<{ ok: true } | Failed> {
  try {
    const partner = await signedIn();
    if (!partner) return { ok: false, message: "Log in again." };
    const key = clean(input.key, 200);
    if (!key || !Number.isFinite(input.lat) || !Number.isFinite(input.lng)) return { ok: false, message: "Bad house." };
    if (toDoorStatus(input.status) !== input.status) return { ok: false, message: "Bad status." };
    const { error } = await db()
      .from("partner_doors")
      .upsert(
        {
          partner_id: partner.id,
          parcel_key: key,
          address: clean(input.address, 200),
          lat: input.lat,
          lng: input.lng,
          status: input.status,
          note: typeof input.note === "string" ? input.note.trim().slice(0, 1000) : "",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "partner_id,parcel_key" },
      );
    if (error) throw error;
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Find a Harford house by typed address, with its hail history. */
export async function searchStormAddress(input: { q: string; demo?: boolean }): Promise<
  { ok: true; houses: (House & { hail: { date: string; mm: number }[] })[] } | Failed
> {
  try {
    const partner = input.demo ? null : await signedIn();
    if (!input.demo && !partner) return { ok: false, message: "Log in again." };
    const houses = await housesByAddress(clean(input.q, 120));
    return { ok: true, houses: houses.map((h) => ({ ...h, owner: partner ? h.owner : null, hail: hailHistory(HAIL, h.lat, h.lng) })) };
  } catch (err) {
    return fail(err);
  }
}
