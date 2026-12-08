import { describe, expect, it } from "vitest";

import { lightsSourceFor } from "./google-ads";

const q = (s: string) => new URLSearchParams(s);

describe("lightsSourceFor", () => {
  it("marks Google ad clicks as google", () => {
    expect(lightsSourceFor("direct", q("gclid=abc"))).toBe("google");
    expect(lightsSourceFor("direct", q("utm_source=Google&utm_medium=cpc"))).toBe("google");
  });
  it("leaves other visits and partner links alone", () => {
    expect(lightsSourceFor("direct", q(""))).toBe("direct");
    expect(lightsSourceFor("direct", q("utm_source=facebook"))).toBe("direct");
    expect(lightsSourceFor("finnegan", q("gclid=abc"))).toBe("finnegan");
  });
});
