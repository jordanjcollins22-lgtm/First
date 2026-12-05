import { describe, expect, it } from "vitest";

import { crewPay, payLabel } from "./crew-pay";

describe("crewPay", () => {
  it("is 38% of the labor, split over the areas", () => {
    const pay = crewPay([
      { priceCents: 34500, materialsCents: 0 },
      { priceCents: 19000, materialsCents: 0 },
    ]);
    expect(pay?.poolCents).toBe(20330);
    expect(pay?.areaCents).toEqual([13110, 7220]);
    // $535 of labor at $95 a tech-hour is 5.6 tech-hours, 2.8 hours for two techs.
    expect(pay?.budgetTechHours).toBe(5.6);
    expect(pay?.budgetCrewHours).toBe(2.8);
    expect(pay?.floorPerHour).toBe(15);
  });

  it("never pays on materials", () => {
    expect(crewPay([{ priceCents: 100000, materialsCents: 40000 }])?.poolCents).toBe(22800);
  });

  it("leaves a partner's area out", () => {
    const pay = crewPay([
      { priceCents: 50000, materialsCents: 0 },
      { priceCents: 50000, materialsCents: 0, performedBy: "partner" },
    ]);
    expect(pay?.areaCents).toEqual([19000, 0]);
  });

  it("pays on the discounted price", () => {
    expect(crewPay([{ priceCents: 50000, materialsCents: 0 }], 40000)?.poolCents).toBe(15200);
  });

  it("says nothing when no area has a price", () => {
    expect(crewPay([{ priceCents: null, materialsCents: 0 }])).toBeNull();
    expect(crewPay([])).toBeNull();
  });
});

describe("set pay", () => {
  it("pays what the office set for an area, the rest at 38%", async () => {
    const { readSetPay } = await import("./crew-pay");
    const set = readSetPay({ crewPayByArea: { "Whole yard": 10000, bad: "x" } });
    expect([...set]).toEqual([["Whole yard", 10000]]);
    const pay = crewPay([
      { priceCents: 22500, materialsCents: 900 },
      { priceCents: 20000, materialsCents: 0, setCents: set.get("Whole yard") },
    ]);
    expect(pay?.areaCents).toEqual([8208, 10000]);
    expect(pay?.poolCents).toBe(18208);
  });
});

describe("payLabel", () => {
  it("drops cents on whole dollars", () => {
    expect(payLabel(20330)).toBe("$203.30");
    expect(payLabel(7600)).toBe("$76");
  });
});
