import { describe, expect, it } from "vitest";

import { geminiImage, geminiRequest, litUpPrompt, photoUrls, streetViewImageUrl, streetViewMetadataUrl, usableStreetView } from "@/lib/house-picture";

describe("Street View", () => {
  it("asks for outdoor pictures near the house", () => {
    const url = streetViewMetadataUrl(39.5, -76.3, "K");
    expect(url).toContain("/streetview/metadata?");
    expect(url).toContain("location=39.5%2C-76.3");
    expect(url).toContain("source=outdoor");
    expect(streetViewImageUrl(39.5, -76.3, "K")).not.toContain("heading");
  });

  it("only uses Google's own street pictures", () => {
    expect(usableStreetView({ status: "OK", copyright: "© Google" })).toBe(true);
    expect(usableStreetView({ status: "OK", copyright: "© John Smith" })).toBe(false);
    expect(usableStreetView({ status: "ZERO_RESULTS" })).toBe(false);
    expect(usableStreetView(null)).toBe(false);
  });
});

describe("lit-up picture", () => {
  it("names only the areas they picked, C9 on the roofline", () => {
    const p = litUpPrompt(["roofline", "bushes"]);
    expect(p).toContain("C9");
    expect(p).toContain("net lights");
    expect(p).not.toContain("walkway");
    expect(litUpPrompt([])).toContain("roofline");
  });

  it("sends the photo and reads the picture back", () => {
    const body = geminiRequest("AAA", "image/jpeg", "x") as { contents: { parts: Record<string, unknown>[] }[] };
    expect(body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "image/jpeg", data: "AAA" } });
    expect(geminiImage({ candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { data: "BBB", mimeType: "image/png" } }] } }] })).toEqual({ data: "BBB", mimeType: "image/png" });
    expect(geminiImage({ candidates: [] })).toBeNull();
  });

  it("finds photo links in a texted message, not videos", () => {
    expect(photoUrls(["https://x/a.jpg", { url: "https://x/b" }, "https://x/c.3gpp", "http://x/d.jpg", 5])).toEqual(["https://x/a.jpg", "https://x/b"]);
    expect(photoUrls(undefined)).toEqual([]);
  });
});
