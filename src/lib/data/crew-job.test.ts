import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { readPhotoTaps, tapsFor } from "./crew-job";

describe("photo taps", () => {
  const zones = [
    { service: { photoMarkers: { "a.jpg": [{ x: 0.6, y: 0.48 }], "b.jpg": [{ x: 0.4, y: 0.5 }, { x: 2, y: 0.5 }] } } },
    { service: null },
    { service: { photoMarkers: { "c.jpg": "junk" } } },
  ];

  it("reads every tap off the site plan, keyed by photo", () => {
    const taps = readPhotoTaps(zones);
    expect(taps.get("a.jpg")).toEqual([{ x: 0.6, y: 0.48 }]);
    expect(taps.get("b.jpg")).toEqual([{ x: 0.4, y: 0.5 }]);
    expect(taps.has("c.jpg")).toBe(false);
  });

  it("gives a zone the taps for its own photos", () => {
    expect(tapsFor(["a.jpg", "z.jpg"], readPhotoTaps(zones))).toEqual({ "a.jpg": [{ x: 0.6, y: 0.48 }] });
  });

  it("copes with no site plan", () => {
    expect(readPhotoTaps(null).size).toBe(0);
  });
});

describe("areaMaterials", () => {
  it("takes salt off the salting area and line materials off their own area", async () => {
    const { areaMaterials } = await import("./crew-job");
    const zones = [
      { priceCents: 22500, serviceLabel: "Salting (prepaid)" },
      { priceCents: 20000, serviceLabel: "Leaf cleanup", lines: [{ materialCents: 500 }] },
    ];
    expect(areaMaterials(zones, { salting: [{ materialCents: 300, treatments: 3 }] })).toEqual([900, 500]);
  });

  it("shares estimate materials by price when no area carries its own", async () => {
    const { areaMaterials } = await import("./crew-job");
    expect(areaMaterials([{ priceCents: 30000 }, { priceCents: 10000 }], { costs: { materialsCents: 4000 } })).toEqual([3000, 1000]);
    expect(areaMaterials([{ priceCents: 30000 }], null)).toEqual([0]);
  });
});

describe("readCrewView", () => {
  it("reads the areas to leave off and the sheet title", async () => {
    const { readCrewView } = await import("./crew-job");
    const v = readCrewView({ crewHideAreas: ["Driveway and walkways", 3], crewTitle: " Leaf removal " });
    expect([...v.hideAreas]).toEqual(["Driveway and walkways"]);
    expect(v.title).toBe("Leaf removal");
    expect(readCrewView(null).hideAreas.size).toBe(0);
    expect(readCrewView(null).title).toBeNull();
  });
});
