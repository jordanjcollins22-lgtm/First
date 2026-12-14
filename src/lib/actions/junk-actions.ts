"use server";

import { handleJunkRequest, junkPhotoSlot, removeJunkPhoto, type JunkResult } from "@/lib/data/junk-autopilot";
import { log } from "@/lib/log";

/** A place in storage for one photo; the phone uploads to it straight (a server action takes a megabyte at most). */
export async function startJunkPhoto(input: { draftId: string; type: string; size: number }) {
  try {
    return await junkPhotoSlot(input);
  } catch (error) {
    log.error("junk.photo_slot_threw", error);
    return { ok: false as const, error: "Couldn't get that photo ready to send. Try again in a moment." };
  }
}

export async function dropJunkPhoto(input: { draftId: string; path: string }) {
  await removeJunkPhoto(input).catch(() => undefined);
  return { ok: true };
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The form. Results, never throws: a thrown action loses its message in production. */
export async function sendJunkRequest(raw: {
  draftId: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  what: string;
  /** A field people never see; a bot fills it. */
  website?: string;
  test?: boolean;
}): Promise<JunkResult> {
  if (clean(raw.website, 200)) return { ok: true, status: "duplicate" };
  const name = clean(raw.name, 120);
  const phone = clean(raw.phone, 40);
  const email = clean(raw.email, 200);
  const address = clean(raw.address, 300);
  const what = clean(raw.what, 2000);
  const digits = phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (name.length < 2) return { ok: false, error: "Enter your name." };
  if (digits.length !== 10) return { ok: false, error: "Enter a 10-digit phone number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Enter your email." };
  if (address.length < 5) return { ok: false, error: "Pick your address from the list." };
  if (what.length < 3) return { ok: false, error: "Tell us what you want removed." };
  try {
    return await handleJunkRequest({ draftId: raw.draftId, name, phone: `+1${digits}`, email, address, what, isTest: Boolean(raw.test) });
  } catch (error) {
    log.error("junk.request_threw", error);
    return { ok: false, error: "Something went wrong on our end. Please try again, or call (443) 819-1521." };
  }
}
