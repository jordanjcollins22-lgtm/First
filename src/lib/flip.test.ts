import { describe, expect, it } from "vitest";

import {
  acceptAndDeliver,
  acceptCounter,
  finishJob,
  haulHome,
  makeOffer,
  marginFor,
  meetAndPay,
  newState,
  parseState,
  publish,
  repair,
  sellerFloor,
  sellerReply,
  tick,
  worthOf,
  OFFER_EVERY_MS,
  type FlipItem,
  type FlipState,
} from "./flip";

const item: FlipItem = {
  id: "item-1",
  title: "Push mower",
  category: "Equipment",
  description: "Runs, needs a new blade.",
  photos: ["a.jpg"],
  askingPrice: 100,
  resaleValue: 220,
  repairCost: 30,
  condition: "Needs work",
  size: 2,
  location: "Bel Air",
};

function ok(r: ReturnType<typeof makeOffer>): FlipState {
  if (!r.ok) throw new Error(r.message);
  return r.state;
}

describe("seller", () => {
  it("takes the asking price and anything at or over the floor", () => {
    expect(sellerReply(item, 100, 0).kind).toBe("accepted");
    expect(sellerReply(item, sellerFloor(item), 0)).toMatchObject({ kind: "accepted", price: sellerFloor(item) });
  });
  it("counters close offers, never below the floor", () => {
    const floor = sellerFloor(item);
    const r = sellerReply(item, Math.ceil(floor * 0.9), 0);
    expect(r.kind).toBe("countered");
    if (r.kind === "countered") expect(r.price).toBeGreaterThanOrEqual(floor);
  });
  it("walks after three lowballs", () => {
    let s = newState();
    s = ok(makeOffer(s, item, 10, 0));
    s = ok(makeOffer(s, item, 10, 0));
    s = ok(makeOffer(s, item, 10, 0));
    expect(s.deals[0].status).toBe("walked");
    expect(makeOffer(s, item, 100, 0).ok).toBe(false);
  });
});

describe("the whole flip", () => {
  it("buys, hauls, fixes, lists, gets offers and sells", () => {
    let s = newState();
    s = ok(makeOffer(s, item, 100, 0));
    const deal = s.deals[0];
    expect(deal.status).toBe("accepted");
    s = ok(meetAndPay(s, deal.id, item));
    expect(s.cash).toBe(150);
    expect(s.bought).toContain(item.id);
    const uid = s.owned[0].uid;
    s = ok(haulHome(s, uid));
    expect(s.owned[0].where).toBe("garage");
    expect(worthOf(s.owned[0])).toBeLessThan(220);
    s = ok(repair(s, uid));
    expect(worthOf(s.owned[0])).toBe(220);
    s = ok(publish(s, uid, { title: "Push mower, new blade", description: "Starts first pull. ".repeat(8), price: 220 }, 1000));
    s = tick(s, 1000 + OFFER_EVERY_MS * 40);
    const offers = s.owned[0].listing!.offers;
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((o) => o.amount <= 220)).toBe(true);
    // Same time, same offers: catch-up is repeatable.
    expect(tick(s, 1000 + OFFER_EVERY_MS * 40)).toBe(s);
    const before = s.cash;
    s = ok(acceptAndDeliver(s, uid, offers[0].id, 5000));
    expect(s.owned).toHaveLength(0);
    expect(s.sold).toHaveLength(1);
    expect(s.cash).toBeGreaterThan(before);
  });

  it("won't let you pay without the cash", () => {
    let s = { ...newState(), cash: 20 };
    s = ok(makeOffer(s, item, 100, 0));
    expect(meetAndPay(s, s.deals[0].id, item).ok).toBe(false);
  });

  it("accepts a counter", () => {
    const floor = sellerFloor(item);
    let s = ok(makeOffer(newState(), item, Math.ceil(floor * 0.9), 0));
    s = ok(acceptCounter(s, s.deals[0].id, 1));
    expect(s.deals[0].status).toBe("accepted");
  });
});

describe("jobs and saves", () => {
  it("pays for a job and locks higher ones", () => {
    const s = ok(finishJob(newState(), "lawn-starter"));
    expect(s.cash).toBe(285);
    expect(finishJob(newState(), "haul-estate").ok).toBe(false);
  });
  it("starts fresh from a bad save", () => {
    expect(parseState(null).cash).toBe(250);
    expect(parseState({ version: 9 }).cash).toBe(250);
  });
  it("margin counts repairs and gas", () => {
    const m = marginFor(item, 100);
    expect(m.profit).toBe(220 - 100 - 30 - 24);
    expect(m.verdict).toBe("great");
  });
});
