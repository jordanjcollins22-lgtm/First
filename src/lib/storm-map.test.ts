import { describe, expect, it } from "vitest";

import {
  cellOf,
  hailColor,
  hailHistory,
  hailWords,
  HAIL_STEPS,
  milesBetween,
  parcelAddress,
  parseAddressQuery,
  toDoorStatus,
  windColor,
  windMph,
  windNear,
  windWords,
  WIND_STEPS,
  type HailData,
  type WindData,
} from "./storm-map";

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

describe("wind", () => {
  const wind: WindData = {
    source: "test",
    reports: [
      { date: "2023-07-28", utc: "2023-07-28T23:50:00", lat: 39.5346, lng: -76.3469, mph: 70, measured: false, kind: "Wind", place: "Bel Air", text: "Trees down" },
      { date: "2024-08-03", utc: "2024-08-03T21:27:00", lat: 39.5205, lng: -76.3112, mph: null, measured: false, kind: "Wind", place: "Glenwood", text: "" },
      { date: "2023-04-22", utc: "2023-04-22T19:19:00", lat: 39.488, lng: -76.4289, mph: null, measured: false, kind: "Tornado", place: "Fallston", text: "EF0" },
    ],
  };

  it("measures miles", () => {
    expect(milesBetween(39.5346, -76.3469, 39.5346, -76.3469)).toBe(0);
    expect(milesBetween(39.5, -76.35, 39.51, -76.35)).toBeCloseTo(0.69, 1);
  });

  it("lists reports near a house, newest first, with distance", () => {
    const near = windNear(wind, 39.53, -76.34);
    expect(near.map((r) => r.date)).toEqual(["2024-08-03", "2023-07-28"]);
    expect(near[1].miles).toBeLessThan(1);
    expect(windNear(wind, 39.7, -76.1)).toEqual([]);
  });

  it("scores and words wind", () => {
    expect(windMph(wind.reports[1])).toBe(58);
    expect(windMph(wind.reports[2])).toBe(90);
    expect(windColor(0)).toBe(HAIL_STEPS[0].color);
    expect(windColor(58)).toBe(WIND_STEPS[1].color);
    expect(windWords(wind.reports[0])).toBe("70 mph est.");
    expect(windWords(wind.reports[1])).toBe("Damaging wind");
    expect(windWords(wind.reports[2])).toBe("Tornado");
  });
});
