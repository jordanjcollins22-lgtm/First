import { describe, expect, it } from "vitest";

import { checkMerchOrder, decodeLines, encodeLines, priceWithFee, MERCH_FEE_CENTS } from "@/lib/merch";

const recipient = {
  name: "Jordan",
  address1: "1 Main St",
  city: "Bel Air",
  state_code: "md",
  zip: "21014",
  email: "a@b.co",
};

describe("merch pricing", () => {
  it("adds exactly one dollar to Printful's total", () => {
    expect(MERCH_FEE_CENTS).toBe(100);
    expect(priceWithFee("41.27")).toBe(4227);
    expect(priceWithFee(10)).toBe(1100);
  });

  it("refuses a missing or zero total", () => {
    expect(() => priceWithFee("")).toThrow();
    expect(() => priceWithFee("0.00")).toThrow();
  });
});

describe("checkMerchOrder", () => {
  it("accepts a good order and uppercases the state", () => {
    const r = checkMerchOrder({ lines: [{ item: "hoodie", size: "L", quantity: 2 }], recipient });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.recipient.state_code).toBe("MD");
  });

  it("rejects unknown items, bad sizes and bad quantities", () => {
    expect(checkMerchOrder({ lines: [{ item: "mug", size: "L", quantity: 1 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "tee", size: "XXS", quantity: 1 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "tee", size: "M", quantity: 0 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "tee", size: "M", quantity: 51 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [], recipient }).ok).toBe(false);
  });

  it("needs a real address and email", () => {
    const line = [{ item: "hat", size: "One size", quantity: 1 }];
    expect(checkMerchOrder({ lines: line, recipient: { ...recipient, zip: "abc" } }).ok).toBe(false);
    expect(checkMerchOrder({ lines: line, recipient: { ...recipient, email: "nope" } }).ok).toBe(false);
    expect(checkMerchOrder({ lines: line, recipient: { ...recipient, name: "" } }).ok).toBe(false);
  });
});

describe("metadata encoding", () => {
  it("round-trips lines, including sizes with spaces", () => {
    const lines = [
      { item: "hoodie" as const, size: "2XL", quantity: 3 },
      { item: "hat" as const, size: "One size", quantity: 1 },
    ];
    expect(decodeLines(encodeLines(lines))).toEqual(lines);
  });
});
