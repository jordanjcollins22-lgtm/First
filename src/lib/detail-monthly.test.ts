import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  monthlyOffer,
  predictExpenses,
  referralDiscount,
  servicePnl,
  type DetailVehicle,
} from "@/lib/detail-quotes";

const suv: DetailVehicle = { key: "a", name: "Durango", type: "SUV" };
const truck: DetailVehicle = { key: "b", name: "Chevy", type: "Truck" };

describe("monthly plan price", () => {
  it("takes pctOff the one-time price, rounded to $5", () => {
    const s = mergeSettings({ monthly: { pctOff: 10 } });
    const o = monthlyOffer(s, [suv], 500)!;
    expect(o.oneTimeCents).toBe(20000);
    expect(o.cents).toBe(18000);
  });

  it("never drops Apex under 50%", () => {
    const s = mergeSettings({ monthly: { pctOff: 80 } });
    const o = monthlyOffer(s, [suv, truck], 500)!;
    expect(servicePnl(o.cents, predictExpenses(s, [suv, truck]), 500).ok).toBe(
      true,
    );
  });

  it("is off when switched off or there are no vehicles", () => {
    expect(
      monthlyOffer(mergeSettings({ monthly: { enabled: false } }), [suv], 500),
    ).toBeNull();
    expect(monthlyOffer(DEFAULT_SETTINGS, [], 500)).toBeNull();
  });
});

describe("referral", () => {
  it("defaults to $20 / $20 and names the referrer by first name", () => {
    const s = mergeSettings({});
    expect(s.referral).toEqual({
      enabled: true,
      friendOffCents: 2000,
      rewardCents: 2000,
    });
    const d = referralDiscount(s.referral, "Jerrett Smith");
    expect(d).toMatchObject({
      key: "referral",
      label: "Friend of Jerrett",
      kind: "dollars",
      amount: 2000,
    });
  });
});
