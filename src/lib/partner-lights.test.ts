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

import { readWants } from "./ad-leads";
import { partnerLead } from "./data/partner-lights";

describe("partner sign-up as a lead", () => {
  const lead = partnerLead({ partner: "finnegan", name: "Mary Smith", phone: "+14435550123", email: "m@x.com", address: "1 Main St, Bel Air MD" }, "abc");
  it("is filed under the partner", () => {
    expect(lead.source).toBe("partner");
    expect(lead.campaignName).toBe("partner:finnegan");
    expect(lead.formName).toContain("Finnegan");
  });
  it("is read as a roofline lights lead", () => {
    const wants = readWants(lead);
    expect(wants.kind).toBe("lights");
    expect(wants.lights).toEqual(["roofline"]);
  });
});
