import { describe, expect, it } from "vitest";

import { CAR_CENTS, describePick, MIN_TREATMENT_CENTS, priceHouse, typicalHouse, type HouseSize } from "@/lib/salt-house";

const house = (d: number, w: number, s: number): HouseSize => ({
  drivewaySqft: d,
  walkwaysSqft: w,
  sidewalkSqft: s,
  measured: { driveway: true, walkways: true, sidewalk: true },
});

describe("priceHouse", () => {
  it("lands a typical house near the confirmed flat prices", () => {
    const typical = house(1700, 200, 250);
    expect(priceHouse(typical, { parts: ["driveway"], cars: 0 })!.perTreatmentCents).toBe(8_500);
    expect(priceHouse(typical, { parts: ["walkways", "sidewalk"], cars: 0 })!.perTreatmentCents).toBe(6_000);
    expect(priceHouse(typical, { parts: ["driveway", "walkways", "sidewalk"], cars: 0 })!.perTreatmentCents).toBe(10_000);
  });

  it("charges a bigger driveway more and a small one less", () => {
    const big = priceHouse(house(2_480, 0, 0), { parts: ["driveway"], cars: 0 })!.perTreatmentCents;
    const small = priceHouse(house(630, 0, 0), { parts: ["driveway"], cars: 0 })!.perTreatmentCents;
    expect(big).toBeGreaterThan(small);
    expect(small).toBeGreaterThanOrEqual(MIN_TREATMENT_CENTS);
  });

  it("adds the cars on top, each visit", () => {
    const without = priceHouse(house(1700, 200, 250), { parts: ["driveway"], cars: 0 })!;
    const two = priceHouse(house(1700, 200, 250), { parts: ["driveway"], cars: 2 })!;
    expect(two.perTreatmentCents - without.perTreatmentCents).toBe(2 * CAR_CENTS);
    expect(two.carsCents).toBe(2 * CAR_CENTS);
  });

  it("maps the parts onto the order's surface", () => {
    const h = house(1700, 200, 250);
    expect(priceHouse(h, { parts: ["driveway"], cars: 0 })!.surface).toBe("driveway");
    expect(priceHouse(h, { parts: ["sidewalk"], cars: 0 })!.surface).toBe("sidewalks");
    expect(priceHouse(h, { parts: ["driveway", "sidewalk"], cars: 0 })!.surface).toBe("both");
  });

  it("prices nothing when nothing is ticked", () => {
    expect(priceHouse(house(1700, 200, 250), { parts: [], cars: 2 })).toBeNull();
  });

  it("holds an odd measurement inside sane bounds", () => {
    const huge = priceHouse(house(90_000, 0, 0), { parts: ["driveway"], cars: 0 })!;
    expect(huge.sqft).toBe(6_000);
  });
});

describe("describePick", () => {
  it("says what was bought, the sizes and the cars, and flags typical sizes", () => {
    expect(describePick(house(1700, 200, 0), { parts: ["driveway", "walkways"], cars: 1 })).toBe(
      "driveway 1,700 sq ft, walkways and steps 200 sq ft, dig out 1 car",
    );
    expect(describePick(typicalHouse(), { parts: ["driveway"], cars: 0 })).toContain("typical size");
  });
});
