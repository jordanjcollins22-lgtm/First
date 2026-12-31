import { describe, expect, it } from "vitest";

import { PLAN_CALENDAR, PLAN_SIZES, planPrice, planSizeFor, techMinutesPerYear, TARGET_MARGIN } from "@/lib/weekly-plan";

describe("weekly plan", () => {
  it("covers all 52 weeks of the year", () => {
    expect(PLAN_CALENDAR.reduce((sum, w) => sum + w.weeks, 0)).toBe(52);
  });

  it("clears the target margin on both ways of paying, every size", () => {
    for (const size of PLAN_SIZES) {
      const price = planPrice(size);
      expect(price.yearMargin).toBeGreaterThanOrEqual(TARGET_MARGIN);
      expect(price.monthlyMargin).toBeGreaterThan(price.yearMargin);
      expect(price.yearCents).toBe(price.monthlyCents * 10);
      expect(price.monthlyCents % 500).toBe(0);
    }
  });

  it("sizes by lawn, and leaves past an acre to a person", () => {
    expect(planSizeFor(4_000)?.key).toBe("small");
    expect(planSizeFor(10_000)?.key).toBe("medium");
    expect(planSizeFor(50_000)).toBeNull();
  });

  it("holds more time for bigger yards", () => {
    const minutes = PLAN_SIZES.map(techMinutesPerYear);
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
  });

});
