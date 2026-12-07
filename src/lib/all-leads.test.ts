import { describe, expect, it } from "vitest";

import { mergeLeads, phoneKey, type LeadSignal } from "./all-leads";

const base = (s: Partial<LeadSignal>): LeadSignal => ({ source: "App", name: null, phone: null, email: null, cameIn: "2026-11-30T12:00:00Z", ...s });

describe("mergeLeads", () => {
  it("joins the same person from the app, an ad form and HighLevel by phone, email or contact", () => {
    const leads = mergeLeads(
      [
        base({ source: "Facebook ad", name: "Steven Richter", phone: "(443) 555-0100", customerId: "c1", href: "/clients/c1", cameIn: "2026-12-01T01:00:00Z" }),
        base({ source: "HighLevel", name: "Steven R", phone: "+14435550100", ghlContactId: "g1", cameIn: "2026-11-29T00:00:00Z" }),
        base({ source: "HighLevel calendar", ghlContactId: "g1", bookings: [{ at: "2026-12-03T15:00:00Z", kind: "visit", what: "Estimate" }] }),
        base({ source: "Booked online", name: "Other Person", email: "o@x.com" }),
      ],
      "2026-12-01"
    );
    expect(leads).toHaveLength(2);
    const steven = leads.find((l) => l.name === "Steven Richter")!;
    expect(steven.name).toBe("Steven Richter");
    expect(steven.sources).toEqual(["Facebook ad", "HighLevel", "HighLevel calendar"]);
    expect(steven.next?.at).toBe("2026-12-03T15:00:00Z");
    expect(steven.stage).toBe("visit");
    expect(steven.cameIn).toBe("2026-11-29T00:00:00Z");
    expect(steven.href).toBe("/clients/c1");
  });

  it("puts the most action, soonest, first and no action last", () => {
    const leads = mergeLeads(
      [
        base({ name: "Old", phone: "4435550001", cameIn: "2026-10-01T00:00:00Z" }),
        base({ name: "Said no", phone: "4435550006", stage: "lost" }),
        base({ name: "Quoted", phone: "4435550007", stage: "proposal" }),
        base({ name: "Visit today", phone: "4435550008", bookings: [{ at: "2026-12-01T19:00:00Z", kind: "visit", what: "Site visit" }] }),
        base({ name: "Sold, waiting", phone: "4435550010", stage: "sold" }),
        base({ name: "Later visit", phone: "4435550002", bookings: [{ at: "2026-12-10T15:00:00Z", kind: "visit", what: "Site visit" }] }),
        base({ name: "Newest", phone: "4435550003", cameIn: "2026-11-30T23:00:00Z" }),
        base({ name: "Work day", phone: "4435550004", stage: "sold", bookings: [{ at: "2026-12-02", kind: "work", what: "Lights" }] }),
        base({ name: "Past", phone: "4435550005", bookings: [{ at: "2026-11-20T15:00:00Z", kind: "visit", what: "Site visit" }] }),
      ],
      "2026-12-01"
    );
    expect(leads.map((l) => l.name)).toEqual(["Visit today", "Newest", "Past", "Old", "Quoted", "Later visit", "Sold, waiting", "Work day", "Said no"]);
    expect(leads.find((l) => l.name === "Past")?.last?.at).toBe("2026-11-20T15:00:00Z");
  });

  it("keeps the furthest stage", () => {
    const [l] = mergeLeads([base({ phone: "4435550009", stage: "proposal" }), base({ phone: "4435550009", stage: "new" })], "2026-12-01");
    expect(l.stage).toBe("proposal");
  });
});

describe("phoneKey", () => {
  it("matches on the last ten digits", () => {
    expect(phoneKey("+1 (443) 555-0100")).toBe("4435550100");
    expect(phoneKey("555-0100")).toBeNull();
  });
});
