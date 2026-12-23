import { describe, expect, it } from "vitest";

import { isPublic, PUBLIC_PREFIXES, needsAuthCheck} from "@/lib/supabase/middleware";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Every layout that owns an <html> owns its own stylesheet.
 *
 * A root layout outside the (app) group inherits nothing from it. The flyer
 * page found this out in front of a customer: it shipped with no CSS at all,
 * so a local business opening the link we had just texted them got serif
 * body text and a raw "Choose File" button.
 *
 * The failure is invisible in development if you only ever look at a page
 * inside (app), and invisible in a type check, and invisible in every unit
 * test. So it is checked here, against the files themselves.
 */
function layoutFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) layoutFiles(path, found);
    else if (entry.name === "layout.tsx") found.push(path);
  }
  return found;
}

const LAYOUTS = layoutFiles("src/app");

/** Whether a folder renders a page anywhere under it (a route.ts alone needs no stylesheet). */
function hasPage(dir: string): boolean {
  return readdirSync(dir, { withFileTypes: true }).some((e) =>
    e.isDirectory() ? hasPage(join(dir, e.name)) : e.name === "page.tsx"
  );
}

describe("public route layouts", () => {
  it("finds the layouts at all, so this test cannot pass by looking at nothing", () => {
    expect(LAYOUTS.length).toBeGreaterThan(2);
  });

  it("imports the stylesheet in every layout that renders its own html", () => {
    for (const file of LAYOUTS) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("<html")) continue;
      expect(source, `${file} renders <html> but imports no stylesheet`).toMatch(
        /import\s+["'].*globals\.css["']/
      );
    }
  });

  it("covers the pages a customer opens", () => {
    // Named outright: these three are the ones sent to people outside the
    // business, where an unstyled page costs a job rather than a shrug.
    for (const path of ["src/app/proposal/layout.tsx", "src/app/book/layout.tsx"]) {
      expect(LAYOUTS, path).toContain(path);
    }
  });
});

describe("routes a customer opens", () => {
  /**
   * A page outside the (app) group is one we send to somebody with no
   * account. It has to be let past the sign-in redirect as well as given its
   * own stylesheet, and the flyer page proved what happens when only one of
   * those is remembered: we texted local businesses a link that took them
   * straight to a staff sign-in screen.
   */
  const TOP_LEVEL = readdirSync("src/app", { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("(") && e.name !== "api")
    .map((e) => `/${e.name}`);

  it("finds the public route folders", () => {
    expect(TOP_LEVEL).toContain("/careers");
    expect(TOP_LEVEL).toContain("/proposal");
    expect(TOP_LEVEL).toContain("/book");
  });

  it("lets every one of them past the sign-in redirect", () => {
    for (const route of TOP_LEVEL) {
      expect(isPublic(route), `${route} redirects to sign-in`).toBe(true);
      expect(isPublic(`${route}/anything`), `${route}/anything redirects to sign-in`).toBe(true);
    }
  });

  it("gives every one of them a layout with the stylesheet", () => {
    // The crew map shipped without one and opened as bare serif HTML on a
    // technician's phone. A route folder with no layout of its own gets no CSS.
    const withPages = TOP_LEVEL.filter((route) => layoutFiles(`src/app${route}`, []).length > 0 || hasPage(`src/app${route}`));
    expect(withPages).toContain("/crew");
    for (const route of withPages) {
      expect(LAYOUTS, `${route} has no layout.tsx, so it renders unstyled`).toContain(`src/app${route}/layout.tsx`);
    }
  });

  it("still guards everything else", () => {
    for (const path of ["/dashboard", "/admin/flyer", "/jobs/abc", "/", "/leads"]) {
      expect(isPublic(path), `${path} is open to anybody`).toBe(false);
    }
  });

  it("does not open a path that merely starts with a public word", () => {
    // "/bookkeeping" is not "/book".
    expect(isPublic("/bookkeeping")).toBe(false);
    expect(isPublic("/flyers-admin")).toBe(false);
  });

  // A client handed a thank-you link at the door has no account and never
  // will, and asking them to make one is how a thank-you becomes an obstacle.
  it("lets a finished job's client reach the tip page", () => {
    expect(isPublic("/tip/abc123")).toBe(true);
    expect(needsAuthCheck("/tip/abc123")).toBe(false);
  });

  // A receipt is proof somebody already paid. Asking them to sign in to see
  // it is the one thing a receipt must never do.
  it("lets a client reach their receipt", () => {
    expect(isPublic("/receipt/abc123")).toBe(true);
    expect(needsAuthCheck("/receipt/abc123")).toBe(false);
  });

  // Our lawyer holds a link to the case files and has no account. The
  // rebuilt app dropped /files from this list and the link went to a login.
  it("lets our lawyer reach a shared case-file folder", () => {
    expect(isPublic("/files/m5bcsfEwp2ZaMUP0LfEt8B75")).toBe(true);
    expect(needsAuthCheck("/files/m5bcsfEwp2ZaMUP0LfEt8B75")).toBe(false);
  });

  // Somebody answering a job ad has no account. A sign-in screen in front of
  // the apply form is an ad nobody can answer.
  it("lets an applicant reach the careers pages", () => {
    expect(isPublic("/careers")).toBe(true);
    expect(isPublic("/careers/project-lead")).toBe(true);
    expect(needsAuthCheck("/careers/video/abc123")).toBe(false);
  });

  it("lets anybody off the salting ad reach the pre-book page", () => {
    expect(isPublic("/salt")).toBe(true);
    expect(isPublic("/salt/done/abc")).toBe(true);
  });

  it("keeps the sign-in page itself reachable", () => {
    expect(PUBLIC_PREFIXES).toContain("/login");
    expect(isPublic("/login")).toBe(true);
  });
});

describe("public pages do not wait on the auth server", () => {
  it("asks nobody about a page we hand to a customer", () => {
    // decideAccess allows a public path whoever is asking, so the call was a
    // round trip to Supabase on every load of a prerendered booking page.
    for (const pathname of ["/book", "/book/options", "/proposal/abc", "/login"]) {
      expect(needsAuthCheck(pathname)).toBe(false);
    }
  });

  it("still asks about everything behind the sign-in", () => {
    for (const pathname of ["/dashboard", "/jobs/123", "/pipeline", "/admin/settings", "/"]) {
      expect(needsAuthCheck(pathname)).toBe(true);
    }
  });

  it("agrees with the public list it is derived from", () => {
    // Two ways of saying the same thing is how the flyer page ended up
    // behind a staff sign-in screen.
    for (const prefix of PUBLIC_PREFIXES) {
      expect(needsAuthCheck(prefix)).toBe(!isPublic(prefix));
    }
  });
});
