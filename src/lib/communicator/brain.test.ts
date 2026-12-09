import { describe, expect, it } from "vitest";

import { communicatorBrief, communicatorSystemPrompt, readDecision } from "./brain";
import { sopFor, sopForChannel } from "./sops";

describe("communicator brain", () => {
  it("uses each group A item's own SOP and a group SOP for the rest", () => {
    expect(sopFor(1).key).toBe("item-1");
    expect(sopFor(1).steps.some((s) => /comment/i.test(s))).toBe(true);
    expect(sopFor(1).steps.some((s) => /^trigger:/i.test(s))).toBe(false);
    expect(sopFor(48).key).toBe("D");
    expect(sopFor(46).key).toBe("E");
    expect(sopFor(null).key).toBe("TEXT");
  });

  it("puts the business facts and the SOP in front of the AI", () => {
    expect(communicatorSystemPrompt()).toContain("Harford County");
    const brief = communicatorBrief({
      where: "Facebook Page Comment (#1)",
      sop: sopFor(1),
      person: { name: "Pat", phone: null, email: null, newContact: true },
      clientFacts: [],
      history: [{ from: "client", channel: "text", body: "hi", at: "2026-12-09T14:00:00Z" }],
      said: "How much for mulch?",
      link: "https://facebook.com/x",
    });
    expect(brief).toContain("SOP TO FOLLOW: #1");
    expect(brief).toContain("How much for mulch?");
    expect(brief).toContain("THEM [text]");
  });

  it("reads the answer, holds empty replies and never lets the banned word through", () => {
    const d = readDecision('x {"understood":"wants beds cleaned","category":"new work","action":"reply","reply":"We can pull the weeds out.","escalateTo":"jace"} y');
    expect(d?.reply).toBe("We can pull the overgrowth out.");
    expect(d?.category).toBe("new work");
    expect(readDecision('{"action":"reply","reply":""}')?.action).toBe("hold");
    expect(readDecision('{"action":"explode"}')?.action).toBe("hold");
    expect(readDecision("not json")).toBeNull();
  });
});

it("inbox calls and emails get their own SOP", () => {
  expect(sopForChannel("Call").key).toBe("D");
  expect(sopForChannel("Email").key).toBe("E");
  expect(sopForChannel("SMS").key).toBe("TEXT");
});
