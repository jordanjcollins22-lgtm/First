import { describe, expect, it } from "vitest";

import { junkHoldingMessage, junkProposalMessage, needsHandPrice, priceJunk, readJunkReading, type JunkReading } from "./junk-removal";

const base: JunkReading = { load: "quarter", extraFullLoads: 0, items: ["couch", "2 boxes"], mattresses: 0, tires: 0, freonAppliances: 0, tvs: 0, heavy: false, hazardous: false, unclear: false, access: null };

describe("readJunkReading", () => {
  it("reads the model's JSON, even with words around it", () => {
    const r = readJunkReading('Here you go: {"load":"half","extra_full_loads":3,"items":["sofa"],"mattresses":2,"tires":0,"freon_appliances":1,"tvs":0,"heavy":false,"hazardous":false,"unclear":false,"access":"basement"}');
    expect(r).toMatchObject({ load: "half", extraFullLoads: 0, mattresses: 2, freonAppliances: 1, access: "basement" });
  });
  it("keeps extra loads only on a full load", () => {
    expect(readJunkReading('{"load":"full","extra_full_loads":2}')?.extraFullLoads).toBe(2);
  });
  it("refuses an unknown size or no JSON", () => {
    expect(readJunkReading('{"load":"huge"}')).toBeNull();
    expect(readJunkReading("no idea")).toBeNull();
  });
});

describe("priceJunk", () => {
  it("prices the load", () => {
    const p = priceJunk(base);
    expect(p.totalCents).toBe(27_500);
    expect(p.scopeText).toContain("couch, 2 boxes");
  });
  it("adds the disposal fees", () => {
    const p = priceJunk({ ...base, mattresses: 2, freonAppliances: 1 });
    expect(p.totalCents).toBe(27_500 + 8_000 + 5_000);
    expect(p.extras.map((e) => e.key)).toEqual(["mattresses", "freonAppliances"]);
  });
  it("adds extra full loads", () => {
    expect(priceJunk({ ...base, load: "full", extraFullLoads: 1 }).totalCents).toBe(72_500 + 65_000);
  });
  it("every tier stays above the crew rate plus the dump", () => {
    for (const load of ["item", "eighth", "quarter", "half", "three_quarter", "full"] as const) {
      const p = priceJunk({ ...base, load });
      expect(p.totalCents).toBeGreaterThan(p.costCents);
    }
  });
});

describe("needsHandPrice", () => {
  it("sends heavy, hazardous and unclear jobs to a person", () => {
    expect(needsHandPrice(null)).toBeTruthy();
    expect(needsHandPrice({ ...base, heavy: true })).toMatch(/weight/);
    expect(needsHandPrice({ ...base, hazardous: true })).toBeTruthy();
    expect(needsHandPrice({ ...base, unclear: true })).toBeTruthy();
    expect(needsHandPrice(base)).toBeNull();
  });
});

describe("messages", () => {
  it("puts the link on its own line with no price, and says who we are once", () => {
    const m = junkProposalMessage({ firstName: "Dana", isNew: true, link: "https://x/proposal/abc" });
    expect(m.text).toContain("\n\nhttps://x/proposal/abc\n\n");
    expect(m.text).toContain("JS Junk Removal");
    expect(m.text).not.toMatch(/\$/);
    expect(junkHoldingMessage({ firstName: "Dana", isNew: false }).text).not.toContain("this is Jace");
  });
});
