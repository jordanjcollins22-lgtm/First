import { describe, expect, it } from "vitest";

import { partnerLabel, partnerSlug } from "./partner-lights";

describe("partner lights link", () => {
  it("reads the partner from the link", () => {
    expect(partnerSlug("Harrison")).toBe("harrison");
    expect(partnerSlug("Green%20Acres%20Lawn")).toBe("green-acres-lawn");
    expect(partnerSlug("<script>")).toBe("script");
    expect(partnerSlug("")).toBe("direct");
  });
  it("names the partner for the team", () => {
    expect(partnerLabel("green-acres-lawn")).toBe("Green Acres Lawn");
  });
});
