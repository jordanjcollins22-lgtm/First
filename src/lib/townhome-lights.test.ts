import { describe, expect, it } from "vitest";

import { dollars, isInstallDay, isTownhomePackage, townhomeOrderLabel, townhomeTotalCents } from "./townhome-lights";

describe("townhome lights special", () => {
  it("charges the advertised flat prices", () => {
    expect(townhomeTotalCents("roofline", false)).toBe(24_900);
    expect(townhomeTotalCents("roofline_plus", false)).toBe(34_900);
    expect(townhomeTotalCents("roofline", true)).toBe(34_800);
    expect(townhomeTotalCents("roofline_plus", true)).toBe(44_800);
  });

  it("only takes packages and days it knows", () => {
    expect(isTownhomePackage("roofline")).toBe(true);
    expect(isTownhomePackage("whole_house")).toBe(false);
    expect(isInstallDay("any")).toBe(true);
    expect(isInstallDay("2026-12-25")).toBe(false);
  });

  it("reads plainly", () => {
    expect(dollars(24_900)).toBe("$249");
    expect(townhomeOrderLabel("roofline", true)).toBe("Front roofline, with takedown");
  });
});
