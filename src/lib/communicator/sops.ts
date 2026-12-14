import { triggerItem } from "@/lib/contact-triggers/catalog";

import { ITEM_SOPS } from "./sops-a";

/**
 * One SOP per group for the items that don't have their own yet. Written from
 * Jordan's standing rules (communications hub, sales reply rules, review
 * rules); each item gets its own SOP later, the way group A did.
 */
export const GROUP_SOPS: Record<"B" | "C" | "D" | "E" | "TEXT", string[]> = {
  B: [
    "This is a review or a public question about us. Read the whole review and everything this person has sent us before.",
    "Good review (4-5 stars): thank them in one or two warm lines, mention the work if they named it. No sales pitch.",
    "Bad review (1-3 stars) or complaint: never argue. One calm public line ('We're sorry to hear this and we're reaching out to make it right'), then alert Jordan with the review and who it is.",
    "Public question (Q&A, 'Ask'): answer only from the business facts in 1-2 lines; if the facts don't cover it, a person answers.",
    "Never post a price in public. Never the word 'weed'.",
    "Draft goes to Jace for YES; bad reviews and complaints go to Jordan.",
  ],
  C: [
    "This is a new lead (a lead form, a hand-off from a person, or someone we met in person). Treat it as new work.",
    "Check they are in our area (Harford County, Perry Hall, northeast Baltimore County). Outside it: polite no unless Jordan says otherwise.",
    "We need the address, what they want done and a few photos. Never quote a price before we have the address; prices only come from the app.",
    "First message: thank them, ask for what's missing (address, photos, what they need), and give the booking link. Short and plain.",
    "If it came from a person (affiliate, partner, crew, face-to-face), say who sent them when that helps ('Harrison mentioned you need...').",
    "'Maybe later' = that works perfectly, we book up as the season picks up, a free estimate now gets them pre-booked.",
    "Draft goes to Jace for YES. Facebook ad leads' first text goes out on its own (ad-lead autopilot) and is not drafted again.",
  ],
  D: [
    "This is a phone call or voicemail. Read the transcript or voicemail if there is one, and everything they've sent us before.",
    "Answered call: write down what was agreed and the next step (estimate visit, proposal, payment, crew day). Draft a short follow-up text that confirms it in writing.",
    "Voicemail or missed call: draft a text that answers what they asked (from the voicemail) or asks how we can help, and tell Jace to call back.",
    "Never promise a date, time or price that isn't already in the app.",
    "Complaints go to Jordan. Everything else goes to Jace for YES.",
  ],
  E: [
    "This is an email. Read the whole thread and everything this person has sent us on other channels.",
    "Answer by email, in the same thread, short and plain, from the business facts and the client's facts only.",
    "Vendor, supplier, subcontractor, hiring or account emails: no client reply, just tell the team what it is.",
    "Late-payment notices go by email, never text.",
    "Draft goes to Jace for YES; complaints and money disputes go to Jordan.",
  ],
  TEXT: [
    "This is a text (or a Facebook, Instagram or Google message that came through HighLevel). Read every earlier message first and answer what they actually said.",
    "New work: ask for the address, what they need and photos, give the booking link. No price before the address.",
    "Job question with the answer in the client's facts (date, proposal, how to pay): answer it.",
    "Any no, decline, 'all set', 'went with someone else', FYI: no reply to the client, just tell the team. Clear no = cancel their follow-ups and tag no-outreach.",
    "Complaints, discounts, reschedules, cancellations, money disputes, anything not in the facts: a person answers.",
    "Existing clients don't get 'it's Jace with JS Landscaping'. Never the word 'weed'.",
  ],
};

export type SopKey = keyof typeof GROUP_SOPS | `item-${number}`;

/** The SOP for an item number (1-51), or the plain-text SOP when there's no item. */
export function sopFor(item: number | null): { key: SopKey; title: string; steps: string[] } {
  if (item != null) {
    const it = triggerItem(item);
    const own = ITEM_SOPS[item];
    if (it && own) return { key: `item-${item}`, title: `#${item} ${it.platform}: ${it.label}`, steps: own };
    if (it && it.group !== "A") return { key: it.group, title: `#${item} ${it.platform}: ${it.label} (group ${it.group} SOP)`, steps: GROUP_SOPS[it.group] };
  }
  return { key: "TEXT", title: "Text / HighLevel message", steps: GROUP_SOPS.TEXT };
}

/** SOP for a message the HighLevel inbox captured (no catalog item): calls use the call SOP, emails the email SOP, everything else the text SOP. */
export function sopForChannel(channel: string | null | undefined): { key: SopKey; title: string; steps: string[] } {
  const c = (channel ?? "").toLowerCase();
  if (c.includes("call") || c.includes("voicemail")) return { key: "D", title: "Phone call / voicemail (HighLevel)", steps: GROUP_SOPS.D };
  if (c.includes("email")) return { key: "E", title: "Email (HighLevel)", steps: GROUP_SOPS.E };
  return sopFor(null);
}
