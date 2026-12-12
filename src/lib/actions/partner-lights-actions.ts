"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";

import { handlePartnerLights } from "@/lib/data/partner-lights";
import { log } from "@/lib/log";
import { partnerSlug } from "@/lib/partner-lights";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export type LightsSignupResult = { ok: true } | { ok: false; error: string };

/**
 * The lights sign-up form. Checks the answers, thanks them straight away,
 * and builds their proposal after the response (it takes a few seconds:
 * county map, measurements, picture). Results, never throws.
 */
export async function sendLightsSignup(raw: {
  partner: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<LightsSignupResult> {
  if (clean(raw.website, 200)) return { ok: true };
  const name = clean(raw.name, 120);
  const email = clean(raw.email, 200).toLowerCase();
  const address = clean(raw.address, 300);
  const digits = clean(raw.phone, 40).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (name.length < 2) return { ok: false, error: "Enter your name." };
  if (digits.length !== 10) return { ok: false, error: "Enter a 10-digit phone number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Enter your email." };
  if (address.length < 8) return { ok: false, error: "Enter your street address and town." };
  const input = { partner: partnerSlug(raw.partner), name, phone: `+1${digits}`, email, address, isTest: Boolean(raw.test) };
  const id = randomUUID();
  after(() =>
    handlePartnerLights(input, id).catch((error) => {
      log.error("partner-lights.threw", error);
    })
  );
  return { ok: true };
}
