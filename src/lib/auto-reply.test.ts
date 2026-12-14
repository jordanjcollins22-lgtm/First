import { describe, expect, it } from "vitest";

import {
  autoReplyMode,
  bookingClientText,
  looksLikeAsk,
  firstNameOf,
  holdingReply,
  isAckOnly,
  isNight,
  leadStage,
  readAutoReply,
  replyProblem,
  staffAlertText,
} from "./auto-reply";

describe("autoReplyMode", () => {
  it("defaults to simple", () => {
    expect(autoReplyMode(undefined)).toBe("simple");
    expect(autoReplyMode("nonsense")).toBe("simple");
    expect(autoReplyMode("HOLD")).toBe("hold");
    expect(autoReplyMode("off")).toBe("off");
  });
});

describe("isAckOnly", () => {
  it("needs no answer for thanks, ok, emoji and reactions", () => {
    for (const t of ["ok", "Thanks!", "thank you so much", "👍", "Liked “See you Tuesday”", "Sounds good."]) expect(isAckOnly(t)).toBe(true);
  });
  it("answers real questions", () => {
    for (const t of ["ok when are you coming?", "How much for mulch?", "Thanks, can you also do the back yard?"]) expect(isAckOnly(t)).toBe(false);
  });
});

describe("isNight", () => {
  it("is night from 9 PM to 7 AM Maryland time", () => {
    expect(isNight(new Date("2026-12-07T03:00:00Z"))).toBe(true); // 10 PM EST
    expect(isNight(new Date("2026-12-07T11:30:00Z"))).toBe(true); // 6:30 AM
    expect(isNight(new Date("2026-12-07T13:00:00Z"))).toBe(false); // 8 AM
    expect(isNight(new Date("2026-12-07T01:30:00Z"))).toBe(false); // 8:30 PM
  });
});

describe("holdingReply", () => {
  it("is first person, short, and says morning at night", () => {
    expect(holdingReply({ firstName: "Dina", newContact: false, now: new Date("2026-12-07T15:00:00Z") })).toBe(
      "Hi Dina, thanks for your message! We'll get back to you shortly."
    );
    expect(holdingReply({ firstName: "Dina", newContact: false, now: new Date("2026-12-07T15:00:00Z"), midConversation: true })).toBe(
      "Got it, thanks! We'll get back to you shortly."
    );
    expect(holdingReply({ firstName: null, newContact: true, now: new Date("2026-12-07T04:00:00Z") })).toContain("first thing in the morning");
  });
});

describe("firstNameOf", () => {
  it("skips caller-ID capitals and numbers", () => {
    expect(firstNameOf("WILLIA LISSAUER")).toBeNull();
    expect(firstNameOf("+14105551234")).toBeNull();
    expect(firstNameOf("dina Burgess")).toBe("Dina");
  });
});

describe("readAutoReply", () => {
  it("reads the JSON even with text around it", () => {
    expect(readAutoReply('```json\n{"action":"hold","reply":"","topic":"complaint","for_team":"Call her"}\n```')).toEqual({
      action: "hold",
      reply: "",
      topic: "complaint",
      forTeam: "Call her",
    });
    expect(readAutoReply("no idea")).toBeNull();
    expect(readAutoReply('{"action":"maybe"}')).toBeNull();
  });
});

describe("replyProblem", () => {
  const facts = "proposal sent $1,250\nproposal link https://app.jslandscapingmd.com/proposal/abc";
  it("passes a grounded answer", () => {
    expect(replyProblem("Your proposal is $1,250. You can pay here:\nhttps://app.jslandscapingmd.com/proposal/abc", facts)).toBeNull();
  });
  it("stops made-up amounts, outside links, third person and weed", () => {
    expect(replyProblem("That would be about $400 for the front beds.", facts)).toMatch(/amount/);
    expect(replyProblem("Book here: https://calendly.com/xyz thanks", facts)).toMatch(/link/);
    expect(replyProblem("Jace will get right back to them.", facts)).toBe("third person");
    expect(replyProblem("We can pull the weeds this week, sure.", facts)).toBe("says weed");
  });
});

describe("leadStage", () => {
  const base = { totalCents: null, depositCents: null, paid: false, visitBooked: false };
  it("says where somebody stopped", () => {
    expect(leadStage({ ...base, steps: ["lead", "map_opened", "map_tapped"] }).words).toBe("marked the map but didn't get a price");
    expect(leadStage({ ...base, steps: ["lead", "map_opened"] }).words).toBe("left their details but didn't mark the map");
    expect(leadStage({ ...base, steps: ["lead", "map_sent", "estimate_viewed"], totalCents: 40000, depositCents: 13400 }).words).toBe(
      "saw their price ($400) and didn't pay a deposit"
    );
    expect(leadStage({ ...base, steps: ["lead", "estimate_viewed", "pay_started"], totalCents: 40000, depositCents: 13400 }).words).toBe(
      "started to pay the $134 deposit and didn't finish"
    );
  });
  it("is done once paid or booked", () => {
    expect(leadStage({ ...base, steps: ["lead"], paid: true }).done).toBe(true);
    expect(leadStage({ ...base, steps: ["lead"], visitBooked: true }).done).toBe(true);
  });
});

describe("texts", () => {
  it("tells the team what was said and what we sent", () => {
    const t = staffAlertText({ who: "Ann", said: "My lights are out", weReplied: "Hi Ann, thanks for your message!", forTeam: "Send a tech", link: "https://x" });
    expect(t).toContain("NEEDS YOU: Ann");
    expect(t).toContain("To do: Send a tech");
    expect(staffAlertText({ who: "Ann", said: "hi", weReplied: null, forTeam: null, link: "l", again: true })).toContain("STILL NEEDS A REPLY");
  });
  it("thanks a website booking with the visit time", () => {
    expect(bookingClientText({ firstName: "Sam", kind: "visit", visitWhen: "Tue Dec 9 at 10 AM" })).toContain("free evaluation Tue Dec 9 at 10 AM");
  });
});

describe("closing messages get no holding reply", () => {
  it("treats a closing or a no as nothing to answer", () => {
    expect(looksLikeAsk(["We have it taken care of. Thank you."])).toBe(false);
    expect(looksLikeAsk(["Ok. Thank you."])).toBe(false);
    expect(looksLikeAsk(["We went with another company, thanks"])).toBe(false);
    expect(looksLikeAsk(["Tree removal $1500 without stump, $1800 with stump"])).toBe(false);
  });
  it("still holds a real question or request", () => {
    expect(looksLikeAsk(["When are you coming out?"])).toBe(true);
    expect(looksLikeAsk(["Can you send me the payment link"])).toBe(true);
    expect(looksLikeAsk(["Need a quote for leaf removal"])).toBe(true);
  });
  it("reads the team action", () => {
    expect(readAutoReply('{"action":"team","reply":"","topic":"declined","for_team":"close it"}')?.action).toBe("team");
  });
});
