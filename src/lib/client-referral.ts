/**
 * Refer a friend, for clients (Jordan, Dec 13).
 *
 * Shown right after a client places an order: their own link, which gives a
 * friend money off their first job and earns the client a reward once that
 * friend's job is paid. Staff and affiliates have their own links and 4%
 * (see referral-actions.ts); this is the client's version, so it lives on
 * the customer rather than on a profile.
 *
 * The amounts are in one place so they can be changed in one place.
 * PROPOSED, waiting on Jordan's yes: $50 off for the friend, $50 credit for
 * the client who sent them.
 *
 * Pure, so it is tested without a database.
 */

/** What the friend gets off their first job, when they accept it. */
export const FRIEND_CREDIT_CENTS = 5000;
/** What the client who sent them earns once the friend's job is paid. */
export const REFERRER_REWARD_CENTS = 5000;
/** A friend's credit only applies to a job at least this big, so $50 is never most of a small job. */
export const FRIEND_CREDIT_MIN_JOB_CENTS = 25000;

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** "jane-k7qp": the first name, so it reads as theirs, and 4 letters so it can't be guessed. */
export function makeReferralCode(name: string, random: () => number = Math.random): string {
  const first =
    (name ?? "")
      .trim()
      .split(/\s+/)[0]
      ?.toLowerCase()
      .normalize("NFD")
      .replace(/[^a-z]/g, "")
      .slice(0, 12) || "friend";
  let tail = "";
  for (let i = 0; i < 4; i += 1) tail += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `${first}-${tail}`;
}

/** Only the shape we make, so nothing else is looked up. */
export function cleanReferralCode(code: string | null | undefined): string | null {
  const wanted = (code ?? "").trim().toLowerCase();
  return /^[a-z]{1,12}-[a-z0-9]{4}$/.test(wanted) ? wanted : null;
}

export function friendLink(baseUrl: string, code: string): string {
  return `${baseUrl.replace(/\/$/, "")}/book?friend=${encodeURIComponent(code)}`;
}

export function dollars(cents: number): string {
  const d = cents / 100;
  return `$${Number.isInteger(d) ? d.toString() : d.toFixed(2)}`;
}

/** The text that goes with the link when they tap "Text it". */
export function shareMessage(input: { link: string; business: string; friendCreditCents?: number }): string {
  const credit = dollars(input.friendCreditCents ?? FRIEND_CREDIT_CENTS);
  return `I just booked ${input.business} for my yard. Here's ${credit} off your first job with them: ${input.link}`;
}

/** First name for "Jane sent you $50 off". */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * The friend's credit, if this acceptance earns one.
 *
 * Only once per job (a re-accept doesn't stack it), only on a job big enough,
 * and never more than what is owed.
 */
export function friendCreditFor(input: {
  referred: boolean;
  alreadyGiven: boolean;
  owedCents: number;
  creditCents?: number;
  minJobCents?: number;
}): number {
  if (!input.referred || input.alreadyGiven) return 0;
  if (input.owedCents < (input.minJobCents ?? FRIEND_CREDIT_MIN_JOB_CENTS)) return 0;
  return Math.min(input.creditCents ?? FRIEND_CREDIT_CENTS, input.owedCents);
}
