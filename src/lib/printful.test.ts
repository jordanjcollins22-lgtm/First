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

import { isFrontPanel, isBackPanel } from "@/lib/printful";

describe("all-over panels", () => {
  it("puts the logo art on the body panels only", () => {
    expect(isFrontPanel("front")).toBe(true);
    expect(isFrontPanel("default")).toBe(true); // the all-over tee calls its front "default"
    expect(isFrontPanel("front_dtfabric")).toBe(true);
    expect(isFrontPanel("sleeve_left_front")).toBe(false);
    expect(isFrontPanel("hood_front")).toBe(false);
    expect(isBackPanel("back")).toBe(true);
    expect(isBackPanel("hood_back")).toBe(false);
  });
});
