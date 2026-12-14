import { describe, expect, it } from "vitest";

import { ticketPersonKey } from "@/lib/message-tickets";

describe("ticketPersonKey", () => {
  it("prefers the HighLevel contact", () => {
    expect(ticketPersonKey({ contactId: "abc", phone: "+14105551234" })).toBe("abc");
  });
  it("reads the same phone the same way however it's written", () => {
    expect(ticketPersonKey({ phone: "+1 (410) 555-1234" })).toBe(ticketPersonKey({ phone: "4105551234" }));
  });
  it("falls back to the email, in lower case", () => {
    expect(ticketPersonKey({ email: " Pat@Example.com " })).toBe("pat@example.com");
  });
  it("gives nothing when there is no way to tell who it is", () => {
    expect(ticketPersonKey({})).toBeNull();
  });
});
