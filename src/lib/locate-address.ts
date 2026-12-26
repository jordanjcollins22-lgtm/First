"use client";

import { reverseGeocode, type GeocodeSuggestion } from "@/lib/mapbox-geocoding";

/**
 * "Use my location" for the ad landing pages (Jordan 2026-12-26: people
 * tapping an ad shouldn't have to type their whole address). Most of them
 * are on the couch at home when they tap, so the phone's own location is
 * their address.
 *
 * The result is offered back as a suggestion to tap, never used on its own,
 * because a phone's fix is good to a house or two and the wrong house means
 * the wrong price.
 */
export type LocateResult = { ok: true; place: GeocodeSuggestion } | { ok: false; message: string };

export function locateAddress(): Promise<LocateResult> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ ok: false, message: "This phone can’t share its location. Type the address instead." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const place = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
          resolve(
            place
              ? { ok: true, place: { ...place, fullAddress: place.fullAddress.replace(/, United States$/, "") } }
              : { ok: false, message: "We couldn’t match your location to an address. Type it instead." }
          );
        } catch {
          resolve({ ok: false, message: "Address lookup is busy right now. Type it instead." });
        }
      },
      () => resolve({ ok: false, message: "We couldn’t get your location. Type the address instead." }),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 }
    );
  });
}
