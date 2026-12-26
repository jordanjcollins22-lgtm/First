"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Camera, CheckCircle2, LocateFixed, Loader2, MapPin, Phone, X } from "lucide-react";

import { searchAddress, type GeocodeSuggestion } from "@/lib/mapbox-geocoding";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";
import {
  dropJunkPhoto,
  sendJunkRequest,
  startJunkPhoto,
} from "@/lib/actions/junk-actions";
import { trackLandingStep } from "@/lib/landing-step-client";
import { locateAddress } from "@/lib/locate-address";

const BUCKET = "canvas-images";
const MAX_PHOTOS = 10;
const LIME = "#8dc63f";

type Photo = {
  key: string;
  preview: string;
  path: string | null;
  error: string | null;
};

function newDraftId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );
}

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#0d4f5b] focus:ring-2 focus:ring-[#0d4f5b]/20";

export function JunkForm() {
  const params = useSearchParams();
  const test = params.get("test") === "1";
  const [draftId] = useState(newDraftId);
  const [what, setWhat] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [address, setAddress] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: string; link?: string } | null>(
    null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)),
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps

  // Where people leave the page (Jordan 2026-12-23): each part reached,
  // once per visit. ?test=1 runs are left out.
  const track = (step: string, detail?: string | null) => {
    if (!test) trackLandingStep("junk", step, detail);
  };
  useEffect(() => track("opened"), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (what.trim().length >= 3) track("what");
  }, [what]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (photos.length > 0) track("photo");
  }, [photos.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (picked) track("address");
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (name.trim() && phone.replace(/\D/g, "").length >= 10) track("contact");
  }, [name, phone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (error) track("error", error);
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (done) track("sent", done.status);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploading = photos.some((p) => !p.path && !p.error);
  const ready = photos.filter((p) => p.path);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_PHOTOS - photos.length;
    const files = Array.from(list).slice(0, Math.max(0, room));
    const added = files.map((f) => ({
      key: newDraftId(),
      preview: URL.createObjectURL(f),
      path: null,
      error: null,
    }));
    setPhotos((was) => [...was, ...added]);
    await Promise.all(
      files.map(async (original, i) => {
        const key = added[i].key;
        const set = (patch: Partial<Photo>) =>
          setPhotos((was) =>
            was.map((p) => (p.key === key ? { ...p, ...patch } : p)),
          );
        try {
          const file = await shrinkImage(original).catch(() => original);
          const type = /^image\/(png|webp)$/.test(file.type)
            ? file.type
            : "image/jpeg";
          const slot = await startJunkPhoto({ draftId, type, size: file.size });
          if (!slot.ok) return set({ error: slot.error });
          const sent = await createClient()
            .storage.from(BUCKET)
            .uploadToSignedUrl(slot.path, slot.uploadToken, file, {
              contentType: type,
            });
          if (sent.error)
            return set({
              error: "Didn't upload. Tap to remove and try again.",
            });
          set({ path: slot.path });
        } catch {
          set({ error: "Didn't upload. Tap to remove and try again." });
        }
      }),
    );
  }

  function remove(photo: Photo) {
    setPhotos((was) => was.filter((p) => p.key !== photo.key));
    URL.revokeObjectURL(photo.preview);
    if (photo.path) void dropJunkPhoto({ draftId, path: photo.path });
  }

  // The phone's location, offered as the one suggestion to tap.
  async function useMyLocation() {
    setError(null);
    setLocating(true);
    const found = await locateAddress();
    setLocating(false);
    if (!found.ok) return setError(found.message);
    setAddress(found.place.fullAddress);
    setPicked(null);
    setSuggestions([found.place]);
  }

  function typeAddress(value: string) {
    setAddress(value);
    setPicked(null);
    if (timer.current) clearTimeout(timer.current);
    if (!value.trim()) return setSuggestions([]);
    timer.current = setTimeout(async () => {
      try {
        setSuggestions((await searchAddress(value)).slice(0, 5));
      } catch {
        setSuggestions([]);
      }
    }, 250);
  }

  async function submit() {
    setError(null);
    if (what.trim().length < 3)
      return setError("Tell us what you want removed.");
    if (!ready.length)
      return setError(
        uploading
          ? "Hang on, your photos are still uploading."
          : "Add at least one photo of what you want removed.",
      );
    if (uploading) return setError("Hang on, your photos are still uploading.");
    let place = picked;
    if (!place && address.trim()) {
      try {
        place = (await searchAddress(address))[0]?.fullAddress ?? null;
      } catch {
        place = null;
      }
    }
    if (!place) return setError("Pick your address from the list.");
    setSending(true);
    const result = await sendJunkRequest({
      draftId,
      name,
      phone,
      email,
      address: place,
      what,
      website,
      test,
    }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again, or call (443) 819-1521.",
    }));
    setSending(false);
    if (!result.ok) return setError(result.error);
    setDone({
      status: result.status,
      link: "link" in result ? result.link : undefined,
    });
    window.scrollTo({ top: 0 });
  }

  if (done) {
    const outside = done.status === "declined_area";
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-6 text-center text-neutral-900 shadow-xl">
          <CheckCircle2
            className="mx-auto h-12 w-12"
            style={{ color: outside ? "#a3a3a3" : LIME }}
          />
          <h2 className="mt-3 text-2xl font-bold">
            {outside ? "Thanks for reaching out" : "Got it!"}
          </h2>
          <p className="mt-2 text-neutral-600">
            {outside
              ? "Thanks for sending this. Jace will look over your address and get back to you shortly."
              : done.status === "proposal_sent" && done.link
                ? "Your price is ready. We also sent the link to your phone and email."
                : "We're putting your price together now. You'll get it by text and email shortly."}
          </p>
          {done.link && (
            <a
              href={done.link}
              className="mt-5 inline-flex h-12 items-center justify-center rounded-full bg-[#0d4f5b] px-6 font-bold text-white"
            >
              See my price
            </a>
          )}
          {test && (
            <p className="mt-4 text-xs font-semibold uppercase text-amber-600">
              Test run: nothing was sent
            </p>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-5 rounded-2xl bg-white p-5 text-neutral-900 shadow-xl sm:p-6"
      >
        {test && (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-800">
            Test run: the proposal is built but nothing is sent.
          </p>
        )}

        <div>
          <label htmlFor="what" className="mb-1.5 block text-sm font-bold">
            1. What do you want gone?
          </label>
          <textarea
            id="what"
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            rows={3}
            placeholder="e.g. old couch, 2 mattresses and everything in the garage"
            className={field}
          />
        </div>

        <div>
          <p className="mb-1.5 text-sm font-bold">2. Add photos of it</p>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => remove(p)}
                aria-label="Remove photo"
                className="relative aspect-square overflow-hidden rounded-xl bg-neutral-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.preview}
                  alt=""
                  className={`h-full w-full object-cover ${p.path ? "" : "opacity-50"}`}
                />
                {!p.path && !p.error && (
                  <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-white" />
                )}
                {p.error && (
                  <span className="absolute inset-x-0 bottom-0 bg-red-600/90 px-1 py-0.5 text-[10px] font-semibold text-white">
                    {p.error}
                  </span>
                )}
                <span className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white">
                  <X className="h-3.5 w-3.5" />
                </span>
              </button>
            ))}
            {photos.length < MAX_PHOTOS && (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#0d4f5b]/40 text-[#0d4f5b] hover:bg-[#0d4f5b]/5"
              >
                <Camera className="h-7 w-7" />
                <span className="text-xs font-bold">
                  {photos.length ? "Add more" : "Add photos"}
                </span>
              </button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <p className="mt-1.5 text-xs text-neutral-500">
            A photo of each area is plenty. We price it from these.
          </p>
        </div>

        <div className="relative">
          <label htmlFor="address" className="mb-1.5 block text-sm font-bold">
            3. Where is it?
          </label>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-400" />
            <input
              id="address"
              value={address}
              onChange={(e) => typeAddress(e.target.value)}
              name="address"
              placeholder="Street address"
              autoComplete="street-address"
              className={`${field} pl-11`}
            />
          </div>
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating}
            className="mt-2 flex items-center gap-1.5 text-sm font-bold text-[#0d4f5b] disabled:opacity-60"
          >
            {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
            {locating ? "Finding your address…" : "Use my location"}
          </button>
          {suggestions.length > 0 && !picked && (
            <ul className="absolute inset-x-0 z-10 mt-1 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl">
              {suggestions.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setAddress(s.fullAddress.replace(/, United States$/, ""));
                      setPicked(s.fullAddress);
                      setSuggestions([]);
                    }}
                    className="flex w-full items-start gap-2 px-4 py-3 text-left text-sm hover:bg-neutral-100"
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" />
                    {s.fullAddress.replace(/, United States$/, "")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2.5">
          <p className="text-sm font-bold">
            4. Where should we send your price?
          </p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            autoComplete="name"
            aria-label="Your name"
            className={field}
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Mobile phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            aria-label="Mobile phone"
            className={field}
          />
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            aria-label="Email"
            className={field}
          />
          <input
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
            name="website"
          />
        </div>

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-full text-lg font-bold text-[#0d4f5b] shadow disabled:opacity-70"
          style={{ backgroundColor: LIME }}
        >
          {sending ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" /> Pricing your
              photos...
            </>
          ) : (
            "Get my price"
          )}
        </button>
        <p className="text-center text-xs text-neutral-500">
          By sending this you agree we can text and email you about your
          request. Reply STOP anytime.
        </p>
      </form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full" style={{ backgroundColor: "#0d4f5b" }}>
      <main className="mx-auto w-full max-w-lg px-4 pb-10 pt-6">
        <header className="mb-5 flex items-center gap-3 text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/junk/mark-white.png" alt="" className="h-14 w-14" />
          <div className="min-w-0 flex-1">
            <p className="text-xl font-extrabold leading-tight tracking-wide">
              JS JUNK
            </p>
            <p
              className="text-sm font-bold tracking-[0.3em]"
              style={{ color: LIME }}
            >
              REMOVAL
            </p>
          </div>
          <a
            href="tel:+14438191521"
            className="flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-3 text-sm font-semibold text-white"
          >
            <Phone className="h-4 w-4" /> Call
          </a>
        </header>
        {/* The ad's own picture and words (Jordan 2026-12-23): whoever tapped
            the junk ad should see they landed in the right place. Keep this
            copy word for word with the ad image in Ads Manager. */}
        <div
          className="relative mb-5 overflow-hidden rounded-2xl text-white shadow-xl"
          style={{ backgroundImage: "url(/junk/ad-garage.jpg)", backgroundSize: "cover", backgroundPosition: "50% 50%" }}
        >
          <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(6,22,14,.85) 0%, rgba(6,22,14,.35) 50%, rgba(6,22,14,.9) 100%)" }} />
          <div className="relative p-5">
            <span className="inline-block rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.15em] text-[#0b2a17]" style={{ background: LIME }}>
              After the holidays
            </span>
            <h1 className="mt-3 text-3xl font-black leading-[1.05] tracking-tight">
              Garage full of boxes and <span style={{ color: LIME }}>old stuff?</span>
            </h1>
            <p className="mt-24 text-2xl font-black tracking-tight">
              Hauled away <span style={{ color: LIME }}>from $125</span>
            </p>
            <p className="mt-1 text-sm text-white/85">Send a photo, get your price by text. We do the lifting.</p>
          </div>
        </div>
        {children}
        <ul className="mt-6 grid grid-cols-3 gap-2 text-center text-xs font-semibold text-white/80">
          <li>Furniture &amp; appliances</li>
          <li>Garage &amp; basement cleanouts</li>
          <li>Yard debris &amp; sheds</li>
        </ul>
      </main>
    </div>
  );
}
