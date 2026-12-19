"use client";

import { useEffect, useState, useTransition } from "react";
import {
  dropDetailPhoto,
  startDetailPhoto,
  submitDetailRequest,
} from "@/lib/actions/detail-after-actions";
import {
  shortMoney,
  VEHICLE_TYPES,
  type PortfolioJob,
  type VehicleType,
} from "@/lib/detail-quotes";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";
import { Portfolio } from "@/components/detail/job-photos";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
} from "@/components/detail/apex-ui";

const BUCKET = "canvas-images";
const MAX_PHOTOS = 8;
const input =
  "w-full rounded-lg border bg-black px-3 py-2.5 text-[16px] text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

type Photo = {
  key: string;
  preview: string;
  path: string | null;
  error: string | null;
};

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );
}

/**
 * Asking Apex for a quote: who they are, their vehicles (with photos), send.
 * Used by Apex's public booking link (/detail/book/<username>, maybe with an
 * affiliate's ?ref=) and by a client's refer-a-friend link.
 */
export function RequestForm(
  props:
    | {
        mode: "friend";
        refSlug: string;
        referrerFirst: string;
        friendOffCents: number;
      }
    | {
        mode: "book";
        partner: string;
        refCode: string | null;
        refName: string | null;
        demo: boolean;
        portfolio?: PortfolioJob[];
      },
) {
  const [draftId] = useState(newId);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [request, setRequest] = useState("");
  const [website, setWebsite] = useState("");
  const [vehicles, setVehicles] = useState<
    { type: VehicleType; name: string }[]
  >([{ type: "SUV", name: "" }]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const uploading = photos.some((p) => !p.path && !p.error);
  const off = props.mode === "friend" ? shortMoney(props.friendOffCents) : "";

  // Free the previews when the page goes away (only then, so [] on purpose).
  useEffect(
    () => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const files = Array.from(list).slice(
      0,
      Math.max(0, MAX_PHOTOS - photos.length),
    );
    const added = files.map((f) => ({
      key: newId(),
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
          const slot = await startDetailPhoto({
            draftId,
            type,
            size: file.size,
            demo: props.mode === "book" && props.demo,
          });
          if (!slot.ok) return set({ error: slot.error });
          const up = await createClient()
            .storage.from(BUCKET)
            .uploadToSignedUrl(slot.path, slot.uploadToken, file, {
              contentType: type,
            });
          if (up.error)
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

  function removePhoto(p: Photo) {
    setPhotos((was) => was.filter((x) => x.key !== p.key));
    URL.revokeObjectURL(p.preview);
    if (p.path) void dropDetailPhoto({ draftId, path: p.path });
  }

  function send() {
    setError(null);
    start(async () => {
      const res = await submitDetailRequest({
        ...(props.mode === "friend"
          ? { friend: props.refSlug }
          : { partner: props.partner, ref: props.refCode ?? undefined }),
        draftId,
        name,
        phone,
        address,
        vehicles,
        request,
        website,
      });
      if (res.ok) {
        setSent(true);
        window.scrollTo(0, 0);
      } else setError(res.message);
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-16 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <ApexHeader right={props.mode === "friend" ? "FRIENDS" : "BOOKING"} />
        <Panel className="mt-4 text-center">
          <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
            {props.mode === "friend"
              ? `${props.referrerFirst} sent you ${off} off`
              : "Get your detail quote"}
          </div>
          <p className="mt-1 text-sm text-white/85">
            Apex Shine comes to your home or work and details your vehicle
            inside and out. Tell us what you drive, add a few photos, and
            we&apos;ll text you a quote
            {props.mode === "friend"
              ? ` with your ${off} already taken off`
              : ""}
            .
          </p>
          {props.mode === "book" && props.refName && (
            <p
              className="mt-2 text-xs font-bold uppercase"
              style={{ color: GOLD_TEXT }}
            >
              Sent by {props.refName}
            </p>
          )}
        </Panel>

        {sent ? (
          <Panel className="mt-4 text-center">
            <div className="text-xl font-black">Got it, thank you!</div>
            <p className="mt-1 text-sm text-white/80">
              We&apos;ll text you your quote soon.
            </p>
          </Panel>
        ) : (
          <>
            <div className="mt-4">
              <GoldTab>About you</GoldTab>
              <Panel className="space-y-3 rounded-tl-none">
                <input
                  className={input}
                  style={inputStyle}
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
                <input
                  className={input}
                  style={inputStyle}
                  placeholder="Mobile number (we text your quote)"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoComplete="tel"
                />
                <input
                  className={input}
                  style={inputStyle}
                  placeholder="Address where the vehicle will be"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  autoComplete="street-address"
                />
              </Panel>
            </div>

            <div className="mt-4">
              <GoldTab>Your vehicles</GoldTab>
              <Panel className="space-y-3 rounded-tl-none">
                {vehicles.map((v, i) => (
                  <div key={i} className="grid grid-cols-[7rem_1fr] gap-2">
                    <select
                      className={input}
                      style={inputStyle}
                      value={v.type}
                      onChange={(e) =>
                        setVehicles(
                          vehicles.map((x, j) =>
                            j === i
                              ? { ...x, type: e.target.value as VehicleType }
                              : x,
                          ),
                        )
                      }
                    >
                      {VEHICLE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      className={input}
                      style={inputStyle}
                      placeholder="Make and model (e.g. Honda CR-V)"
                      value={v.name}
                      onChange={(e) =>
                        setVehicles(
                          vehicles.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
                {vehicles.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      setVehicles([...vehicles, { type: "Sedan", name: "" }])
                    }
                    className="w-full rounded-lg border border-dashed py-2 text-sm font-bold uppercase"
                    style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                  >
                    + Another vehicle
                  </button>
                )}
                <textarea
                  className={input}
                  style={inputStyle}
                  rows={2}
                  placeholder="Anything we should know? (pet hair, stains, odors…)"
                  value={request}
                  onChange={(e) => setRequest(e.target.value)}
                />
              </Panel>
            </div>

            <div className="mt-4">
              <GoldTab>Photos</GoldTab>
              <Panel className="rounded-tl-none">
                <p className="text-sm text-white/75">
                  A few photos of the inside and outside help us quote it right:
                  seats, carpets, any stains or pet hair.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {photos.map((p) => (
                    <button
                      type="button"
                      key={p.key}
                      onClick={() => removePhoto(p)}
                      className="relative aspect-square overflow-hidden rounded-xl bg-white/10"
                      aria-label="Remove photo"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.preview}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 text-xs text-white">
                        ✕
                      </span>
                      {!p.path && !p.error && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-bold">
                          Uploading…
                        </span>
                      )}
                      {p.error && (
                        <span className="absolute inset-x-0 bottom-0 bg-red-600 p-1 text-[10px] leading-tight text-white">
                          {p.error}
                        </span>
                      )}
                    </button>
                  ))}
                  {photos.length < MAX_PHOTOS && (
                    <label
                      className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-center"
                      style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                    >
                      <span className="text-3xl leading-none">📷</span>
                      <span className="mt-1 text-xs font-bold uppercase">
                        Add photos
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void addFiles(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>
              </Panel>
            </div>

            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="hidden"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
            <button
              type="button"
              onClick={send}
              disabled={pending || uploading}
              className="mt-5 w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
              style={{ background: GOLD }}
            >
              {pending
                ? "Sending…"
                : uploading
                  ? "Uploading photos…"
                  : props.mode === "friend"
                    ? `Get my quote with ${off} off`
                    : "Get my quote"}
            </button>
            {error && (
              <p className="mt-2 text-center text-sm text-red-400">{error}</p>
            )}
          </>
        )}
        {props.mode === "book" && props.portfolio?.length ? (
          <Portfolio jobs={props.portfolio} title="Our recent work" />
        ) : null}
      </main>
    </div>
  );
}
