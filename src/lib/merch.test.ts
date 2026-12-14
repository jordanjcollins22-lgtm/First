import { describe, expect, it } from "vitest";

import { checkMerchOrder, decodeLines, encodeLines, priceWithFee, MERCH_FEE_CENTS, MERCH_ITEMS } from "@/lib/merch";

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
    const r = checkMerchOrder({ lines: [{ item: "aop-hoodie-topo", size: "L", quantity: 2 }], recipient });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.recipient.state_code).toBe("MD");
  });

  it("rejects unknown items, bad sizes and bad quantities", () => {
    expect(checkMerchOrder({ lines: [{ item: "mug", size: "L", quantity: 1 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "aop-tee-topo", size: "XXS", quantity: 1 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "aop-tee-topo", size: "M", quantity: 0 }], recipient }).ok).toBe(false);
    expect(checkMerchOrder({ lines: [{ item: "aop-tee-topo", size: "M", quantity: 51 }], recipient }).ok).toBe(false);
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
      { item: "aop-hoodie-lights", size: "2XL", quantity: 3 },
      { item: "hat", size: "One size", quantity: 1 },
    ];
    expect(decodeLines(encodeLines(lines))).toEqual(lines);
  });
});

describe("all-over items", () => {
  it("every ordered shirt is an all-over print with front, back and pattern files", () => {
    const shirts = MERCH_ITEMS.filter((m) => m.id.startsWith("aop-"));
    expect(shirts).toHaveLength(20);
    for (const m of shirts) {
      expect(m.allOver?.front).toMatch(/^\/merch\/aop\//);
      expect(m.allOver?.back).toMatch(/^\/merch\/aop\//);
      expect(m.allOver?.pattern).toMatch(/^\/merch\/aop\//);
      expect(m.productSearch).toMatch(/^All-Over Print/);
    }
  });
});
