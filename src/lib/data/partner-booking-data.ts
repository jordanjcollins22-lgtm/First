import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  easternToday,
  mergePartnerBooking,
  toStatus,
  type BookingStatus,
  type PartnerBookingSettings,
} from "@/lib/partner-booking";
import { DEFAULT_ROLES, mergeTeam, REP_COLORS, type PartnerTeam } from "@/lib/partner-team";

/**
 * Reads and writes for partner booking pages (/booking). Server only, and
 * not server actions, so none of these can be called from a browser.
 * The tables aren't in the generated types yet, hence the untyped client.
 */
export const db = () => createAdminClient() as unknown as SupabaseClient;

export const PHOTO_BUCKET = "canvas-images";
export const MAX_BOOKING_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const DRAFT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isDraftId = (id: unknown): id is string =>
  typeof id === "string" && DRAFT_ID.test(id);
export const photoFolder = (draftId: string) => `partner-bookings/${draftId}`;

export interface BookingPartner {
  id: string;
  slug: string;
  username: string;
  companyName: string;
  logoPath: string | null;
  logoUrl: string | null;
  settings: PartnerBookingSettings;
  team: PartnerTeam;
}

export interface PartnerBooking {
  id: string;
  date: string;
  time: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  photos: string[];
  photoUrls: string[];
  refCode: string | null;
  refName: string | null;
  status: BookingStatus;
  /** The sales rep's id (Team), or null. */
  assignedTo: string | null;
  isTest: boolean;
  createdAt: string;
}

const PARTNER_COLS = "id, slug, username, company_name, logo_path, settings, team";

/** A day's worth of signed links: the bucket may be private. */
async function signed(paths: string[], seconds = 60 * 60 * 24): Promise<string[]> {
  if (!paths.length) return [];
  const { data } = await db().storage.from(PHOTO_BUCKET).createSignedUrls(paths, seconds);
  return (data ?? []).map((d) => d.signedUrl ?? "").filter(Boolean);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function toPartner(row: any): Promise<BookingPartner> {
  const logoPath = typeof row.logo_path === "string" ? row.logo_path : null;
  return {
    id: row.id,
    slug: row.slug,
    username: row.username,
    companyName: row.company_name,
    logoPath,
    // A path starting with "/" is a file in the app's public folder.
    logoUrl: logoPath ? (logoPath.startsWith("/") ? logoPath : ((await signed([logoPath]))[0] ?? null)) : null,
    settings: mergePartnerBooking(row.settings),
    team: mergeTeam(row.team),
  };
}

/**
 * /booking/demo: a made-up roofing company, so the page can be shown before
 * any real partner is set up. Nothing about it touches the database.
 */
export const DEMO_SLUG = "demo";
export function demoPartner(): BookingPartner {
  return {
    id: "demo",
    slug: DEMO_SLUG,
    username: "demo",
    companyName: "Signature Restoration Solutions",
    logoPath: "/partners/srs-logo.png",
    logoUrl: "/partners/srs-logo.png",
    settings: mergePartnerBooking({ phone: "(443) 419-4044", brandColor: "#a90707", website: "https://www.srsremodeling.com" }),
    team: mergeTeam({
      roles: DEFAULT_ROLES.map((r) =>
        r.id === "owner" ? { ...r, people: ["Owner"] } : r.id === "sales" ? { ...r, people: ["Chris (sample rep)", "Dana (sample rep)"] } : r,
      ),
      reps: [
        { id: "rep-a", name: "Chris (sample rep)", phone: "(410) 555-0110", color: REP_COLORS[0] },
        { id: "rep-b", name: "Dana (sample rep)", phone: "(410) 555-0120", color: REP_COLORS[1] },
      ],
      applicants: [
        { id: "ap1", name: "Sample Applicant 1", phone: "(410) 555-0131", role: "Roofing technician", stage: "Applied", notes: "From Indeed", addedAt: "2026-12-17" },
        { id: "ap2", name: "Sample Applicant 2", phone: "(410) 555-0132", role: "Roofing technician", stage: "Interview", notes: "2 yrs shingle experience", addedAt: "2026-12-15" },
        { id: "ap3", name: "Sample Applicant 3", phone: "(410) 555-0133", role: "Sales rep", stage: "Called", notes: "", addedAt: "2026-12-16" },
      ],
    }),
  };
}

/** Sample bookings for the demo schedule (made-up people). */
export function demoBookings(today: string): PartnerBooking[] {
  const day = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const base = { photos: [], photoUrls: [], isTest: false, createdAt: "", assignedTo: null as string | null };
  return [
    { ...base, id: "d1", date: day(1), time: "10:00", name: "Mary Sample", email: "mary@example.com", phone: "+14105550123", address: "12 Main St, Bel Air, MD 21014", notes: "Shingles blew off in the last storm, small leak over the kitchen.", refCode: "js", refName: "JS Landscaping", status: "confirmed", assignedTo: "rep-a" },
    { ...base, id: "d2", date: day(1), time: "12:00", name: "Tom Example", email: "tom@example.com", phone: "+14105550199", address: "4 Oak Ct, Abingdon, MD 21009", notes: "Roof is 22 years old, want a quote to replace.", refCode: null, refName: null, status: "booked", assignedTo: "rep-b" },
    { ...base, id: "d3", date: day(3), time: "14:00", name: "Linda Demo", email: "linda@example.com", phone: "+14105550142", address: "88 Ridge Rd, Fallston, MD 21047", notes: "Insurance claim for hail damage.", refCode: null, refName: null, status: "booked", assignedTo: "rep-a" },
    { ...base, id: "d4", date: day(6), time: "10:00", name: "Pat Sample", email: "pat@example.com", phone: "+14105550155", address: "301 Pine Ln, Havre de Grace, MD 21078", notes: "Gutters + a few missing shingles.", refCode: "js", refName: "JS Landscaping", status: "booked" },
    { ...base, id: "d5", date: day(-2), time: "12:00", name: "Sam Example", email: "sam@example.com", phone: "+14105550166", address: "9 Elm St, Aberdeen, MD 21001", notes: "Leak around chimney.", refCode: null, refName: null, status: "sold", assignedTo: "rep-b" },
    { ...base, id: "d6", date: day(-3), time: "10:00", name: "Jo Sample", email: "jo@example.com", phone: "+14105550177", address: "17 Bond St, Bel Air, MD 21014", notes: "Full replacement quote.", refCode: "js", refName: "JS Landscaping", status: "estimate_sent", assignedTo: "rep-a" },
    { ...base, id: "d7", date: day(-5), time: "14:00", name: "Lee Example", email: "lee@example.com", phone: "+14105550188", address: "5 Main St, Edgewood, MD 21040", notes: "Storm damage, insurance.", refCode: null, refName: null, status: "inspected", assignedTo: "rep-b" },
  ];
}

export async function partnerBySlug(slug: string): Promise<BookingPartner | null> {
  if (slug === DEMO_SLUG) return demoPartner();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const { data } = await db()
    .from("booking_partners")
    .select(PARTNER_COLS)
    .eq("slug", slug)
    .maybeSingle();
  return data ? toPartner(data) : null;
}

/**
 * The partner signed in on this browser. The session key lives only in an
 * httpOnly cookie set at /booking/login, never in a link.
 */
export const SCHEDULE_COOKIE = "schedule_partner_session";

export async function currentBookingPartner(): Promise<BookingPartner | null> {
  const key = (await cookies()).get(SCHEDULE_COOKIE)?.value;
  if (!key || key.length < 20) return null;
  const { data } = await db()
    .from("booking_partners")
    .select(PARTNER_COLS)
    .eq("session_key", key)
    .maybeSingle();
  return data ? toPartner(data) : null;
}

/** scrypt "salt:hash" (hex), checked in constant time. */
export function passwordMatches(password: string, stored: string | null): boolean {
  if (!stored || !password) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const want = Buffer.from(hash, "hex");
  const got = scryptSync(password, Buffer.from(salt, "hex"), want.length);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The session key, when the username and password are right. */
export async function sessionKeyForLogin(username: string, password: string): Promise<string | null> {
  const name = username.trim().toLowerCase();
  if (!name || name.length > 60) return null;
  const { data } = await db()
    .from("booking_partners")
    .select("session_key, password_hash")
    .eq("username", name)
    .maybeSingle();
  return data && passwordMatches(password, data.password_hash) ? data.session_key : null;
}

/** Live bookings' times from today on: "YYYY-MM-DD HH:MM". */
/** Upcoming live bookings per rep, for handing out the next one. */
export async function upcomingByRep(partnerId: string): Promise<Record<string, number>> {
  const { data } = await db()
    .from("partner_bookings")
    .select("assigned_to")
    .eq("partner_id", partnerId)
    .in("status", ["booked", "confirmed"])
    .gte("slot_date", easternToday())
    .not("assigned_to", "is", null);
  const out: Record<string, number> = {};
  for (const r of data ?? []) out[r.assigned_to] = (out[r.assigned_to] ?? 0) + 1;
  return out;
}

export async function takenSlots(partnerId: string): Promise<string[]> {
  if (partnerId === "demo") return [];
  const { data } = await db()
    .from("partner_bookings")
    .select("slot_date, slot_time")
    .eq("partner_id", partnerId)
    .neq("status", "cancelled")
    .gte("slot_date", easternToday());
  return (data ?? []).map((r) => `${r.slot_date} ${r.slot_time}`);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toBooking(row: any): Omit<PartnerBooking, "photoUrls"> {
  return {
    id: row.id,
    date: row.slot_date,
    time: row.slot_time,
    name: row.name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    notes: row.notes ?? "",
    photos: Array.isArray(row.photos) ? row.photos.filter((p: unknown) => typeof p === "string") : [],
    refCode: row.ref_code ?? null,
    refName: row.ref_name ?? null,
    status: toStatus(row.status),
    assignedTo: typeof row.assigned_to === "string" ? row.assigned_to : null,
    isTest: Boolean(row.is_test),
    createdAt: row.created_at,
  };
}

/** Every booking from `from` on (default: 45 days ago), soonest first, with photo links. */
export async function bookingsFor(partnerId: string, from?: string): Promise<PartnerBooking[]> {
  const since = from ?? new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
  const { data } = await db()
    .from("partner_bookings")
    .select("*")
    .eq("partner_id", partnerId)
    .gte("slot_date", since)
    .order("slot_date", { ascending: true })
    .order("slot_time", { ascending: true })
    .limit(500);
  const rows = (data ?? []).map(toBooking);
  return Promise.all(rows.map(async (b) => ({ ...b, photoUrls: await signed(b.photos) })));
}

/** How many bookings came through each referrer code, all time (not cancelled). */
export async function referralCounts(partnerId: string): Promise<Record<string, number>> {
  const { data } = await db()
    .from("partner_bookings")
    .select("ref_code")
    .eq("partner_id", partnerId)
    .neq("status", "cancelled")
    .eq("is_test", false)
    .not("ref_code", "is", null);
  const out: Record<string, number> = {};
  for (const r of data ?? []) out[r.ref_code] = (out[r.ref_code] ?? 0) + 1;
  return out;
}

/** A place in storage for one photo; the phone uploads to it straight. */
export async function bookingPhotoSlot(input: {
  draftId: string;
  type: string;
  size: number;
}): Promise<{ ok: true; path: string; uploadToken: string } | { ok: false; error: string }> {
  if (!isDraftId(input.draftId)) return { ok: false, error: "Reload the page and try again." };
  if (!/^image\/(jpeg|png|webp)$/.test(input.type))
    return { ok: false, error: "That isn't a photo we can open. Try a JPEG or PNG." };
  if (!(input.size > 0) || input.size > MAX_PHOTO_BYTES)
    return { ok: false, error: "That photo is too big. Try a smaller one." };
  const ext = input.type === "image/png" ? "png" : input.type === "image/webp" ? "webp" : "jpg";
  const path = `${photoFolder(input.draftId)}/${randomUUID()}.${ext}`;
  const { data, error } = await db().storage.from(PHOTO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't get that photo ready. Try again in a moment." };
  return { ok: true, path, uploadToken: data.token };
}

/** The photos actually uploaded for this form (the client can't make up paths). */
export async function photosInDraft(draftId: string): Promise<string[]> {
  if (!isDraftId(draftId)) return [];
  const { data } = await db().storage.from(PHOTO_BUCKET).list(photoFolder(draftId), { limit: 50 });
  return (data ?? [])
    .filter((f) => /\.(jpg|png|webp)$/.test(f.name))
    .map((f) => `${photoFolder(draftId)}/${f.name}`)
    .slice(0, MAX_BOOKING_PHOTOS);
}
