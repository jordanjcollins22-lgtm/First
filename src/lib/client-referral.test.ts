import { describe, expect, it } from "vitest";

import { cleanReferralCode, friendCreditFor, friendLink, makeReferralCode, shareMessage } from "./client-referral";

describe("client referral", () => {
  it("makes a code from the first name", () => {
    const code = makeReferralCode("Jane Kearney", () => 0);
    expect(code).toBe("jane-aaaa");
    expect(cleanReferralCode(code)).toBe(code);
  });

  it("falls back when there is no usable name", () => {
    expect(makeReferralCode("  ", () => 0)).toBe("friend-aaaa");
    expect(makeReferralCode("José", () => 0)).toBe("jose-aaaa");
  });

  it("only accepts codes of our shape", () => {
    expect(cleanReferralCode("JANE-K7QP")).toBe("jane-k7qp");
    expect(cleanReferralCode("drop table")).toBeNull();
    expect(cleanReferralCode("")).toBeNull();
  });

  it("builds the link and message", () => {
    const link = friendLink("https://app.example.com/", "jane-k7qp");
    expect(link).toBe("https://app.example.com/book?friend=jane-k7qp");
    expect(shareMessage({ link, business: "JS Landscaping" })).toContain("$50 off");
  });

  it("gives the friend credit once, on a big enough job", () => {
    expect(friendCreditFor({ referred: true, alreadyGiven: false, owedCents: 80000 })).toBe(5000);
    expect(friendCreditFor({ referred: true, alreadyGiven: true, owedCents: 80000 })).toBe(0);
    expect(friendCreditFor({ referred: false, alreadyGiven: false, owedCents: 80000 })).toBe(0);
    expect(friendCreditFor({ referred: true, alreadyGiven: false, owedCents: 20000 })).toBe(0);
  });
});
