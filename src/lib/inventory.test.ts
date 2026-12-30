import { describe, expect, it } from "vitest";

import { available, cleanInitials, ledgerChange, pickOrder, pickStatusOf, stepsFor } from "./inventory";

describe("inventory rules", () => {
  it("cleans initials", () => {
    expect(cleanInitials(" j.c. ")).toBe("JC");
    expect(cleanInitials("12")).toBeNull();
    expect(cleanInitials("abcdef")).toBe("ABCD");
  });

  it("matches the Schedule columns", () => {
    expect(stepsFor("material")).toEqual(["ordered", "on_shelf", "pallet", "returned"]);
    expect(stepsFor("tool")).toEqual(["pallet", "returned"]);
  });

  it("is picked only when every line is on the pallet", () => {
    const t = "2026-12-31T12:00:00Z";
    expect(pickStatusOf([])).toBe("open");
    expect(pickStatusOf([{ kind: "tool", pallet_at: t, returned_at: null }, { kind: "material", pallet_at: null, returned_at: null }])).toBe("open");
    expect(pickStatusOf([{ kind: "tool", pallet_at: t, returned_at: null }])).toBe("picked");
    expect(pickStatusOf([{ kind: "tool", pallet_at: t, returned_at: t }])).toBe("returned");
  });

  it("writes signed ledger changes", () => {
    expect(ledgerChange("on_shelf", 6, null)).toEqual({ kind: "receive", qty: 6 });
    expect(ledgerChange("pallet", 6, null)).toEqual({ kind: "pick", qty: -6 });
    expect(ledgerChange("returned", 1, 1)).toEqual({ kind: "return", qty: 1 });
    expect(ledgerChange("returned", 6, 0)).toBeNull();
    expect(ledgerChange("ordered", 6, null)).toBeNull();
  });

  it("has no available number until counted", () => {
    expect(available(0, 2, false)).toBeNull();
    expect(available(5, 2, true)).toBe(3);
  });

  it("sorts the pick path by shelf, unlabeled last", () => {
    const out = pickOrder([
      { shelf: null, sort: 0 },
      { shelf: "B2", sort: 1 },
      { shelf: "A10", sort: 2 },
      { shelf: "A2", sort: 3 },
    ]);
    expect(out.map((l) => l.shelf)).toEqual(["A2", "A10", "B2", null]);
  });
});
