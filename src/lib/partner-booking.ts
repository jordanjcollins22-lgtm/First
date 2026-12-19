import {
  addDays,
  dayLabel,
  easternToday,
  timeLabel,
  weekday,
} from "@/lib/detail-quotes";

/**
 * Jordan 2026-12-18: a booking page for a partner company (the roofer first).
 * Clients pick an open time, type their name, email, phone, address, what they
 * want done and photos, and the job shows up on the partner's schedule. One
 * client per start time: the database refuses a second booking for the same
 * time (unique index), so two clients can never land on the same slot.
 *
 * The same page is also an affiliate link: /booking/<slug>?ref=<code> books
 * the same way but marks the booking as sent by whoever owns that code.
 * Times are Eastern (Maryland).
 */

export interface Referrer {
  /** In the link: ?ref=<code>. Lowercase letters, numbers and dashes. */
  code: string;
  /** Shown to the partner on the booking: "Sent by JS Landscaping". */
  name: string;
}

export interface PartnerBookingSettings {
  /** Days of the week they take appointments, 0 = Sunday. */
  days: number[];
  /** Start times, "HH:MM" 24-hour. One client per time. */
  times: string[];
  /** How far ahead a client can book, in days. */
  daysAhead: number;
  /** Single days they're off: "YYYY-MM-DD". */
  blockedDates: string[];
  /** What a client is booking, e.g. "Free roof inspection". */
  appointmentName: string;
  /** About how long each visit takes, shown to the client. */
  minutes: number;
  /** Who gets an email the moment someone books. */
  notifyEmail: string;
  /** Shown on the page and the client's confirmation. */
  phone: string;
  /** Their website, linked on the booking page. */
  website: string;
  /** Header color. */
  brandColor: string;
  /** Codes for affiliate links. */
  referrers: Referrer[];
}

export const DEFAULT_PARTNER_BOOKING: PartnerBookingSettings = {
  // Jordan's call with the roofer (Dec 8): 2-3 free estimates every other
  // day, any time after 10 AM. The roofer changes these in Settings.
  days: [1, 3, 5],
  times: ["10:00", "12:00", "14:00"],
  daysAhead: 21,
  blockedDates: [],
  appointmentName: "Free roof inspection",
  minutes: 60,
  notifyEmail: "",
  phone: "",
  website: "",
  brandColor: "#1f2937",
  referrers: [{ code: "js", name: "JS Landscaping" }],
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CODE_RE = /^[a-z0-9-]{1,30}$/;

export const isTime = (v: unknown): v is string =>
  typeof v === "string" && TIME_RE.test(v);
export const isDate = (v: unknown): v is string =>
  typeof v === "string" && DATE_RE.test(v);
export const isEmail = (v: unknown): v is string =>
  typeof v === "string" && EMAIL_RE.test(v.trim());

const text = (v: unknown, max: number, fallback: string) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback;

/** Whatever is saved, made safe to use; anything missing or bad gets the default. */
export function mergePartnerBooking(raw: unknown): PartnerBookingSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_PARTNER_BOOKING;
  const days = Array.isArray(r.days)
    ? [...new Set(r.days.filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6))].sort()
    : d.days;
  const times = Array.isArray(r.times)
    ? [...new Set(r.times.filter(isTime))].sort().slice(0, 12)
    : d.times;
  const ahead = Number(r.daysAhead);
  const minutes = Number(r.minutes);
  const blocked = Array.isArray(r.blockedDates)
    ? [...new Set(r.blockedDates.filter(isDate))].sort().slice(-200)
    : [];
  const referrers = Array.isArray(r.referrers)
    ? (r.referrers as unknown[])
        .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
        .filter((x) => typeof x.code === "string" && CODE_RE.test(x.code))
        .map((x) => ({ code: x.code as string, name: text(x.name, 80, x.code as string) }))
        .slice(0, 20)
    : d.referrers;
  return {
    days,
    times,
    daysAhead: Number.isFinite(ahead) && ahead >= 1 ? Math.min(90, Math.round(ahead)) : d.daysAhead,
    blockedDates: blocked,
    appointmentName: text(r.appointmentName, 80, d.appointmentName),
    minutes: Number.isFinite(minutes) && minutes >= 15 ? Math.min(480, Math.round(minutes)) : d.minutes,
    notifyEmail: isEmail(r.notifyEmail) ? (r.notifyEmail as string).trim().slice(0, 200) : "",
    phone: text(r.phone, 40, ""),
    website: typeof r.website === "string" && /^https:\/\/[^\s"<>]+$/.test(r.website.trim()) ? r.website.trim().slice(0, 200) : "",
    brandColor: typeof r.brandColor === "string" && COLOR_RE.test(r.brandColor) ? r.brandColor : d.brandColor,
    referrers,
  };
}

/** The referrer a ?ref= code points to, if it's one of the partner's. */
export function referrerFor(
  settings: PartnerBookingSettings,
  code: string | null | undefined,
): Referrer | null {
  const c = (code ?? "").trim().toLowerCase();
  return settings.referrers.find((r) => r.code === c) ?? null;
}

export interface OpenDay {
  date: string;
  label: string;
  times: { time: string; label: string }[];
}

/**
 * Days from tomorrow on that they work and aren't blocked, each with the
 * start times nobody has taken. `taken` holds "YYYY-MM-DD HH:MM".
 */
export function openPartnerDays(
  settings: PartnerBookingSettings,
  taken: string[],
  now = new Date(),
): OpenDay[] {
  const takenSet = new Set(taken);
  const blocked = new Set(settings.blockedDates);
  const today = easternToday(now);
  const out: OpenDay[] = [];
  for (let i = 1; i <= settings.daysAhead; i++) {
    const date = addDays(today, i);
    if (!settings.days.includes(weekday(date)) || blocked.has(date)) continue;
    const times = settings.times
      .filter((t) => !takenSet.has(`${date} ${t}`))
      .map((t) => ({ time: t, label: timeLabel(t) }));
    if (times.length) out.push({ date, label: dayLabel(date), times });
  }
  return out;
}

/** Whether a client may book this day and time right now (before the database has its say). */
export function isBookable(
  settings: PartnerBookingSettings,
  date: string,
  time: string,
  now = new Date(),
): boolean {
  if (!isDate(date) || !isTime(time)) return false;
  return openPartnerDays(settings, [], now).some(
    (d) => d.date === date && d.times.some((t) => t.time === time),
  );
}

/** "Mon, Dec 22 at 10:00 AM". */
export function bookingLabel(date: string, time: string): string {
  return `${dayLabel(date)} at ${timeLabel(time)}`;
}

export { dayLabel, timeLabel, easternToday };

/**
 * Jordan 2026-12-19: the schedule's colors show where each booking is in the
 * pipeline. Cancelled frees the time and drops off the schedule.
 */
export const PIPELINE = [
  { key: "booked", label: "Booked", color: "#6b7280" },
  { key: "confirmed", label: "Confirmed", color: "#2563eb" },
  { key: "inspected", label: "Inspected", color: "#9333ea" },
  { key: "estimate_sent", label: "Estimate sent", color: "#d97706" },
  { key: "sold", label: "Sold", color: "#16a34a" },
  { key: "lost", label: "Lost", color: "#dc2626" },
] as const;
export type PipelineStage = (typeof PIPELINE)[number]["key"];
export type BookingStatus = PipelineStage | "cancelled";

export function toStatus(v: unknown): BookingStatus {
  if (v === "done") return "inspected"; // older rows
  if (v === "cancelled") return "cancelled";
  return PIPELINE.some((p) => p.key === v) ? (v as PipelineStage) : "booked";
}

export function stageOf(status: BookingStatus) {
  return PIPELINE.find((p) => p.key === status) ?? PIPELINE[0];
}

/** Still waiting on the visit (counts toward a rep's upcoming load). */
export const isOpenVisit = (s: BookingStatus) => s === "booked" || s === "confirmed";
