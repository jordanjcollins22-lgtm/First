import { describe, expect, it } from "vitest";

import {
  countdown,
  markUpCents,
  markUpProposal,
  dropOffer,
  endOfBusinessDay,
  freeSaltingOwed,
  isOverdue,
  noFreeSalting,
  offerEndsAt,
  offerLive,
  readSameDay,
  sameDayDiscountCents,
  sameDayReason,
  takeOffer,
  withSameDay,
} from "./same-day-offer";

describe("same-day offer", () => {
  it("ends at midnight Eastern on the day it was sent", () => {
    // 3 PM Eastern on Dec 7 (EST, UTC-5) ends 5 AM UTC Dec 8.
    expect(endOfBusinessDay(new Date("2026-12-07T20:00:00Z")).toISOString()).toBe("2026-12-08T05:00:00.000Z");
    // 11:30 PM Eastern Dec 7 is already Dec 8 in UTC, still the 7th here.
    expect(endOfBusinessDay(new Date("2026-12-08T04:30:00Z")).toISOString()).toBe("2026-12-08T05:00:00.000Z");
    // Summer time (EDT, UTC-4).
    expect(endOfBusinessDay(new Date("2027-06-01T15:00:00Z")).toISOString()).toBe("2027-06-02T04:00:00.000Z");
  });

  it("leaves proposals sent before the start alone", () => {
    expect(offerEndsAt("2026-12-06T13:10:36Z")).toBeNull();
    expect(offerEndsAt(null)).toBeNull();
    expect(offerEndsAt("2026-12-06T14:00:00Z")).not.toBeNull();
  });

  it("is live only while sent, unanswered and before midnight", () => {
    const p = { status: "sent", sent_at: "2026-12-07T14:00:00Z", options: null };
    expect(offerLive(p, new Date("2026-12-07T23:00:00Z"))).not.toBeNull();
    expect(offerLive(p, new Date("2026-12-08T05:00:00Z"))).toBeNull();
    expect(offerLive({ ...p, status: "accepted" }, new Date("2026-12-07T23:00:00Z"))).toBeNull();
    expect(offerLive({ ...p, status: "needs_approval" }, new Date("2026-12-07T23:00:00Z"))).toBeNull();
  });

  it("is never live on a proposal with the deal switched off", () => {
    const p = { status: "sent", sent_at: "2026-12-07T14:00:00Z", options: { noSameDay: true } };
    expect(offerLive(p, new Date("2026-12-07T23:00:00Z"))).toBeNull();
    expect(offerLive({ ...p, options: { noSameDay: false } }, new Date("2026-12-07T23:00:00Z"))).not.toBeNull();
  });

  it("takes 10% off what they owe and puts it back exactly when dropped", () => {
    expect(sameDayDiscountCents(76500)).toBe(7650);
    const now = new Date("2026-12-07T18:00:00Z");
    const record = takeOffer({ owedCents: 76500, previousReason: null, endsAt: new Date("2026-12-08T05:00:00Z"), now });
    expect(record.status).toBe("pending");
    expect(sameDayReason(null)).toBe("10% off for booking the same day");
    expect(sameDayReason("Neighbor discount")).toBe("Neighbor discount, plus 10% off for booking the same day");

    const options = withSameDay({ addons: [] }, record);
    expect(readSameDay(options)).toEqual(record);
    expect(isOverdue(record, new Date("2026-12-08T04:59:00Z"))).toBe(false);
    expect(isOverdue(record, new Date("2026-12-08T05:00:00Z"))).toBe(true);

    const dropped = dropOffer(record, 76.5 + 50, "midnight", new Date("2026-12-08T06:00:00Z"));
    expect(dropped.discountAmount).toBe(50);
    expect(dropped.record.status).toBe("dropped");
    expect(freeSaltingOwed(dropped.record, true)).toBe(false);
  });

  it("owes the free salting once paid, until it is used", () => {
    const record = takeOffer({ owedCents: 50000, previousReason: null, endsAt: new Date("2026-12-08T05:00:00Z"), now: new Date() });
    expect(freeSaltingOwed(record, false)).toBe(false);
    expect(freeSaltingOwed(record, true)).toBe(true);
    expect(freeSaltingOwed({ ...record, saltingUsedAt: "2027-01-10T12:00:00Z" }, true)).toBe(false);
    expect(readSameDay({ sameDay: { status: "weird" } })).toBeNull();
  });

  it("counts down", () => {
    expect(countdown(10_000_000, 0)).toBe("2h 46m 40s");
    expect(countdown(65_000, 0)).toBe("1m 05s");
    expect(countdown(0, 1)).toBe("");
  });
});

describe("same-day price bump", () => {
  it("bumps each price to old / 0.9, rounded up to $5", () => {
    expect(markUpCents(119500)).toBe(133000);
    expect(markUpCents(24500)).toBe(27500);
    expect(markUpCents(19500)).toBe(22000);
    expect(markUpCents(17500)).toBe(19500);
    expect(markUpCents(0)).toBe(0);
  });

  it("bumps areas, total, packages and add-ons once", () => {
    const now = new Date("2026-12-07T15:00:00Z");
    const out = markUpProposal(
      {
        total_cost: 1195,
        scope_snapshot: [{ zoneName: "Roof", priceCents: 119500 }],
        options: { addons: [{ key: "a", priceCents: 24500 }, { key: "b", areas: [{ key: "x", priceCents: 10000 }, { key: "y", priceCents: 5000 }] }] },
      },
      now
    )!;
    expect(out.total_cost).toBe(1330);
    expect((out.scope_snapshot as { priceCents: number }[])[0].priceCents).toBe(133000);
    const addons = out.options.addons as { priceCents: number }[];
    expect(addons[0].priceCents).toBe(27500);
    expect(addons[1].priceCents).toBe(11500 + 6000);
    expect(markUpProposal({ total_cost: 1330, scope_snapshot: [], options: out.options }, now)).toBeNull();
  });

  it("keeps a hand-entered total that is not the sum of its areas", () => {
    const out = markUpProposal({ total_cost: 900, scope_snapshot: [{ priceCents: 50000 }, { priceCents: 50000 }], options: null }, new Date())!;
    expect(out.total_cost).toBe(1000);
  });
});

describe("standard light prices after a bump", () => {
  it("carry over from before the bump", async () => {
    const { standardAreas } = await import("./proposal-addons");
    const out = markUpProposal(
      { total_cost: 500, scope_snapshot: [], options: { addons: [{ key: "christmas-lights", name: "Christmas lights", savedAt: "2026-12-07", areas: [{ key: "roof", name: "Roofline", priceCents: 45000 }] }] } },
      new Date()
    )!;
    expect(standardAreas([out.options])?.[0].priceCents).toBe(45000);
  });
});

describe("free salting switched off", () => {
  it("reads the switch from the proposal's options", () => {
    expect(noFreeSalting({ noFreeSalting: true })).toBe(true);
    expect(noFreeSalting({})).toBe(false);
    expect(noFreeSalting(null)).toBe(false);
  });

  it("takes the 10% with no salting, and keeps the 0 when read back", () => {
    const now = new Date("2026-12-12T15:00:00Z");
    const record = takeOffer({ owedCents: 1200000, previousReason: null, endsAt: new Date("2026-12-13T05:00:00Z"), now, noSalting: true });
    expect(record.discountCents).toBe(120000);
    expect(record.freeSaltings).toBe(0);
    const back = readSameDay({ sameDay: record });
    expect(back?.freeSaltings).toBe(0);
    expect(freeSaltingOwed(back, true)).toBe(false);
  });
});
