import { describe, expect, it } from "vitest";

import { isSendWindow, nextTouch, type CadenceFacts } from "./cadence";
import { fill } from "./messages";
import { decideLead, decideProposal, type LeadCase, type ProposalCase } from "./plan";
import { sortReply } from "./sort-reply";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// Tuesday Jan 12 2027, 10 AM ET.
const NOW = new Date("2027-01-12T15:00:00Z");

const facts = (over: Partial<CadenceFacts> = {}): CadenceFacts => ({
  sentAt: new Date(NOW.getTime() - 2 * HOUR),
  firstOpenAt: null,
  lastOpenAt: null,
  done: new Set(),
  lastTouchAt: null,
  lastClientAt: null,
  objectionAt: null,
  outOfSeason: false,
  expiresAt: null,
  ...over,
});

const proposal = (over: Partial<ProposalCase> = {}): ProposalCase => ({
  id: "p1",
  status: "sent",
  name: "Mary Smith",
  job: "mulch and bed edging",
  link: "https://app.jslandscapingmd.com/proposal/abc",
  sentAt: new Date(NOW.getTime() - 4 * DAY),
  expiresAt: null,
  firstOpenAt: null,
  lastOpenAt: null,
  outOfSeason: false,
  noOutreach: false,
  clientMessages: [],
  past: [],
  ...over,
});

describe("send window", () => {
  it("only 8 AM to 8 PM ET, never Sunday or Christmas", () => {
    expect(isSendWindow(NOW)).toBe(true);
    expect(isSendWindow(new Date("2027-01-12T12:30:00Z"))).toBe(false); // 7:30 AM ET
    expect(isSendWindow(new Date("2027-01-13T01:30:00Z"))).toBe(false); // 8:30 PM ET
    expect(isSendWindow(new Date("2027-01-10T16:00:00Z"))).toBe(false); // Sunday
    expect(isSendWindow(new Date("2026-12-25T16:00:00Z"))).toBe(false);
  });
});

describe("cadence", () => {
  it("texts an hour after the first open", () => {
    const step = nextTouch(facts({ firstOpenAt: new Date(NOW.getTime() - 70 * 60_000) }), NOW);
    expect(step.kind === "touch" && step.touch.key).toBe("T1");
  });
  it("never sends twice in one day", () => {
    const step = nextTouch(facts({ sentAt: new Date(NOW.getTime() - 3 * DAY), lastTouchAt: new Date(NOW.getTime() - HOUR) }), NOW);
    expect(step.kind).toBe("wait");
  });
  it("pauses two days after a reply", () => {
    const step = nextTouch(facts({ sentAt: new Date(NOW.getTime() - 5 * DAY), lastTouchAt: new Date(NOW.getTime() - 3 * DAY), lastClientAt: new Date(NOW.getTime() - DAY) }), NOW);
    expect(step.kind).toBe("wait");
  });
  it("skips touches whose moment has long passed instead of catching up all at once", () => {
    const step = nextTouch(facts({ sentAt: new Date(NOW.getTime() - 22 * DAY) }), NOW);
    expect(step.kind === "touch" && step.touch.key).toBe("W21");
  });
  it("lights after Christmas get the next-year note", () => {
    const step = nextTouch(facts({ outOfSeason: true }), NOW);
    expect(step.kind === "touch" && step.touch.key).toBe("NEXT_YEAR");
  });
  it("expired proposals go to the team", () => {
    expect(nextTouch(facts({ expiresAt: new Date(NOW.getTime() - HOUR) }), NOW).kind).toBe("expired");
  });
});

describe("reply sorter", () => {
  it.each([
    ["STOP", "opt_out"],
    ["please don't text me again", "opt_out"],
    ["Too expensive for us right now", "price"],
    ["Let me talk to my husband", "spouse"],
    ["We went with someone else", "hired_other"],
    ["maybe in the spring", "later"],
    ["No thanks", "soft_no"],
    ["Let's do it!", "yes"],
    ["Thanks!", "ack"],
    ["Do you haul away the old mulch?", "question"],
  ])("%s -> %s", (text, kind) => {
    expect(sortReply(text)).toBe(kind);
  });
  it("reads 1/2/3 only after the close-out text", () => {
    expect(sortReply("1", { afterCloseOut: true })).toBe("yes");
    expect(sortReply("3", { afterCloseOut: true })).toBe("soft_no");
    expect(sortReply("1")).toBe("other");
  });
  it("cancel the job is not an opt-out", () => {
    expect(sortReply("can we cancel the second visit?")).not.toBe("opt_out");
  });
});

describe("closer on a proposal", () => {
  it("one objection try on a soft no, then closes", () => {
    const msg = { id: "m1", at: new Date(NOW.getTime() - HOUR), body: "No thanks", channel: "SMS" };
    const first = decideProposal(proposal({ clientMessages: [msg] }), NOW);
    expect(first?.action).toBe("send");
    expect(first?.replyKind).toBe("soft_no");
    const second = decideProposal(
      proposal({
        clientMessages: [msg, { id: "m2", at: new Date(NOW.getTime() - 10 * 60_000), body: "No, we're good", channel: "SMS" }],
        past: [{ stepKey: "REPLY:m1", at: new Date(NOW.getTime() - 50 * 60_000), action: "send", replyKind: "soft_no" }],
      }),
      NOW,
    );
    expect(second?.action).toBe("close_lost");
  });
  it("STOP ends everything", () => {
    const d = decideProposal(proposal({ clientMessages: [{ id: "m1", at: new Date(NOW.getTime() - HOUR), body: "STOP", channel: "SMS" }] }), NOW);
    expect(d?.action).toBe("stop");
    const after = decideProposal(proposal({ past: [{ stepKey: "REPLY:m1", at: NOW, action: "stop", replyKind: "opt_out" }] }), new Date(NOW.getTime() + 10 * DAY));
    expect(after).toBeNull();
  });
  it("accepted hands to operations once", () => {
    expect(decideProposal(proposal({ status: "accepted" }), NOW)?.action).toBe("close_won");
    expect(decideProposal(proposal({ status: "accepted", past: [{ stepKey: "WON", at: NOW, action: "close_won", replyKind: null }] }), NOW)).toBeNull();
  });
  it("day 5 is the smaller-first-step text, with no price in it", () => {
    const d = decideProposal(proposal({ sentAt: new Date(NOW.getTime() - 5 * DAY - HOUR), past: [{ stepKey: "E1", at: new Date(NOW.getTime() - 2 * DAY), action: "send", replyKind: null }] }), NOW);
    expect(d?.stepKey).toBe("T3");
    expect(d?.message).toMatch(/^Hi Mary,/);
    expect(d?.message).not.toMatch(/\$/);
  });
  it("tagged no-outreach is never worked", () => {
    expect(decideProposal(proposal({ noOutreach: true, status: "accepted" }), NOW)).toBeNull();
  });
});

describe("closer on a lead", () => {
  const lead = (over: Partial<LeadCase> = {}): LeadCase => ({
    id: "l1",
    status: "new",
    name: "Tom",
    createdAt: new Date(NOW.getTime() - HOUR),
    hasAddress: false,
    hasWhat: true,
    hasPhotos: false,
    photosOptional: false,
    inServiceArea: null,
    firstTouchSent: false,
    noOutreach: false,
    replyChannel: "sms",
    clientMessages: [],
    past: [],
    ...over,
  });
  it("asks for the address first", () => {
    expect(decideLead(lead(), NOW)?.stepKey).toBe("ASK:ask_address");
  });
  it("doesn't repeat the capture system's first message", () => {
    expect(decideLead(lead({ firstTouchSent: true }), NOW)).toBeNull();
  });
  it("hands a complete lead to be priced", () => {
    expect(decideLead(lead({ hasAddress: true, hasPhotos: true }), NOW)?.action).toBe("team_task");
  });
  it("nudges on day 1 when they go quiet", () => {
    const d = decideLead(lead({ createdAt: new Date(NOW.getTime() - 2 * DAY), past: [{ stepKey: "ASK:ask_address", at: new Date(NOW.getTime() - 26 * HOUR), action: "send", replyKind: null }] }), NOW);
    expect(d?.stepKey).toBe("NUDGE:1");
  });
});

describe("fill", () => {
  it("drops the greeting cleanly without a name", () => {
    expect(fill("Hi {first}, any questions on the {job}?", { name: null, job: "mulch", link: null })).toBe("Any questions on the mulch?");
  });
});

describe("text consent", () => {
  const base = { stepKey: "T3", action: "send" as const, stage: "following_up" as const, channel: "sms" as const, subject: null, message: "Hi Mary, smaller step?", replyKind: null, forTeam: "", reason: "day 5", fitWithAi: false };
  it("an unprompted text without consent goes by email", async () => {
    const { applyTextConsent } = await import("./consent");
    expect(applyTextConsent(base, { sms: "unknown", hasEmail: true }).channel).toBe("email");
  });
  it("no consent and no email = a person follows up", async () => {
    const { applyTextConsent } = await import("./consent");
    expect(applyTextConsent(base, { sms: "unknown", hasEmail: false }).action).toBe("team_task");
  });
  it("granted texts go, and replies to their message always go", async () => {
    const { applyTextConsent } = await import("./consent");
    expect(applyTextConsent(base, { sms: "granted", hasEmail: false }).channel).toBe("sms");
    expect(applyTextConsent({ ...base, stepKey: "REPLY:m1" }, { sms: "unknown", hasEmail: false }).channel).toBe("sms");
  });
  it("opted out = no text at all", async () => {
    const { applyTextConsent } = await import("./consent");
    expect(applyTextConsent({ ...base, stepKey: "REPLY:m1" }, { sms: "revoked", hasEmail: true }).action).toBe("none");
  });
});
