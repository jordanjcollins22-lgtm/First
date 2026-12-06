"use server";

import { handlePartnerLights, type PartnerLightsResult } from "@/lib/data/partner-lights";
import { log } from "@/lib/log";
import { partnerSlug } from "@/lib/partner-lights";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The lights sign-up form. Results, never throws: a thrown action loses its message in production. */
export async function sendLightsSignup(raw: {
  partner: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<PartnerLightsResult> {
  if (clean(raw.website, 200)) return { ok: true };
  const name = clean(raw.name, 120);
  const email = clean(raw.email, 200).toLowerCase();
  const address = clean(raw.address, 300);
  const digits = clean(raw.phone, 40).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (name.length < 2) return { ok: false, error: "Enter your name." };
  if (digits.length !== 10) return { ok: false, error: "Enter a 10-digit phone number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Enter your email." };
  if (address.length < 8) return { ok: false, error: "Enter your street address and town." };
  try {
    return await handlePartnerLights({ partner: partnerSlug(raw.partner), name, phone: `+1${digits}`, email, address, isTest: Boolean(raw.test) });
  } catch (error) {
    log.error("partner-lights.threw", error);
    return { ok: false, error: "Something went wrong on our end. Please try again." };
  }
}
