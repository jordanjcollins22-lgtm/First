import { describe, expect, it } from "vitest";

import { isLandingStep, isVisitId, summarizeLanding, type LandingStepRow } from "@/lib/landing-steps";

const row = (visit: string, step: string, ad: string | null = null, detail: string | null = null): LandingStepRow => ({
  visit_id: `visit-${visit}`,
  step,
  detail,
  ad,
  source: null,
});

describe("summarizeLanding", () => {
  it("counts each visit at every step up to the furthest it reached", () => {
    const s = summarizeLanding("salt", [
      row("a", "opened", "salting-a"),
      row("a", "pick", "salting-a"),
      row("b", "opened", "salting-b"),
      // c's "opened" never arrived, but reaching value means it opened and picked.
      row("c", "value", "salting-a"),
    ]);
    expect(s.visits).toBe(3);
    expect(s.steps.map((x) => x.reached)).toEqual([3, 2, 2, 1, 0, 0, 0]);
    expect(s.steps[1].pctOfPrevious).toBe(67);
    expect(s.biggestDrop).toEqual({ after: "Opened the page", lost: 1 });
    expect(s.byAd).toEqual([
      { ad: "salting-a", visits: 2, furthest: "Picked what to salt" },
      { ad: "salting-b", visits: 1, furthest: "Opened the page" },
    ]);
  });

  it("keeps errors out of the steps and lists them", () => {
    const s = summarizeLanding("junk", [
      row("a", "opened"),
      row("a", "error", null, "Add at least one photo"),
      row("b", "opened"),
      row("b", "error", null, "Add at least one photo"),
    ]);
    expect(s.visits).toBe(2);
    expect(s.errors).toEqual([{ detail: "Add at least one photo", count: 2 }]);
    expect(s.byAd).toEqual([{ ad: "No ad tag", visits: 2, furthest: "Opened the page" }]);
  });

  it("has no drop and no visits when nobody came", () => {
    const s = summarizeLanding("salt", []);
    expect(s.visits).toBe(0);
    expect(s.biggestDrop).toBeNull();
  });
});

describe("what a browser may write", () => {
  it("only takes the page's own steps", () => {
    expect(isLandingStep("salt", "pick")).toBe(true);
    expect(isLandingStep("salt", "photo")).toBe(false);
    expect(isLandingStep("junk", "error")).toBe(true);
  });
  it("only takes plain visit ids", () => {
    expect(isVisitId("3f2a1c9e-0b7d-4c1e-9a55-1b2c3d4e5f60")).toBe(true);
    expect(isVisitId("short")).toBe(false);
    expect(isVisitId("x'; drop table")).toBe(false);
  });
});
