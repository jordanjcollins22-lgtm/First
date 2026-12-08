import { describe, expect, it } from "vitest";

import { coverPosition } from "@/lib/printful";

describe("coverPosition", () => {
  it("fills a tall narrow sleeve without stretching, centred", () => {
    const p = coverPosition({ width: 4500, height: 5400 }, { width: 1000, height: 3000 });
    expect(p.height).toBe(3000);
    expect(p.width).toBe(2500);
    expect(p.left).toBe(-750);
    expect(p.top).toBe(0);
  });

  it("fills a wide panel", () => {
    const p = coverPosition({ width: 4500, height: 5400 }, { width: 6000, height: 3000 });
    expect(p.width).toBe(6000);
    expect(p.height).toBe(7200);
    expect(p.top).toBe(-2100);
  });
});
