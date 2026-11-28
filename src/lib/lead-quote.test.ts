import { describe, expect, it } from "vitest";

import { DEFAULT_SETUP } from "@/lib/forward-pricing";
import { saltPriceList } from "@/lib/salt";
import {
  approverText,
  cleanWords,
  finalDraft,
  isNegativeReply,
  isReplyToUs,
  leadQuoteSystemPrompt,
  PRICE_MARKER,
  priceLead,
  readApproverReply,
  readLeadAnswer,
  roundPrice,
  type LeadReading,
} from "@/lib/lead-quote";

const salt = saltPriceList();
const services = DEFAULT_SETUP.services;

function reading(over: Partial<LeadReading> = {}): LeadReading {
  return {
    area: "Bel Air",
    summary: "Leaf cleanup",
    lines: [],
    lightsFeet: null,
    saltSurface: null,
    confidence: "medium",
    missing: null,
    draft: `Hi Sam, your leaf cleanup would be ${PRICE_MARKER}. Reply YES to get on the schedule.`,
    newWork: true,
    ...over,
  };
}

describe("readLeadAnswer", () => {
  it("keeps known services and drops made-up ones and silly amounts", () => {
    const r = readLeadAnswer(
      `Here you go: {"area":"Abingdon","summary":"Mulch beds","lines":[{"key":"mulch-install","quantity":4,"note":"400 sq ft"},{"key":"moon-landing","quantity":1},{"key":"bed-edging","quantity":-3}],"lights_feet":null,"salt_surface":null,"confidence":"high","missing":null,"draft":"Hi Ann, ${PRICE_MARKER}."}`,
      services
    )!;
    expect(r.area).toBe("Abingdon");
    expect(r.lines.map((l) => l.key)).toEqual(["mulch-install"]);
    expect(r.lines[0].materialCents).toBe(4 * 3500);
    expect(r.confidence).toBe("high");
  });

  it("returns null with no JSON or no draft", () => {
    expect(readLeadAnswer("sorry", services)).toBeNull();
    expect(readLeadAnswer('{"summary":"x"}', services)).toBeNull();
  });
});

describe("priceLead", () => {
  it("prices lights at $7 a foot with the $450 minimum", () => {
    expect(priceLead(reading({ lightsFeet: 100 }), DEFAULT_SETUP, salt)).toMatchObject({ cents: 70_000, text: "$700" });
    const small = priceLead(reading({ lightsFeet: 40 }), DEFAULT_SETUP, salt);
    expect(small.cents).toBe(45_000);
    expect(small.basis).toMatch(/minimum/);
  });

  it("prices salting from the set price list", () => {
    const row = salt.find((r) => r.surface === "both")!;
    expect(priceLead(reading({ saltSurface: "both" }), DEFAULT_SETUP, salt).cents).toBe(row.perApplicationCents);
  });

  it("prices services from the production rates, rounded up to $5", () => {
    const p = priceLead(reading({ lines: [{ key: "leaf-removal", quantity: 6000, materialCents: 0 }] }), DEFAULT_SETUP, salt);
    // 6,000 sq ft at 3,000 an hour is 2 crew-hours, plus a third for travel,
    // at $190 a crew-hour.
    expect(p.cents).toBe(roundPrice(Math.round((2 + 2 / 3) * 19_000)));
    expect(p.cents! % 500).toBe(0);
    expect(p.basis).toMatch(/Leaf removal/);
  });

  it("gives no price when there is nothing to go on", () => {
    expect(priceLead(reading(), DEFAULT_SETUP, salt)).toMatchObject({ cents: null, text: null });
  });
});

describe("the words", () => {
  it("never says weed", () => {
    expect(cleanWords("Weed pulling and weeds in the beds, weeding too")).toBe("overgrowth removal and overgrowth in the beds, overgrowth removal too");
    expect(leadQuoteSystemPrompt(DEFAULT_SETUP, salt)).toContain('Never use the word "weed"');
  });

  it("puts the price in and never leaves the marker", () => {
    expect(finalDraft(`It's ${PRICE_MARKER}.`, { cents: 100, text: "$650", basis: "" })).toBe("It's $650.");
    expect(finalDraft(`It's ${PRICE_MARKER}.`, { cents: null, text: null, basis: "" })).toBe("It's a price.");
  });

  it("tells the approver who, where, photos, price, draft and how to answer", () => {
    const t = approverText({
      name: "Sam Jones",
      source: "Christmas lights form",
      area: "Bel Air",
      address: null,
      summary: "Roofline lights",
      photoCount: 2,
      ghlUrl: "https://ghl/contact",
      price: { cents: 70_000, text: "$700", basis: "~100 ft x $7/ft" },
      confidence: "medium",
      missing: "a photo of the front",
      draft: "Hi Sam, $700.",
      link: "https://app/lead/abc",
      code: "4821",
    });
    expect(t).toContain("Sam Jones reached out to us (Christmas lights form). They're located in Bel Air.");
    expect(t).toContain("They sent 2 pictures, check in HighLevel: https://ghl/contact");
    expect(t).toContain("My recommended price: $700");
    expect(t).toContain('Draft: "Hi Sam, $700."');
    expect(t).toContain("Reply YES 4821 to send it or NO 4821 to skip.");
  });
});

describe("readApproverReply", () => {
  it("reads yes and no, with or without the code", () => {
    expect(readApproverReply("YES")).toEqual({ decision: "yes", code: null, reason: null });
    expect(readApproverReply("yes 4821")).toEqual({ decision: "yes", code: "4821", reason: null });
    expect(readApproverReply("No 4821 I'll call her")).toEqual({ decision: "no", code: "4821", reason: "I'll call her" });
    expect(readApproverReply("y")).toMatchObject({ decision: "yes" });
  });

  it("leaves ordinary sentences alone", () => {
    expect(readApproverReply("Yesterday the crew finished early")).toBeNull();
    expect(readApproverReply("yes I think we should look at the schedule tomorrow")).toBeNull();
    expect(readApproverReply("Nope")).toBeNull();
  });
});

describe("new work from an existing client", () => {
  it("reads new_work, and counts a missing one as new work", () => {
    expect(readLeadAnswer('{"summary":"Schedule question","lines":[],"new_work":false,"draft":"-"}', services)!.newWork).toBe(false);
    expect(readLeadAnswer('{"summary":"Mulch","lines":[],"draft":"Hi"}', services)!.newWork).toBe(true);
  });
});

describe("replies to our texts", () => {
  const day = 86_400_000;
  const at = (msAgo: number) => new Date(Date.UTC(2026, 10, 28) - msAgo).toISOString();

  it("a reply within a week of our text is a reply, not someone reaching out", () => {
    expect(isReplyToUs([{ direction: "outbound", at: at(2 * 3600_000) }, { direction: "inbound", at: at(0) }])).toBe(true);
    expect(isReplyToUs([{ direction: "outbound", at: at(30 * day) }, { direction: "inbound", at: at(0) }])).toBe(false);
    expect(isReplyToUs([{ direction: "inbound", at: at(0) }])).toBe(false);
    // Our text after theirs doesn't make theirs a reply.
    expect(isReplyToUs([{ direction: "inbound", at: at(2 * 3600_000) }, { direction: "outbound", at: at(0) }])).toBe(false);
  });

  it("reads a no", () => {
    for (const no of ["No thanks", "no thank you!", "Not interested", "Please remove me from your list", "Stop texting me", "We already have someone", "STOP", "Nope, thanks", "We hired another company"])
      expect(isNegativeReply(no)).toBe(true);
  });

  it("doesn't read a question, a lead or a plain answer as a no", () => {
    for (const fine of ["No", "No thanks, but can you do the leaves?", "No rush, Monday is fine", "How much for the roofline?", "Yes please", "We're all set for Monday, thank you!", "Cancel", "I'll have someone there to let you in"])
      expect(isNegativeReply(fine)).toBe(false);
  });
});
