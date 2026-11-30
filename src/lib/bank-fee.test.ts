import { describe, expect, it } from "vitest";
import { bankFeeCents } from "./bank-fee";

describe("bankFeeCents", () => {
  it("is 0.8% of the amount", () => {
    expect(bankFeeCents(45000)).toBe(360);
  });
  it("never goes above $5", () => {
    expect(bankFeeCents(200000)).toBe(500);
  });
  it("is nothing on nothing", () => {
    expect(bankFeeCents(0)).toBe(0);
  });
});
