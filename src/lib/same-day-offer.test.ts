import { describe, expect, it } from "vitest";

import {
  countdown,
  dropOffer,
  endOfBusinessDay,
  freeSaltingOwed,
  isOverdue,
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
