import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOOKING,
  mergeBooking,
  mergeSettings,
  openDays,
  slotLabel,
  timeLabel,
} from "@/lib/detail-quotes";

describe("Apex booking", () => {
  // Tue Dec 15 2026, 1 PM Eastern.
  const now = new Date("2026-12-15T18:00:00Z");

  it("offers working days from tomorrow, minus taken times", () => {
    const days = openDays(
      { ...DEFAULT_BOOKING, days: [1, 2, 3, 4, 5, 6], times: ["08:00", "13:00"], daysAhead: 7 },
      ["2026-12-16 08:00", "2026-12-17 08:00", "2026-12-17 13:00"],
      now,
    );
    expect(days.map((d) => d.date)).toEqual([
      "2026-12-16",
      "2026-12-18",
      "2026-12-19",
      "2026-12-21",
      "2026-12-22",
    ]);
    expect(days[0].times).toEqual(["13:00"]);
    expect(days[0].label).toBe("Wed, Dec 16");
  });

  it("labels slots", () => {
    expect(timeLabel("13:00")).toBe("1:00 PM");
    expect(timeLabel("00:30")).toBe("12:30 AM");
    expect(slotLabel("2026-12-19 08:00")).toBe("Sat, Dec 19 at 8:00 AM");
  });

  it("defaults and cleans saved settings", () => {
    expect(mergeSettings({}).booking).toEqual(DEFAULT_BOOKING);
    expect(
      mergeBooking({ days: [7, 2, 2, -1], times: ["25:00", "09:00"], daysAhead: 500 }),
    ).toEqual({ days: [2], times: ["09:00"], daysAhead: 90, notifyEmail: "jace@apexshinemobile.com" });
  });
});
