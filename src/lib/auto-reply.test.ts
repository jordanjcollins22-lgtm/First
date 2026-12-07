import { describe, expect, it } from "vitest";

import {
  autoReplyMode,
  bookingClientText,
  firstNameOf,
  holdingReply,
  isAckOnly,
  isNight,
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
