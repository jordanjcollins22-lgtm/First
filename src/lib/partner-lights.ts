/** A partner's name as it sits in their link: /lights/Harrison -> "harrison". */
export function partnerSlug(raw: string | null | undefined): string {
  const slug = decodeURIComponent(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "direct";
}

/** "harrison" -> "Harrison", for the team's text and the form name. */
export function partnerLabel(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}
