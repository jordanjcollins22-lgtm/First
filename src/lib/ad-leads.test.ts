import { describe, expect, it } from "vitest";

import {
  holdingMessage,
  askAddressMessage,
  cleanupHours,
  currentDeal,
  e164,
  grossMargin,
  houseSizeFromLot,
  leadFromMeta,
  marginFloorCents,
  priceLead,
  proposalMessage,
  litUpMessage,
  askPhotoMessage,
  askYardPhotoMessage,
  yardDesignMessage,
  yardPhotosThanksMessage,
  readReply,
  readWants,
  rooflineFeet,
  seasonalGreeting,
  townOf,
  bulbWords,
  sidesFeet,
  replySystemPrompt,
} from "@/lib/ad-leads";

const debbie = {
  id: "123",
  created_time: "2026-11-30T03:16:00+0000",
  form_id: "1156472643748389",
  field_data: [
    { name: "what_would_you_like_lit?", values: ["roofline_/_gutters"] },
    { name: "full_name", values: ["DEBBIE stuverud white"] },
    { name: "phone_number", values: ["443-528-1333"] },
    { name: "street_address", values: ["633 Hickory Overlook Dr"] },
    { name: "zip_code", values: ["21014"] },
    { name: "email", values: ["DLWhite@aol.com"] },
  ],
};

describe("reading a Meta lead", () => {
  it("pulls who, where and what", () => {
    const lead = leadFromMeta(debbie, "Christmas Lights Quote + Deposit - Nov 2026");
    expect(lead.firstName).toBe("Debbie");
    expect(lead.phone).toBe("+14435281333");
    expect(lead.email).toBe("dlwhite@aol.com");
    expect(lead.address).toBe("633 Hickory Overlook Dr, MD, 21014");
    const wants = readWants(lead);
    expect(wants.kind).toBe("lights");
    expect(wants.lights).toEqual(["roofline"]);
    expect(wants.phrase).toBe("Christmas lights on your roofline");
  });

  it("reads the tree haul-away form as a tree pickup, not lights", () => {
    const wants = readWants({ formName: "Tree Haul-Away - Jan 2027", campaignName: "Christmas tree haul-away", answers: { "how_tall_is_the_tree?": "7_to_9_ft" } });
    expect(wants.kind).toBe("tree");
    const msg = holdingMessage({ firstName: "Sam", isNew: true, now: new Date(), wants });
    expect(msg.text).toContain("$89");
    expect(msg.text).not.toContain("proposal");
  });

  it("reads a storm form as a cleanup", () => {
    const wants = readWants({ formName: "Storm cleanup - Nov 2026", answers: { "what_needs_cleaning_up?": "leaves, fallen_branches, other" } });
    expect(wants.kind).toBe("cleanup");
    expect(wants.cleanup).toEqual(["leaves", "branches"]);
    expect(wants.other).toBe(true);
    expect(wants.phrase).toBe("the leaves and the fallen branches");
  });

  it("formats phones", () => {
    expect(e164("(410) 404-0540")).toBe("+14104040540");
    expect(e164("1-410-404-0540")).toBe("+14104040540");
    expect(e164("404-0540")).toBeNull();
  });
});

describe("pricing", () => {
  const house = { frontFeet: 52, twoStory: true, acres: 0.24 };

  it("prices a two-story roofline like Debbie's at $7/ft without the floor", () => {
    expect(rooflineFeet(house)).toBe(83);
    const p = priceLead(readWants({ answers: { lit: "roofline" }, formName: "Christmas lights" }), house, "633 Hickory Overlook Dr", false)!;
    expect(p.totalCents).toBe(58_000);
    expect(p.areas[0].zoneName).toBe("Zone 1: Christmas lights on the front roofline");
    expect(p.addon).toBeNull();
  });

  it("keeps the $450 minimum and offers the roofline beside a porch", () => {
    const p = priceLead(readWants({ answers: { lit: "front door / porch" }, formName: "Christmas lights" }), { frontFeet: 60, twoStory: false, acres: 0.3 }, "520 Beards Hill Rd", false)!;
    expect(p.totalCents).toBe(45_000);
    expect(p.addon?.priceCents).toBe(54_500); // 78 ft x $7, to the nearest $5
  });

  it("never goes under a 50% gross margin when the floor is on", () => {
    const p = priceLead(readWants({ answers: { lit: "roofline" }, formName: "Christmas lights" }), house, "x", true)!;
    expect(p.grossMargin).toBeGreaterThanOrEqual(0.5);
    expect(p.raisedForMargin).toBe(true);
    expect(grossMargin(marginFloorCents(10_000), 10_000)).toBeGreaterThanOrEqual(0.5);
  });

  it("asks for a photo when the county has no outline of the house", () => {
    const p = priceLead(readWants({ answers: { lit: "roofline" }, formName: "Christmas lights" }), { frontFeet: null, twoStory: false, acres: null }, "x", false)!;
    expect(p.needsPhoto).toBe(true);
  });

  it("prices cleanups at $190 a crew-hour", () => {
    expect(cleanupHours(0.67, ["leaves", "branches"])).toBe(5);
    expect(cleanupHours(0.1, ["leaves"])).toBe(2);
    const p = priceLead(readWants({ answers: { work: "leaves" }, formName: "Storm cleanup" }), { frontFeet: 40, twoStory: false, acres: 0.18 }, "1916 Bayberry Rd", true)!;
    expect(p.totalCents).toBe(cleanupHours(0.18, ["leaves"]) * 19_000);
    expect(p.grossMargin).toBeGreaterThan(0.5);
  });
});

describe("the house from the county outline", () => {
  it("measures across the front, square to the road", () => {
    // A 50 ft (15.24 m) wide, 30 ft deep box, road to the south.
    const lat = 39.5;
    const mx = 111_320 * Math.cos((lat * Math.PI) / 180);
    const w = 15.24 / mx;
    const d = 9.144 / 110_574;
    const footprint: [number, number][] = [[-76.3, lat], [-76.3 + w, lat], [-76.3 + w, lat + d], [-76.3, lat + d]];
    const size = houseSizeFromLot({ ring: footprint, footprint, front: [-76.3 + w / 2, lat - 0.0003], lotSqft: 21_780, structureSqft: 3000 });
    expect(size.frontFeet).toBe(50);
    expect(size.twoStory).toBe(true);
    expect(size.acres).toBe(0.5);
  });
});

describe("messages", () => {
  const now = new Date("2026-11-30T19:00:00Z");
  const wants = readWants({ answers: { lit: "roofline" }, formName: "Christmas lights" });
  const price = priceLead(wants, { frontFeet: 52, twoStory: true, acres: 0.24 }, "x", false)!;

  it("writes the first message like Jordan's: intro, greeting, link alone, no price", () => {
    const m = proposalMessage({ firstName: "Debbie", isNew: true, now, wants, link: "https://app.jslandscapingmd.com/proposal/abc", price, deal: currentDeal(now) });
    expect(m.text.startsWith("Hi Debbie, this is Jace with J's Landscaping. I hope you had a great Thanksgiving weekend!")).toBe(true);
    expect(m.text).toContain("\n\nhttps://app.jslandscapingmd.com/proposal/abc\n\n");
    expect(m.text).toContain("Cyber Monday price is held until midnight tonight");
    expect(m.text).not.toMatch(/\$\d/);
    expect(m.text).toContain("send it back to you all lit up");
    expect(m.text).not.toContain("first week of December");
    expect(m.emailBody.endsWith("Thanks,\nJace Burgess\nJ's Landscaping")).toBe(true);
  });

  it("drops the intro for somebody who knows us", () => {
    const m = proposalMessage({ firstName: "Bill", isNew: false, now, wants, link: "L", price, deal: currentDeal(now) });
    expect(m.text).not.toContain("this is Jace");
  });

  it("asks for the address before any price", () => {
    expect(askAddressMessage({ firstName: "Ann", isNew: true, now, wants }).text).toContain("What's the street address");
  });

  it("moves the deadline on after Cyber Monday", () => {
    const later = new Date("2026-12-02T15:00:00Z");
    const d = currentDeal(later);
    expect(d.name).toBeNull();
    expect(d.endsAt.toISOString()).toBe("2026-12-06T04:59:00.000Z");
    expect(currentDeal(later, { name: "Holiday special", endsAt: "2026-12-10T04:59:00Z" }).name).toBe("Holiday special");
  });

  it("greets by the season", () => {
    expect(seasonalGreeting(new Date("2026-12-10T15:00:00Z"))).toContain("holiday season");
  });

  it("finds the town", () => {
    expect(townOf("520 Beards Hill Rd, Aberdeen, Maryland 21001")).toBe("Aberdeen");
  });

  it("reads the drafter's answer and never lets weed through", () => {
    expect(readReply('{"intent":"question","reply":"Yes, we clear weeds too"}')).toEqual({ intent: "question", reply: "Yes, we clear overgrowth too", change: null });
    expect(readReply("nope")).toBeNull();
  });
});

describe("lit-up and photo messages (Dec 7)", () => {
  const now = new Date("2026-12-07T13:00:00Z");
  const wants = readWants({ answers: { lit: "roofline" }, formName: "Christmas lights" });

  it("sends the picture with the link and no price", () => {
    const m = litUpMessage({ firstName: "Karen", isNew: true, now, wants, link: "https://app/p/x", deal: currentDeal(now), fromTheirPhoto: false });
    expect(m.text).toContain("Here's your house with the lights on");
    expect(m.text).toContain("\n\nhttps://app/p/x\n\n");
    expect(m.text).not.toMatch(/\$\d/);
  });

  it("asks for a photo when there's none online", () => {
    const m = askPhotoMessage({ firstName: "Karen", isNew: true, now, wants, street: "1413 Eagle Ridge Run" });
    expect(m.text).toContain("Could you text us a photo of the front of your house?");
    expect(m.emailBody).toContain("Could you send us a photo");
  });
});

describe("reply changes to the proposal (Dec 7)", () => {
  it("reads an add and a color from the draft", () => {
    const r = readReply('{"intent":"question","reply":"Done, updated.","change":{"add":["sides","nonsense"],"color":"Blue"}}')!;
    expect(r.change).toEqual({ add: ["sides"], color: "blue" });
    expect(readReply('{"intent":"question","reply":"Hi","change":null}')!.change).toBeNull();
  });
  it("prices the sides of the house and writes the color into the scope", () => {
    const house = { frontFeet: 52, twoStory: false, acres: 0.24, depthFeet: 30 };
    const front = priceLead({ kind: "lights", lights: ["roofline"], cleanup: [], other: false, phrase: "" }, house, "x", false)!;
    const both = priceLead({ kind: "lights", lights: ["roofline", "sides"], cleanup: [], other: false, phrase: "", color: "blue" }, house, "x", false)!;
    expect(sidesFeet(house)).toBe(63);
    expect(both.totalCents).toBeGreaterThan(front.totalCents);
    expect(both.areas.map((a) => a.key)).toEqual(["roofline", "sides"]);
    expect(both.areas[1].scopeText).toMatch(/^Blue Christmas lights/);
    expect(bulbWords(null)).toBe("Warm white");
  });
  it("keeps the storage rule at $75 a year", () => {
    expect(replySystemPrompt()).toMatch(/storage is \$75 a year/);
    expect(replySystemPrompt()).not.toMatch(/first week of December/);
  });
});

describe("landscape pre-book leads (auto closing, Dec 22)", () => {
  it("reads the yard design form as landscape, even with landscape lighting ticked", () => {
    const w = readWants({
      answers: { what_would_you_like_done: "Beds and plantings, landscape lighting", budget: "$10-20k" },
      formName: "2027 Yard Design Visit",
      adName: null,
      campaignName: "Spring 2027 landscape pre-book",
    });
    expect(w.kind).toBe("landscape");
  });

  it("still reads a Christmas lights form as lights", () => {
    const w = readWants({ answers: { where: "roofline" }, formName: "Christmas lights", adName: null, campaignName: null });
    expect(w.kind).toBe("lights");
  });

  it("asks a landscape lead for yard photos, never says they're on the schedule", () => {
    const wants = readWants({ answers: {}, formName: "Yard design", adName: null, campaignName: null });
    const ask = askYardPhotoMessage({ firstName: "Lisa", isNew: true, now: new Date("2026-12-28T15:00:00Z"), wants });
    expect(ask.text).toMatch(/photos/);
    expect(ask.text).toMatch(/Good, Better and Best/);
    const addr = askAddressMessage({ firstName: null, isNew: true, now: new Date("2026-12-28T15:00:00Z"), wants });
    expect(addr.text).toMatch(/street address/);
    expect(addr.emailSubject).toBe("Your free yard design");
    for (const m of [ask, addr, yardDesignMessage({ firstName: "Lisa" }), yardPhotosThanksMessage({ firstName: null })])
      expect(m.text).not.toMatch(/on (the|our) schedule/i);
  });
});
