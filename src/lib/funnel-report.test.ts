import { describe, expect, it } from "vitest";

import {
  BOOKING_PAGES,
  bookingBySource,
  bookingPeople,
  chainStats,
  estimateLinkPeople,
  linkFunnel,
  proposalFunnel,
  type StepEvent,
} from "@/lib/funnel-report";

const t = (min: number) => new Date(Date.UTC(2026, 10, 1, 12, min)).toISOString();

describe("chainStats", () => {
  it("counts reached, went on and stopped, and infers earlier pages from later ones", () => {
    const pages = [
      { id: "a", name: "A", what: "" },
      { id: "b", name: "B", what: "" },
      { id: "c", name: "C", what: "" },
    ];
    const chain = chainStats(pages, [
      { reached: [0, null, null] },
      { reached: [0, 60_000, null] },
      { reached: [0, null, 120_000] }, // B never written down, still got past it
    ]);
    expect(chain.rows.map((r) => r.reached)).toEqual([3, 2, 1]);
    expect(chain.rows.map((r) => r.stopped)).toEqual([1, 1, 0]);
    expect(chain.rows[0].wentOnPct).toBe(67);
    expect(chain.rows[0].medianMinutes).toBe(1);
    expect(chain.rows[2].wentOn).toBeNull();
    expect(chain.started).toBe(3);
    expect(chain.finished).toBe(1);
    expect(chain.worstPageId).toBe("a");
  });
});

describe("booking page people", () => {
  const visits = [
    { id: "v1", at: t(0), linkCode: "abc", affiliateSlug: "jace" },
    { id: "v2", at: t(1), linkCode: null, affiliateSlug: "patricia" },
    { id: "v3", at: t(2), linkCode: null, affiliateSlug: null },
  ];
  const events: StepEvent[] = [
    { step: "lead", visitId: "v1", jobId: "j1", at: t(3) },
    { step: "map_opened", visitId: null, jobId: "j1", at: t(3) },
    { step: "estimate_viewed", visitId: null, jobId: "j1", at: t(6) },
    { step: "paid", visitId: null, jobId: "j1", at: t(9) },
    { step: "details_shown", visitId: "v2", jobId: null, at: t(2) },
    // A job the team made: an estimate link, not the booking page.
    { step: "map_opened", visitId: null, jobId: "j9", at: t(4) },
    { step: "map_tapped", visitId: null, jobId: "j9", at: t(5) },
  ];

  it("follows a visit to its job and sorts by where they came from", () => {
    const people = bookingPeople(visits, events);
    const chain = chainStats(BOOKING_PAGES, people);
    expect(chain.rows.map((r) => r.reached)).toEqual([3, 2, 1, 1, 1, 1]);
    expect(chain.worstPageId).toBe("address");
    expect(bookingBySource(people)).toEqual([
      { source: "sent_link", label: "A link we sent or posted", opened: 1, leads: 1, paid: 1 },
      { source: "personal_link", label: "Someone's personal link", opened: 1, leads: 0, paid: 0 },
      { source: "direct", label: "Straight to the site", opened: 1, leads: 0, paid: 0 },
    ]);
  });

  it("counts estimate links the team sent apart from the booking page", () => {
    const people = estimateLinkPeople(events, new Set());
    expect(people).toHaveLength(1);
    expect(people[0].reached.slice(0, 3).map((x) => x != null)).toEqual([true, true, false]);
  });

  it("follows a sent link to its booking", () => {
    const people = bookingPeople(visits, events);
    const links = [
      { id: "l1", code: "abc", senderName: "Jace", kind: "comment", platform: "facebook", createdAt: t(-10), firstClickAt: null },
      { id: "l2", code: "zzz", senderName: "Jace", kind: "post", platform: "facebook", createdAt: t(-10), firstClickAt: null },
    ];
    const funnel = linkFunnel(links, new Map([["l1", t(-1)]]), people);
    expect(funnel.chain.rows.map((r) => r.reached)).toEqual([2, 1, 1, 1, 1]);
    expect(funnel.bySender).toEqual([{ label: "Jace", links: 2, clicked: 1, leads: 1, paid: 1 }]);
    expect(funnel.byKind.map((g) => g.label)).toEqual(["Comments on Facebook", "Posts on Facebook"]);
  });
});

describe("proposalFunnel", () => {
  it("counts sent, opened, price, accepted and paid, with how far down they read", () => {
    const proposals = [
      { id: "p1", status: "accepted", sentAt: t(0), respondedAt: t(30), paymentPathAt: t(31), paidAt: t(32) },
      { id: "p2", status: "declined", sentAt: t(0), respondedAt: t(20), paymentPathAt: null, paidAt: null },
      { id: "p3", status: "sent", sentAt: t(0), respondedAt: null, paymentPathAt: null, paidAt: null },
    ];
    const views = new Map([
      ["p1", t(5)],
      ["p2", t(6)],
    ]);
    const events = [
      { proposalId: "p1", kind: "section", target: "scope", seconds: 40, at: t(6) },
      { proposalId: "p1", kind: "section", target: "price", seconds: 20, at: t(7) },
      { proposalId: "p2", kind: "section", target: "scope", seconds: 10, at: t(7) },
    ];
    const funnel = proposalFunnel(proposals, views, events);
    expect(funnel.chain.rows.map((r) => r.reached)).toEqual([3, 2, 1, 1, 1, 1]);
    expect(funnel.declined).toBe(1);
    expect(funnel.sections.find((s) => s.id === "scope")).toMatchObject({ reached: 2, pctOfOpened: 100, medianSeconds: 25 });
    expect(funnel.sections.find((s) => s.id === "price")).toMatchObject({ reached: 1, pctOfOpened: 50 });
  });
});
