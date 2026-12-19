import { describe, expect, it } from "vitest";

import { cellOf, parseAddressQuery, hailColor, hailHistory, hailWords, HAIL_STEPS, parcelAddress, toDoorStatus, type HailData } from "./storm-map";

const data: HailData = {
  source: "test",
  grid: { north: 39.745, west: -76.585, dlat: 0.01, dlon: 0.01, rows: 39, cols: 52 },
  days: [
    { date: "2024-06-01", maxMm: 30, cells: [[20, 23, 30]] },
    { date: "2025-05-10", maxMm: 45, cells: [[20, 23, 45], [1, 1, 20]] },
  ],
};

describe("storm map", () => {
  it("finds the grid cell of a point and nothing outside the county box", () => {
    expect(cellOf(data.grid, 39.54, -76.35)).toEqual([20, 23]);
    expect(cellOf(data.grid, 40.5, -76.35)).toBeNull();
  });

  it("lists a house's hail newest first", () => {
    expect(hailHistory(data, 39.54, -76.35)).toEqual([
      { date: "2025-05-10", mm: 45 },
      { date: "2024-06-01", mm: 30 },
    ]);
    expect(hailHistory(data, 39.3, -76.35)).toEqual([]);
  });

  it("colors by size", () => {
    expect(hailColor(0)).toBe(HAIL_STEPS[0].color);
    expect(hailColor(10)).toBe(HAIL_STEPS[0].color);
    expect(hailColor(30)).toBe(HAIL_STEPS[3].color);
    expect(hailWords(45)).toBe("golf ball");
  });

  it("builds an address from county fields", () => {
    expect(parcelAddress({ P_ST_NO: 19, P_ST_NAME: "ATWOOD", P_ST_TYPE: "RD", P_CITY: "BEL AIR" })).toBe("19 Atwood Rd, Bel Air");
    expect(parcelAddress({ P_ST_NO: 0, P_ST_NAME: "ATWOOD" })).toBeNull();
    expect(toDoorStatus("bogus")).toBe("none");
  });

  it("reads a typed address", () => {
    expect(parseAddressQuery("19 Atwood Rd, Bel Air")).toEqual({ number: 19, street: "ATWOOD" });
    expect(parseAddressQuery("30 E Pennsylvania Ave")).toEqual({ number: 30, street: "PENNSYLVANIA" });
    expect(parseAddressQuery("12 Main St'; drop")).toEqual({ number: 12, street: "MAIN" });
    expect(parseAddressQuery("Main St")).toBeNull();
  });
});
