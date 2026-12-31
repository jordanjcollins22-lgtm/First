/**
 * Microsoft Clarity (free session recordings and heatmaps), on the public ad
 * and booking pages only.
 *
 * Why only these: a recording shows the page as the visitor saw it. On these
 * pages that is our own offer and a form. On a proposal, a receipt, a crew
 * page or anything a token opens, it would be a client's name, address and
 * price, so those are never recorded. The list is exact on purpose: a new
 * page is left out until somebody decides it belongs here.
 *
 * Typed values are masked by Clarity itself (inputs are masked in its
 * default "Balanced" mode). Keep the project on Balanced or Strict.
 */

/**
 * The Clarity project id from Jordan's Clarity account (Settings > Overview).
 * It is not a secret: it ships in the page to every visitor. An env var wins
 * so a different project can be tried without a code change.
 */
export const CLARITY_PROJECT_ID: string = process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID ?? "";

/** Exact paths that are recorded. Nothing under them is, unless listed. */
export const CLARITY_EXACT_PATHS = [
  "/start",
  "/book",
  "/salt",
  "/junk",
  "/lights",
  "/lights/townhome",
  "/careers",
  "/merch",
] as const;

/**
 * Paths whose one child segment is still a public page: a job ad per
 * position, and the lights sign-up a partner hands out (/lights/harrison).
 */
const CLARITY_ONE_LEVEL_UNDER = ["/careers", "/lights"] as const;

/** Child segments under those that are personal links, never recorded. */
const PRIVATE_CHILDREN = new Set(["skills", "video"]);

export function clarityAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if ((CLARITY_EXACT_PATHS as readonly string[]).includes(path)) return true;
  for (const base of CLARITY_ONE_LEVEL_UNDER) {
    if (!path.startsWith(`${base}/`)) continue;
    const rest = path.slice(base.length + 1);
    if (rest && !rest.includes("/") && !PRIVATE_CHILDREN.has(rest)) return true;
  }
  return false;
}

/** A Clarity id is short and alphanumeric; anything else is not put in a URL. */
export function validClarityId(id: string): boolean {
  return /^[a-z0-9]{6,20}$/i.test(id);
}
