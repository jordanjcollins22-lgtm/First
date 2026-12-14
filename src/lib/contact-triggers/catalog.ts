/**
 * Every way a customer can reach us that is not automated yet (Jordan,
 * Dec 9). Numbers match the "Not automated yet" list on the Marketing
 * Platforms Map. Each one gets a trigger that lands in contact_events with
 * its number, so the AI can later pick the SOP for it. This file is only
 * the triggers, not the replies.
 */
export type TriggerSource = "email" | "highlevel" | "google" | "quick_add";

export interface TriggerItem {
  n: number;
  key: string;
  platform: string;
  label: string;
  /** How the trigger reaches the app. */
  source: TriggerSource;
  /** SOP group: A messages/comments, B reviews/questions, C leads, D calls, E email. */
  group: "A" | "B" | "C" | "D" | "E";
}

const I = (n: number, key: string, platform: string, label: string, source: TriggerSource, group: TriggerItem["group"]): TriggerItem => ({
  n,
  key,
  platform,
  label,
  source,
  group,
});

export const TRIGGER_ITEMS: readonly TriggerItem[] = [
  I(1, "fb-page-comment", "Facebook Page", "Comment", "email", "A"),
  I(2, "fb-page-mention", "Facebook Page", "Mention / tag", "email", "A"),
  I(3, "fb-page-recommendation", "Facebook Page", "Recommendation (review)", "email", "B"),
  I(4, "fb-group-comment", "Facebook Groups", "Comment", "email", "A"),
  I(5, "fb-group-mention", "Facebook Groups", "Mention / tag", "email", "A"),
  I(6, "messenger-request", "Messenger", "Message request", "email", "A"),
  I(7, "messenger-call", "Messenger", "Voice / video call", "email", "D"),
  I(8, "marketplace-message", "Facebook Marketplace", "Message", "email", "A"),
  I(9, "meta-instant-form", "Meta Ads", "Instant Form", "email", "C"),
  I(10, "meta-ad-comment", "Meta Ads", "Ad comment", "email", "A"),
  I(11, "ig-request", "Instagram", "Message request", "email", "A"),
  I(12, "ig-comment", "Instagram", "Comment", "email", "A"),
  I(13, "ig-mention", "Instagram", "Mention / tag", "email", "A"),
  I(14, "tiktok-comment", "TikTok", "Comment", "email", "A"),
  I(15, "tiktok-message", "TikTok", "Direct message", "email", "A"),
  I(16, "tiktok-mention", "TikTok", "Mention / Duet / Stitch", "email", "A"),
  I(17, "tiktok-lead-form", "TikTok", "Lead form", "email", "C"),
  I(18, "youtube-comment", "YouTube", "Comment", "email", "A"),
  I(19, "linkedin-message", "LinkedIn", "Message", "email", "A"),
  I(20, "linkedin-comment", "LinkedIn", "Comment / mention", "email", "A"),
  I(21, "pinterest-comment", "Pinterest", "Comment", "email", "A"),
  I(22, "google-review", "Google Business Profile", "Review", "email", "B"),
  I(23, "google-question", "Google Business Profile", "Question (Q&A)", "email", "B"),
  I(24, "google-quote-request", "Google Business Profile", "Quote request", "email", "C"),
  I(25, "google-ads-lead-form", "Google Ads", "Lead form", "google", "C"),
  I(26, "lsa-message", "Google Local Services Ads", "Message lead", "email", "A"),
  I(27, "lsa-booking", "Google Local Services Ads", "Booking request", "email", "C"),
  I(28, "lsa-review", "Google Local Services Ads", "Review", "email", "B"),
  I(29, "nextdoor-message", "Nextdoor", "Message", "email", "A"),
  I(30, "nextdoor-mention", "Nextdoor", "Mention / recommendation", "email", "A"),
  I(31, "nextdoor-comment", "Nextdoor", "Comment", "email", "A"),
  I(32, "yelp-quote", "Yelp", "Request a Quote", "email", "C"),
  I(33, "yelp-message", "Yelp", "Message", "email", "A"),
  I(34, "yelp-review", "Yelp", "Review", "email", "B"),
  I(35, "angi-lead", "Angi", "Lead", "email", "C"),
  I(36, "angi-message", "Angi", "Message", "email", "A"),
  I(37, "angi-review", "Angi", "Review", "email", "B"),
  I(38, "thumbtack-lead", "Thumbtack", "Lead", "email", "C"),
  I(39, "thumbtack-message", "Thumbtack", "Message", "email", "A"),
  I(40, "thumbtack-review", "Thumbtack", "Review", "email", "B"),
  I(41, "listing-review", "Other listings", "Review / complaint", "email", "B"),
  I(42, "website-form", "Our website", "Contact form", "highlevel", "C"),
  I(43, "website-chat", "Our website", "Chat widget", "highlevel", "A"),
  I(44, "lights-signup", "Our app", "Lights sign-up", "quick_add", "C"),
  I(45, "affiliate-handoff", "Affiliates", "Affiliate hands over a contact", "quick_add", "C"),
  I(46, "email", "Email", "Email", "highlevel", "E"),
  I(47, "call-answered", "Phone", "Call (answered)", "highlevel", "D"),
  I(48, "voicemail", "Phone", "Voicemail", "highlevel", "D"),
  I(49, "crew-talk", "Merch", "Neighbor talks to the crew", "quick_add", "C"),
  I(50, "partner-handoff", "Partners", "Partner hands over a client", "quick_add", "C"),
  I(51, "face-to-face", "Events", "Face to face", "quick_add", "C"),
];

export function triggerItem(keyOrNumber: string | number | null | undefined): TriggerItem | null {
  if (keyOrNumber == null || keyOrNumber === "") return null;
  const asNumber = typeof keyOrNumber === "number" ? keyOrNumber : /^\d+$/.test(keyOrNumber) ? Number(keyOrNumber) : NaN;
  return TRIGGER_ITEMS.find((i) => i.n === asNumber || i.key === keyOrNumber) ?? null;
}

/** The ones a person types in by hand (in person, hand-offs). */
export const QUICK_ADD_ITEMS = TRIGGER_ITEMS.filter((i) => i.source === "quick_add" && i.key !== "lights-signup");

type Rule = { test: RegExp; key: string };

/**
 * Platform notification emails, by who sent them. Each platform's rules are
 * tried in order on the subject plus the first part of the body; the first
 * match wins. Mail from any other sender is not a trigger.
 */
const SENDERS: { domain: RegExp; rules: Rule[]; fallback?: string }[] = [
  {
    domain: /(^|\.)facebookmail\.com$|(^|\.)facebook\.com$|(^|\.)meta\.com$/,
    rules: [
      { test: /marketplace/i, key: "marketplace-message" },
      { test: /missed (a )?(video |voice |audio )?call/i, key: "messenger-call" },
      { test: /message request|wants to message|new message from someone/i, key: "messenger-request" },
      { test: /\blead(s)?\b|instant form|lead form/i, key: "meta-instant-form" },
      { test: /\bad\b.*comment|comment.*\bad\b|sponsored/i, key: "meta-ad-comment" },
      { test: /recommend/i, key: "fb-page-recommendation" },
      { test: /\bgroup\b.*(mention|tagged)|(mention|tagged).*\bgroup\b/i, key: "fb-group-mention" },
      { test: /replied to your comment|commented on your comment|\bgroup\b.*comment/i, key: "fb-group-comment" },
      { test: /mentioned|tagged/i, key: "fb-page-mention" },
      { test: /commented|comment on/i, key: "fb-page-comment" },
    ],
  },
  {
    domain: /(^|\.)instagram\.com$/,
    rules: [
      { test: /message request|wants to send you a message|sent you a message/i, key: "ig-request" },
      { test: /mentioned|tagged/i, key: "ig-mention" },
      { test: /comment/i, key: "ig-comment" },
    ],
  },
  {
    domain: /(^|\.)tiktok\.com$|(^|\.)tiktokv\.com$/,
    rules: [
      { test: /\blead/i, key: "tiktok-lead-form" },
      { test: /mention|duet|stitch|tagged/i, key: "tiktok-mention" },
      { test: /message/i, key: "tiktok-message" },
      { test: /comment/i, key: "tiktok-comment" },
    ],
  },
  { domain: /(^|\.)youtube\.com$/, rules: [{ test: /comment|repl/i, key: "youtube-comment" }] },
  {
    domain: /(^|\.)linkedin\.com$/,
    rules: [
      { test: /message|inmail/i, key: "linkedin-message" },
      { test: /comment|mention|tagged/i, key: "linkedin-comment" },
    ],
  },
  { domain: /(^|\.)pinterest\.com$/, rules: [{ test: /comment/i, key: "pinterest-comment" }] },
  {
    domain: /(^|\.)google\.com$/,
    rules: [
      { test: /local services/i, key: "" }, // handled below by the LSA rules
      { test: /lead form|new lead from your ad/i, key: "google-ads-lead-form" },
      { test: /quote request|requested a quote/i, key: "google-quote-request" },
      { test: /question/i, key: "google-question" },
      { test: /review/i, key: "google-review" },
    ],
  },
  {
    domain: /(^|\.)nextdoor\.com$/,
    rules: [
      { test: /message/i, key: "nextdoor-message" },
      { test: /mention|recommend|fave/i, key: "nextdoor-mention" },
      { test: /comment|repl/i, key: "nextdoor-comment" },
    ],
  },
  {
    domain: /(^|\.)yelp\.com$/,
    rules: [
      { test: /quote/i, key: "yelp-quote" },
      { test: /review/i, key: "yelp-review" },
      { test: /message/i, key: "yelp-message" },
    ],
  },
  {
    domain: /(^|\.)angi\.com$|(^|\.)angieslist\.com$|(^|\.)homeadvisor\.com$/,
    rules: [
      { test: /review/i, key: "angi-review" },
      { test: /message/i, key: "angi-message" },
    ],
    fallback: "angi-lead",
  },
  {
    domain: /(^|\.)thumbtack\.com$/,
    rules: [
      { test: /review/i, key: "thumbtack-review" },
      { test: /message/i, key: "thumbtack-message" },
    ],
    fallback: "thumbtack-lead",
  },
  { domain: /(^|\.)bbb\.org$|(^|\.)bing\.com$|(^|\.)microsoft\.com$|(^|\.)apple\.com$/, rules: [{ test: /review|complaint/i, key: "listing-review" }] },
];

const LSA_RULES: Rule[] = [
  { test: /review/i, key: "lsa-review" },
  { test: /book/i, key: "lsa-booking" },
  { test: /message|request|lead/i, key: "lsa-message" },
];

/** Which item a platform's notification email is, or null when it is not one. */
export function classifyNotificationEmail(fromAddress: string, subject: string | null, body: string | null): TriggerItem | null {
  const domain = fromAddress.split("@")[1]?.toLowerCase() ?? "";
  const sender = SENDERS.find((s) => s.domain.test(domain));
  if (!sender) return null;
  const text = `${subject ?? ""}\n${(body ?? "").slice(0, 600)}`;
  if (/(^|\.)google\.com$/.test(domain) && /local services/i.test(text)) {
    const lsa = LSA_RULES.find((r) => r.test.test(text));
    return lsa ? triggerItem(lsa.key) : null;
  }
  // Account notices (passwords, sign-in codes, billing) are never a customer.
  if (/password|security|sign[- ]?in|log[- ]?in code|verification|verify your|invoice|receipt|billing|payment method/i.test(subject ?? "")) return null;
  const rule = sender.rules.find((r) => r.key && r.test.test(text));
  if (rule) return triggerItem(rule.key);
  return sender.fallback ? triggerItem(sender.fallback) : null;
}

type Bag = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const first = (o: Bag, ...keys: string[]): string | null => {
  for (const k of keys) {
    const path = k.split(".");
    let cur: unknown = o;
    for (const p of path) cur = cur && typeof cur === "object" ? (cur as Bag)[p] : undefined;
    const s = str(cur);
    if (s) return s;
  }
  return null;
};

/** Pulls who and what out of a HighLevel workflow webhook body, whatever the trigger. */
export function readHighLevelBody(body: Bag) {
  const name =
    first(body, "full_name", "contact.name", "name") ??
    ([first(body, "first_name", "contact.first_name"), first(body, "last_name", "contact.last_name")].filter(Boolean).join(" ") || null);
  return {
    externalId: first(body, "message.id", "messageId", "comment.id", "commentId", "call.id", "callId", "id"),
    personName: name,
    phone: first(body, "phone", "contact.phone"),
    email: first(body, "email", "contact.email"),
    body: first(body, "message.body", "comment.message", "comment.text", "comment", "body", "transcription", "call.transcription", "voicemail.transcription", "message"),
    link: first(body, "comment.permalink", "post.url", "permalink_url", "url", "recording_url", "call.recording_url"),
  };
}

