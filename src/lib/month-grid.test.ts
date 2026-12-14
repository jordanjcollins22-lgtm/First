import { describe, expect, it } from "vitest";

import { monthGrid, monthKey } from "./month-grid";

describe("monthGrid", () => {
  it("is one month in whole weeks, Monday first", () => {
    const g = monthGrid("2026-12");
    expect(g.from).toBe("2026-12-01");
    expect(g.to).toBe("2026-12-31");
    expect(g.days[0]).toBe("2026-11-30");
    expect(g.days[g.days.length - 1]).toBe("2027-01-03");
    expect(g.days.length % 7).toBe(0);
    expect(g.title).toBe("December 2026");
    expect(g.prev).toBe("2026-11");
    expect(g.next).toBe("2027-01");
  });

  it("takes only a real month from the link", () => {
    expect(monthKey("2027-02", "2026-12-01")).toBe("2027-02");
    expect(monthKey("2027-13", "2026-12-01")).toBe("2026-12");
    expect(monthKey(undefined, "2026-12-01")).toBe("2026-12");
  });
});
