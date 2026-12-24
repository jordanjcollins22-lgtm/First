import { describe, expect, it } from "vitest";
import { readZoneTag, zoneRuns, zoneTagFor, zoneTagLabel, zoneTitle } from "./zone-types";

describe("zoneTitle", () => {
  it("names a zone by number, type and subtype", () => {
    expect(zoneTitle(1, { type: "landscape-bed", subtype: "mulch" })).toBe("Zone 1: Landscape bed, mulch");
    expect(zoneTitle(2, { type: "lawn", subtype: "tall-fescue" })).toBe("Zone 2: Lawn, tall fescue");
  });

  it("names a run of zones and a change of material", () => {
    expect(zoneTitle([3, 4], { type: "landscape-bed", subtype: "rock", becoming: "mulch" })).toBe(
      "Zones 3-4: Landscape bed, rock becoming mulch",
    );
  });

  it("keeps just the type when the material is unknown, and just the number with no tag", () => {
    expect(zoneTitle(5, { type: "hard-surface", subtype: null })).toBe("Zone 5: Hard surface");
    expect(zoneTitle(6, null)).toBe("Zone 6");
  });
});

describe("zoneRuns", () => {
  it("joins neighbours that are the same thing", () => {
    const mulch = { type: "landscape-bed" as const, subtype: "mulch" };
    const change = { type: "landscape-bed" as const, subtype: "rock", becoming: "mulch" };
    const lawn = { type: "lawn" as const, subtype: null };
    expect(zoneRuns([mulch, change, change, lawn]).map((r) => r.title)).toEqual([
      "Zone 1: Landscape bed, mulch",
      "Zones 2-3: Landscape bed, rock becoming mulch",
      "Zone 4: Lawn",
    ]);
  });

  it("never joins untagged zones", () => {
    expect(zoneRuns([null, null]).map((r) => r.title)).toEqual(["Zone 1", "Zone 2"]);
  });
});

describe("readZoneTag", () => {
  it("drops anything that is not in the tree", () => {
    expect(readZoneTag({ type: "pool" })).toBeNull();
    expect(readZoneTag({ type: "lawn", subtype: "astroturf" })).toEqual({ type: "lawn", subtype: null });
    expect(readZoneTag("lawn")).toBeNull();
  });

  it("drops a becoming that is the same as what it is", () => {
    expect(readZoneTag({ type: "landscape-bed", subtype: "mulch", becoming: "mulch" })).toEqual({
      type: "landscape-bed",
      subtype: "mulch",
    });
  });
});

describe("zoneTagFor", () => {
  it("prefers a tag saved on the zone", () => {
    expect(
      zoneTagFor({ zoneTag: { type: "lawn", subtype: "clover" }, serviceTypeId: "landscape-bed", values: { material: "Mulch" } }),
    ).toEqual({ type: "lawn", subtype: "clover" });
  });

  it("reads a bed's material off its answers, including a change", () => {
    expect(zoneTagFor({ serviceTypeId: "landscape-bed", values: { material: "Mulch", existingMaterial: "None" } })).toEqual({
      type: "landscape-bed",
      subtype: "mulch",
    });
    expect(zoneTagFor({ serviceTypeId: "landscape-bed", values: { material: "Mulch", existingMaterial: "Rock" } })).toEqual({
      type: "landscape-bed",
      subtype: "rock",
      becoming: "mulch",
    });
  });

  it("sorts soft washing by the surface", () => {
    expect(zoneTagFor({ serviceTypeId: "soft-washing", values: { surface: "House" } })).toEqual({
      type: "structure",
      subtype: "house-wall",
    });
  });

  it("reads hand-typed proposals off their words", () => {
    expect(zoneTagFor({ serviceLabel: "Salting (prepaid)", zoneName: "Zone 1: Gravel road" })).toEqual({
      type: "hard-surface",
      subtype: "gravel",
    });
    expect(zoneTagFor({ serviceLabel: "Mulch", zoneName: "Zone 1: Front bed along the walkway" })).toEqual({
      type: "landscape-bed",
      subtype: "mulch",
    });
    expect(zoneTagFor({ serviceLabel: "Gutter cleaning" })).toEqual({ type: "structure", subtype: "gutters" });
    expect(zoneTagFor({ serviceLabel: "Permanent lights install", zoneName: "Zone 2: Upper front peak" })).toEqual({
      type: "structure",
      subtype: "roofline",
    });
    expect(zoneTagFor({ serviceLabel: "Paver patio repair" })).toEqual({ type: "hard-surface", subtype: "pavers" });
    expect(zoneTagFor({ serviceLabel: "Aeration & Overseeding" })).toEqual({ type: "lawn", subtype: null });
    expect(zoneTagFor({ serviceLabel: "Trimming", zoneName: "Zone 3" })).toEqual({ type: "landscape-bed", subtype: null });
  });

  it("says nothing when nothing fits", () => {
    expect(zoneTagFor({ serviceLabel: "Deer barrier", zoneName: "Where the deer walk down" })).toBeNull();
  });

  it("labels without the number", () => {
    expect(zoneTagLabel({ type: "structure", subtype: "gutters" })).toBe("Structure, gutters");
  });
});
