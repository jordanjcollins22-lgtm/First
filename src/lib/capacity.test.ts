import { describe, expect, it } from "vitest";

import { hoursLabel, jobTime, productiveHours, teamCapacity } from "./capacity";

describe("productiveHours", () => {
  it("is 80% of the budgeted hours", () => {
    expect(productiveHours(20)).toBe(16);
    expect(productiveHours(5.6)).toBe(4.5);
  });
});

describe("jobTime", () => {
  it("splits the budget over the two techs when nobody is assigned", () => {
    const t = jobTime(20, 0)!;
    expect(t.budgetedHours).toBe(20);
    expect(t.productiveHours).toBe(16);
    expect(t.otherHours).toBe(4);
    expect(t.crewSize).toBe(2);
    expect(t.crewIsDefault).toBe(true);
    expect(t.hoursEach).toBe(10);
  });

  it("goes down when a third person is assigned, and the budget stays the same", () => {
    const t = jobTime(20, 3)!;
    expect(t.budgetedHours).toBe(20);
    expect(t.crewIsDefault).toBe(false);
    expect(t.hoursEach).toBe(6.7);
  });

  it("goes up for one person alone", () => {
    expect(jobTime(20, 1)!.hoursEach).toBe(20);
  });

  it("lists 1 to 4 people", () => {
    expect(jobTime(12, 2)!.byCrewSize).toEqual([
      { people: 1, hoursEach: 12 },
      { people: 2, hoursEach: 6 },
      { people: 3, hoursEach: 4 },
      { people: 4, hoursEach: 3 },
    ]);
  });

  it("is nothing without a budget", () => {
    expect(jobTime(0, 2)).toBeNull();
    expect(jobTime(null, 2)).toBeNull();
  });
});

describe("teamCapacity", () => {
  it("2 techs at 40 hrs give 64 productive hours a week", () => {
    const c = teamCapacity(2, 60);
    expect(c.budgetedHours).toBe(80);
    expect(c.productiveHours).toBe(64);
    expect(c.bookedProductiveHours).toBe(48);
    expect(c.load).toBe(0.75);
    expect(c.peopleNeeded).toBe(2);
    expect(c.toHire).toBe(0);
  });

  it("says how many to hire when booked work is over capacity", () => {
    // 150 budgeted hours booked = 120 productive; each tech gives 32 productive.
    const c = teamCapacity(2, 150);
    expect(c.peopleNeeded).toBe(4);
    expect(c.toHire).toBe(2);
  });
});

describe("hoursLabel", () => {
  it("reads plainly", () => {
    expect(hoursLabel(6.666)).toBe("6.7 hrs");
    expect(hoursLabel(1)).toBe("1 hr");
    expect(hoursLabel(10)).toBe("10 hrs");
  });
});
