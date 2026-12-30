import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CLARITY_EXACT_PATHS, clarityAllowed, validClarityId } from "@/lib/clarity";

describe("which pages Clarity records", () => {
  it("records the public ad and booking pages", () => {
    for (const path of ["/start", "/book", "/salt", "/junk", "/lights", "/lights/townhome", "/careers", "/merch", "/careers/technician", "/lights/harrison", "/salt/"]) {
      expect(clarityAllowed(path), path).toBe(true);
    }
  });

  it("never records a page that shows a client, an order or a staff screen", () => {
    for (const path of [
      "/",
      "/proposal/abc123",
      "/receipt/abc",
      "/salt/done/ord_1",
      "/lights/townhome/done/9",
      "/careers/skills/tok",
      "/careers/video/tok",
      "/careers/technician/extra",
      "/crew/42",
      "/p/jordan-abcd",
      "/my",
      "/u/tok",
      "/prep/tok",
      "/booking/finnegans",
      "/detail/apex",
      "/admin",
      "/login",
      "/bookx",
      null,
    ]) {
      expect(clarityAllowed(path), String(path)).toBe(false);
    }
  });

  it("only takes a plain id", () => {
    expect(validClarityId("abc123xyz9")).toBe(true);
    expect(validClarityId("abc/../x")).toBe(false);
    expect(validClarityId("")).toBe(false);
  });

  it("puts the tag in the layout of every recorded page, and nowhere else", () => {
    const tagged = ["start", "book", "salt", "junk", "lights", "careers", "merch"];
    for (const dir of tagged) {
      expect(readFileSync(`src/app/${dir}/layout.tsx`, "utf8"), dir).toContain("<ClarityTag />");
    }
    for (const dir of ["proposal", "receipt", "crew", "(app)", "my", "u", "prep", "booking", "detail", "tip", "rate", "done", "files", "lead", "bid", "stop"]) {
      expect(readFileSync(`src/app/${dir}/layout.tsx`, "utf8"), dir).not.toContain("ClarityTag");
    }
    for (const path of CLARITY_EXACT_PATHS) {
      expect(tagged, path).toContain(path.split("/")[1]);
    }
  });
});
