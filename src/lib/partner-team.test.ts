import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, mergeTeam, nextRep, REP_COLORS } from "@/lib/partner-team";

describe("partner team", () => {
  it("starts with the starter roles and no reps or applicants", () => {
    const t = mergeTeam(null);
    expect(t.roles.map((r) => r.name)).toEqual(DEFAULT_ROLES.map((r) => r.name));
    expect(t.reps).toEqual([]);
    expect(t.applicants).toEqual([]);
  });

  it("cleans what's saved", () => {
    const t = mergeTeam({
      roles: [{ name: "Sales", steps: ["a", "", 3], people: ["Jo"] }, { name: "" }],
      reps: [{ name: "Chris", color: "bad" }],
      applicants: [{ name: "Al", stage: "Nope" }],
    });
    expect(t.roles).toHaveLength(1);
    expect(t.roles[0].steps).toEqual(["a"]);
    expect(t.reps[0].color).toBe(REP_COLORS[0]);
    expect(t.applicants[0].stage).toBe("Applied");
  });

  it("hands a booking to the rep with the fewest upcoming", () => {
    const reps = mergeTeam({ reps: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }).reps;
    expect(nextRep(reps, { a: 2, b: 1 })?.id).toBe("b");
    expect(nextRep(reps, {})?.id).toBe("a");
    expect(nextRep([], {})).toBeNull();
  });
});
