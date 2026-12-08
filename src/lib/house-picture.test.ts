import { describe, expect, it } from "vitest";

import { bearing, geminiImage, houseCenter, geminiRequest, litUpPrompt, photoUrls, streetViewImageUrl, streetViewMetadataUrl, usableStreetView } from "@/lib/house-picture";

describe("Street View", () => {
  it("asks for outdoor pictures near the house", () => {
    const url = streetViewMetadataUrl(39.5, -76.3, "K");
    expect(url).toContain("/streetview/metadata?");
    expect(url).toContain("location=39.5%2C-76.3");
    expect(url).toContain("source=outdoor");
    expect(streetViewImageUrl("P1", 87.25, "K")).toContain("pano=P1&heading=87.3");
  });

  it("only uses Google's own street pictures", () => {
    const at = { lat: 1, lng: 1 };
    expect(usableStreetView({ status: "OK", copyright: "© Google", pano_id: "p", location: at })).toBe(true);
    expect(usableStreetView({ status: "OK", copyright: "© John Smith", pano_id: "p", location: at })).toBe(false);
    expect(usableStreetView({ status: "ZERO_RESULTS" })).toBe(false);
    expect(usableStreetView(null)).toBe(false);
  });
});

describe("lit-up picture", () => {
  it("names only the areas they picked, C9 on the roofline", () => {
    const p = litUpPrompt(["roofline", "bushes"]);
    expect(p).toContain("C9");
    expect(p).toContain("net lights");
    expect(p).not.toContain("stake lights");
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

describe("aiming at the house", () => {
  it("turns the camera toward the house", () => {
    expect(Math.round(bearing(39.5, -76.3, 39.6, -76.3))).toBe(0);
    expect(Math.round(bearing(39.5, -76.3, 39.5, -76.2))).toBe(90);
    expect(Math.round(bearing(39.5, -76.3, 39.4, -76.3))).toBe(180);
  });
  it("finds the middle of the house outline", () => {
    expect(houseCenter([[-76, 39], [-76.2, 39.2]])).toEqual({ lng: -76.1, lat: 39.1 });
    expect(houseCenter(null)).toBeNull();
  });
  it("names what stays dark and bans extra decorations (Dec 7: a wreath showed up)", () => {
    const p = litUpPrompt(["roofline", "trees"]);
    expect(p).toMatch(/Do not add a wreath/);
    expect(p).toMatch(/no lights: bushes and shrubs, the front door/);
    expect(p).not.toMatch(/no lights: trees/);
  });
});
