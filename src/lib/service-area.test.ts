import { describe, expect, it } from "vitest";

import { insideServiceArea, milesFromBelAir, serviceZone } from "@/lib/service-area";

describe("where we take work", () => {
  it("Harford is home", () => {
    expect(serviceZone(39.5359, -76.3483)).toBe("harford"); // Bel Air
    expect(serviceZone(39.4665, -76.2983)).toBe("harford"); // Abingdon
  });

  it("takes the nearby towns outside Harford (the Dundalk lead, Dec 8)", () => {
    expect(serviceZone(39.28109, -76.49804)).toBe("nearby"); // Dundalk
    expect(serviceZone(39.4126, -76.4636)).toBe("nearby"); // Perry Hall
    expect(serviceZone(39.4015, -76.6019)).toBe("nearby"); // Towson
    expect(serviceZone(39.3207, -76.4513)).toBe("nearby"); // Essex
    expect(serviceZone(39.607, -75.833)).toBe("nearby"); // Elkton
    expect(insideServiceArea(39.28109, -76.49804)).toBe(true);
  });

  it("leaves far-away places to a person", () => {
    expect(serviceZone(38.9784, -76.4922)).toBe("far"); // Annapolis
    expect(serviceZone(39.9526, -75.1652)).toBe("far"); // Philadelphia
    expect(insideServiceArea(39.7392, -104.9903)).toBe(false); // Denver
  });

  it("measures miles from Bel Air", () => {
    expect(Math.round(milesFromBelAir(39.28109, -76.49804))).toBe(19);
  });
});
