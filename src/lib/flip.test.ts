import { describe, expect, it } from "vitest";

import { canMove, dollars, listingCopy, marginFor, moveProblem, profitOf, sellStats, type FlipItem } from "./flip";

const base: FlipItem = {
  id: "1",
  status: "found",
  title: "Push mower",
  category: "Equipment",
  description: "",
  photos: [],
  sourceUrl: "",
  sellerName: "",
  location: "Bel Air",
  askingPrice: 100,
  resaleEstimate: 220,
  repairEstimate: 30,
  offerAmount: null,
  sellerCounter: null,
  meetupAt: null,
  meetupPlace: "",
  boughtPrice: null,
  boughtAt: null,
  repairSpent: 0,
  otherCosts: 10,
  listPrice: null,
  listingTitle: "",
  listingText: "",
  listings: [],
  offers: [],
  soldPrice: null,
  soldTo: "",
  soldAt: null,
  notes: "",
  addedByName: "",
  updatedAt: "",
};

describe("money", () => {
  it("reads dollar amounts people type", () => {
    expect(dollars("$1,250")).toBe(1250);
    expect(dollars("")).toBeNull();
    expect(dollars("abc")).toBeNull();
    expect(dollars(-5)).toBeNull();
  });
  it("price check counts repairs and other costs", () => {
    const m = marginFor(base, 100);
    expect(m.profit).toBe(220 - 100 - 30 - 10);
    expect(m.verdict).toBe("great");
    expect(marginFor({ ...base, resaleEstimate: null }, 100).verdict).toBe("unknown");
  });
  it("real repair spend replaces the estimate once it's bigger", () => {
    expect(marginFor({ ...base, repairSpent: 80 }, 100).repairs).toBe(80);
  });
  it("profit is sale minus everything put in", () => {
    expect(profitOf({ ...base, boughtPrice: 90, repairSpent: 25, soldPrice: 200 })).toBe(200 - 90 - 25 - 10);
    expect(profitOf(base)).toBeNull();
  });
});

describe("the loop", () => {
  it("only moves in order", () => {
    expect(canMove("found", "negotiating")).toBe(true);
    expect(canMove("found", "sold")).toBe(false);
    expect(canMove("listed", "sold")).toBe(true);
  });
  it("asks for the number each step needs", () => {
    expect(moveProblem(base, "negotiating", {})).toBe("Enter your offer.");
    expect(moveProblem(base, "negotiating", { offerAmount: 80 })).toBeNull();
    expect(moveProblem({ ...base, status: "negotiating" }, "bought", {})).toBe("Enter what you paid.");
    expect(moveProblem({ ...base, status: "bought" }, "listed", { listPrice: 200 })).toBeNull();
    expect(moveProblem({ ...base, status: "listed" }, "sold", {})).toBe("Enter what it sold for.");
  });
  it("adds up what we hold and what we've made", () => {
    const s = sellStats([
      { ...base, status: "bought", boughtPrice: 90 },
      { ...base, id: "2", status: "sold", boughtPrice: 50, soldPrice: 150 },
    ]);
    expect(s).toMatchObject({ holding: 1, holdingCost: 100, sold: 1, revenue: 150, profit: 90 });
  });
  it("builds listing text to paste", () => {
    expect(listingCopy({ ...base, listPrice: 200, listingText: "Starts first pull." })).toBe("Push mower\n\n$200\n\nStarts first pull.\n\nPickup: Bel Air");
  });
});
