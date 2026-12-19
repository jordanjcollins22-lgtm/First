import { describe, expect, it } from "vitest";

import { SWAP_NIGHTS, TREE_OPTIONS, bookableNights, easternDate, nightLabel, treeOption } from "./overnight-tree";

describe("overnight tree", () => {
  it("prices the 7 ft Fraser at $629 and only goes up to 8 ft", () => {
    expect(treeOption("7-fraser")?.cents).toBe(62900);
    expect(TREE_OPTIONS).toHaveLength(6);
    expect(Math.max(...TREE_OPTIONS.map((t) => t.height))).toBe(8);
    expect(treeOption("9-fraser")).toBeNull();
  });

  it("runs swap nights Dec 11 to 23", () => {
    expect(SWAP_NIGHTS[0]).toBe("2026-12-11");
    expect(SWAP_NIGHTS.at(-1)).toBe("2026-12-23");
    expect(nightLabel("2026-12-11")).toBe("Fri, Dec 11");
  });

  it("never offers tonight, since the kit goes out the day before", () => {
    // 11 PM Dec 12 in Maryland is already Dec 13 in UTC.
    const lateDec12 = new Date("2026-12-13T04:00:00Z");
    expect(easternDate(lateDec12)).toBe("2026-12-12");
    const nights = bookableNights(lateDec12);
    expect(nights[0]).toBe("2026-12-13");
    expect(nights).not.toContain("2026-12-12");
    expect(bookableNights(new Date("2026-12-24T15:00:00Z"))).toEqual([]);
  });
});
