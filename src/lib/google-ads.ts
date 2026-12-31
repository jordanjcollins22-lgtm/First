/**
 * Google Ads tracking for the Christmas lights page (Dec 2026 search
 * campaign). Both ids come from the Google Ads account once it is set up:
 *   NEXT_PUBLIC_GOOGLE_ADS_ID          e.g. "AW-123456789"
 *   NEXT_PUBLIC_GOOGLE_ADS_LIGHTS_LABEL the "Lights form submitted" conversion label
 * With no id set, nothing loads and nothing is sent.
 */
export const GOOGLE_ADS_ID = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID ?? "";
export const GOOGLE_ADS_LIGHTS_LABEL = process.env.NEXT_PUBLIC_GOOGLE_ADS_LIGHTS_LABEL ?? "";

type Gtag = (...args: unknown[]) => void;

/** Tells Google Ads a lights sign-up went through, so it can count which searches book jobs. */
export function reportLightsConversion(): void {
  if (!GOOGLE_ADS_ID || !GOOGLE_ADS_LIGHTS_LABEL || typeof window === "undefined") return;
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  gtag?.("event", "conversion", { send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_LIGHTS_LABEL}` });
}

/**
 * Sign-ups that came from a Google ad are saved as their own source
 * ("google") instead of "direct", so the app can count what Google brought in.
 * Google adds gclid to every ad click; the campaign's links also carry
 * utm_source=google.
 */
export function lightsSourceFor(partner: string, params: { get(name: string): string | null }): string {
  if (partner !== "direct") return partner;
  if (params.get("gclid") || params.get("utm_source")?.toLowerCase() === "google") return "google";
  return partner;
}
