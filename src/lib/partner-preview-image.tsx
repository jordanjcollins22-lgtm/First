import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

import { demoPartner, partnerBySlug, type BookingPartner } from "@/lib/data/partner-booking-data";

/**
 * The picture a text message or Facebook shows for a partner's booking link
 * (Jordan 2026-12-19: their logo, not ours). Their color, logo and name.
 */
export const PREVIEW_SIZE = { width: 1200, height: 630 };

/** Pages with no slug in the link (login, their schedule) show the roofer, the only partner so far. */
const DEFAULT_SLUG = "signature-restoration";

export async function partnerFor(slug: string | undefined): Promise<BookingPartner> {
  try {
    return (await partnerBySlug(slug ?? DEFAULT_SLUG)) ?? demoPartner();
  } catch {
    return demoPartner();
  }
}

/** The logo as a data URL: a file in public/, or the signed storage link. */
async function logoData(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    if (url.startsWith("/")) {
      const bytes = await readFile(path.join(process.cwd(), "public", url.replace(/^\/+/, "")));
      const type = url.endsWith(".jpg") || url.endsWith(".jpeg") ? "image/jpeg" : url.endsWith(".webp") ? "image/webp" : "image/png";
      return `data:${type};base64,${bytes.toString("base64")}`;
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/png";
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function partnerPreviewImage(slug?: string, line?: string): Promise<ImageResponse> {
  const partner = await partnerFor(slug);
  const color = partner.settings.brandColor || "#1f2937";
  const logo = await logoData(partner.logoUrl);
  const initials = partner.companyName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const sub = line ?? `Book a ${partner.settings.appointmentName.toLowerCase()}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: color, padding: "0 80px", gap: 56 }}>
        <div style={{ width: 300, height: 300, borderRadius: 40, background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} width={240} height={240} style={{ objectFit: "contain" }} alt="" />
          ) : (
            <div style={{ fontSize: 120, fontWeight: 800, color }}>{initials}</div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", color: "#ffffff", flex: 1 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05 }}>{partner.companyName}</div>
          <div style={{ fontSize: 38, marginTop: 24, opacity: 0.9 }}>{sub}</div>
          {partner.settings.phone && <div style={{ fontSize: 32, marginTop: 18, opacity: 0.8 }}>{partner.settings.phone}</div>}
        </div>
      </div>
    ),
    PREVIEW_SIZE,
  );
}

/** The square icon (favicon and the small picture in a text preview). */
export async function partnerIcon(size: number, slug?: string): Promise<ImageResponse> {
  const partner = await partnerFor(slug);
  const logo = await logoData(partner.logoUrl);
  const color = partner.settings.brandColor || "#1f2937";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={Math.round(size * 0.86)} height={Math.round(size * 0.86)} style={{ objectFit: "contain" }} alt="" />
        ) : (
          <div style={{ fontSize: size * 0.5, fontWeight: 800, color }}>{partner.companyName[0] ?? "?"}</div>
        )}
      </div>
    ),
    { width: size, height: size },
  );
}
