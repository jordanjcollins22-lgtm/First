import { describe, expect, it } from "vitest";

import { classifyNotificationEmail, TRIGGER_ITEMS, triggerItem } from "./catalog";

describe("contact trigger catalog", () => {
  it("numbers 1 to 51 with unique keys", () => {
    expect(TRIGGER_ITEMS.map((i) => i.n)).toEqual(Array.from({ length: 51 }, (_, i) => i + 1));
    expect(new Set(TRIGGER_ITEMS.map((i) => i.key)).size).toBe(51);
  });
  it("finds items by key or number", () => {
    expect(triggerItem("30")?.key).toBe("nextdoor-mention");
    expect(triggerItem(47)?.key).toBe("call-answered");
    expect(triggerItem("nope")).toBeNull();
  });
});

describe("classifyNotificationEmail", () => {
  const c = (from: string, subject: string, body = "") => classifyNotificationEmail(from, subject, body)?.n ?? null;
  it("sorts platform alerts into items", () => {
    expect(c("notification@facebookmail.com", "Mary Smith commented on your post")).toBe(1);
    expect(c("notification@facebookmail.com", "Mary Smith mentioned JS Landscaping in a comment")).toBe(2);
    expect(c("notification@facebookmail.com", "Mary Smith recommends JS Landscaping")).toBe(3);
    expect(c("notification@facebookmail.com", "Mary replied to your comment in Harford County Advice Line")).toBe(4);
    expect(c("notification@facebookmail.com", "You have a new message request")).toBe(6);
    expect(c("no-reply@mail.instagram.com", "jane commented on your reel")).toBe(12);
    expect(c("no-reply@mail.instagram.com", "jane mentioned you in their story")).toBe(13);
    expect(c("noreply@nextdoor.com", "3 neighbors mentioned JS Landscaping")).toBe(30);
    expect(c("noreply@nextdoor.com", "New message from Bob")).toBe(29);
    expect(c("no-reply@yelp.com", "New quote request from Ann")).toBe(32);
    expect(c("leads@angi.com", "New opportunity in Bel Air")).toBe(35);
    expect(c("businessprofile-noreply@google.com", "New review on JS Landscaping")).toBe(22);
    expect(c("ads-noreply@google.com", "Local Services: new message lead")).toBe(26);
  });
  it("ignores account mail and other senders", () => {
    expect(c("security@facebookmail.com", "Your password was changed")).toBeNull();
    expect(c("someone@gmail.com", "commented on your post")).toBeNull();
  });
});
