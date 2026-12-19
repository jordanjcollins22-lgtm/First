import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARTNER_BOOKING,
  isBookable,
  mergePartnerBooking,
  openPartnerDays,
  referrerFor,
} from "@/lib/partner-booking";

// Fri Dec 18 2026, 4 PM Eastern.
const NOW = new Date("2026-12-18T21:00:00Z");

describe("partner booking slots", () => {
  it("offers only working days from tomorrow, each with its start times", () => {
    const days = openPartnerDays(mergePartnerBooking({}), [], NOW);
    // Mon/Wed/Fri by default: the first is Mon Dec 21.
    expect(days[0].label).toBe("Mon, Dec 21");
    expect(days.map((d) => d.date).slice(0, 3)).toEqual(["2026-12-21", "2026-12-23", "2026-12-25"]);
    expect(days[0].times.map((t) => t.time)).toEqual(["10:00", "12:00", "14:00"]);
    expect(days[0].times[0].label).toBe("10:00 AM");
  });

  it("never offers a time someone already has", () => {
    const days = openPartnerDays(mergePartnerBooking({}), ["2026-12-21 10:00", "2026-12-21 12:00"], NOW);
    expect(days[0].times.map((t) => t.time)).toEqual(["14:00"]);
  });

  it("drops a day once every time on it is taken", () => {
    const days = openPartnerDays(
      mergePartnerBooking({}),
      ["2026-12-21 10:00", "2026-12-21 12:00", "2026-12-21 14:00"],
      NOW,
    );
    expect(days[0].date).toBe("2026-12-23");
  });

  it("skips days off", () => {
    const days = openPartnerDays(mergePartnerBooking({ blockedDates: ["2026-12-21"] }), [], NOW);
    expect(days[0].date).toBe("2026-12-23");
  });

  it("refuses times that aren't offered", () => {
    const s = mergePartnerBooking({});
    expect(isBookable(s, "2026-12-21", "10:00", NOW)).toBe(true);
    expect(isBookable(s, "2026-12-21", "11:00", NOW)).toBe(false);
    expect(isBookable(s, "2026-12-22", "10:00", NOW)).toBe(false); // Tuesday
    expect(isBookable(s, "2026-12-18", "10:00", NOW)).toBe(false); // today
    expect(isBookable(s, "nope", "10:00", NOW)).toBe(false);
  });
});

describe("partner booking settings", () => {
  it("fills in anything missing or bad", () => {
    const s = mergePartnerBooking({ days: [9, 2, 2], times: ["25:00", "09:00"], notifyEmail: "x", brandColor: "red" });
    expect(s.days).toEqual([2]);
    expect(s.times).toEqual(["09:00"]);
    expect(s.notifyEmail).toBe("");
    expect(s.brandColor).toBe(DEFAULT_PARTNER_BOOKING.brandColor);
  });

  it("knows the affiliate code", () => {
    const s = mergePartnerBooking({});
    expect(referrerFor(s, "JS")?.name).toBe("JS Landscaping");
    expect(referrerFor(s, "other")).toBeNull();
    expect(referrerFor(s, null)).toBeNull();
  });
});

describe("pipeline", () => {
  it("reads old and unknown statuses safely", async () => {
    const { toStatus, stageOf } = await import("@/lib/partner-booking");
    expect(toStatus("done")).toBe("inspected");
    expect(toStatus("sold")).toBe("sold");
    expect(toStatus("weird")).toBe("booked");
    expect(toStatus("cancelled")).toBe("cancelled");
    expect(stageOf("sold").label).toBe("Sold");
  });
});
