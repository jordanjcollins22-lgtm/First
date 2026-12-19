import { createAdminClient } from "@/lib/supabase/admin";
import { outboundBaseUrl } from "@/lib/base-url";
import { sendOutbound } from "@/lib/email/outbound";

/** The app's own address, for links in emails ("https://app…", no trailing slash). */
export async function appBase(): Promise<string> {
  return (
    (await outboundBaseUrl()) || "https://app.jslandscapingmd.com"
  ).replace(/\/$/, "");
}

/**
 * Email Apex. They have no organization of their own, so it goes out from
 * JS's verified domain. A line that starts with "/detail/" becomes a full link.
 */
export async function emailApex(
  to: string,
  subject: string,
  lines: string[],
): Promise<void> {
  if (!to) return;
  const { data: domain } = await createAdminClient()
    .from("email_domains")
    .select("organization_id")
    .eq("stream", "transactional")
    .eq("status", "verified")
    .limit(1)
    .maybeSingle();
  if (!domain) {
    console.error("no verified email domain for Apex emails");
    return;
  }
  const base = await appBase();
  const text = lines
    .map((l) => (l.startsWith("/detail/") ? `${base}${l}` : l))
    .join("\n");
  const res = await sendOutbound({
    organizationId: domain.organization_id,
    to,
    subject,
    text,
    fromName: "Apex Shine",
  });
  if (!res.ok) console.error("Apex email failed:", res.message);
}
