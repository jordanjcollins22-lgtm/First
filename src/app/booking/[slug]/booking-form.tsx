"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck, Camera, CheckCircle2, Clock, Loader2, Phone, X } from "lucide-react";

import { PartnerHeader } from "@/components/partner-booking/partner-header";
import { bookPartnerTime, dropBookingPhoto, startBookingPhoto } from "@/lib/actions/partner-schedule-actions";
import type { OpenDay } from "@/lib/partner-booking";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "canvas-images";
const MAX_PHOTOS = 10;

type Photo = { key: string; preview: string; path: string | null; error: string | null };

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );
}

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-neutral-500 focus:ring-2 focus:ring-neutral-300";

export function BookingForm(props: {
  slug: string;
  companyName: string;
  logoUrl: string | null;
  color: string;
  appointmentName: string;
  minutes: number;
  phone: string;
  website?: string;
  days: OpenDay[];
}) {
  const { color } = props;
  const params = useSearchParams();
  const router = useRouter();
  const ref = params.get("ref");
  const test = params.get("test") === "1";
  const [draftId] = useState(newId);
  const [date, setDate] = useState<string | null>(props.days[0]?.date ?? null);
  const [time, setTime] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [website, setWebsite] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<string | null>(null);

  const day = useMemo(() => props.days.find((d) => d.date === date) ?? null, [props.days, date]);
  const uploading = photos.some((p) => !p.path && !p.error);

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const files = Array.from(list).slice(0, Math.max(0, MAX_PHOTOS - photos.length));
    const added = files.map((f) => ({ key: newId(), preview: URL.createObjectURL(f), path: null, error: null }));
    setPhotos((was) => [...was, ...added]);
    await Promise.all(
      files.map(async (original, i) => {
        const key = added[i].key;
        const set = (patch: Partial<Photo>) => setPhotos((was) => was.map((p) => (p.key === key ? { ...p, ...patch } : p)));
        try {
          const file = await shrinkImage(original).catch(() => original);
          const type = /^image\/(png|webp)$/.test(file.type) ? file.type : "image/jpeg";
          const slot = await startBookingPhoto({ draftId, type, size: file.size, slug: props.slug });
          if (!slot.ok) return set({ error: slot.error });
          const sent = await createClient().storage.from(BUCKET).uploadToSignedUrl(slot.path, slot.uploadToken, file, { contentType: type });
          if (sent.error) return set({ error: "Didn't upload. Tap to remove and try again." });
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
    if (p.path) void dropBookingPhoto({ draftId, path: p.path });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date || !time) return setError("Pick a day and time first.");
    setSending(true);
    const res = await bookPartnerTime({ slug: props.slug, draftId, date, time, name, email, phone, address, notes, ref, test, website });
    setSending(false);
    if (res.ok) {
      setBooked(res.label);
      window.scrollTo({ top: 0 });
    } else {
      setError(res.message);
      // The time may have just gone: fetch the open times again.
      if (/pick another/i.test(res.message)) {
        setTime(null);
        router.refresh();
      }
    }
  }

  const header = (
    <PartnerHeader companyName={props.companyName} logoUrl={props.logoUrl} color={color} sub={props.appointmentName} />
  );

  if (booked)
    return (
      <div className="min-h-screen w-full">
        {header}
        <main className="mx-auto w-full max-w-xl px-4 py-8">
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto h-14 w-14" style={{ color }} />
            <h1 className="mt-3 text-2xl font-bold text-neutral-900">You&apos;re booked!</h1>
            <p className="mt-2 text-lg text-neutral-800">{booked}</p>
            <p className="mt-1 text-neutral-600">{address}</p>
            <p className="mt-4 text-sm text-neutral-600">
              We sent a confirmation to {email}.
              {props.phone ? ` Need to change it? Call or text ${props.phone}.` : ""}
            </p>
          </div>
        </main>
      </div>
    );

  return (
    <div className="min-h-screen w-full">
      {header}
      <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-5">
        <form onSubmit={submit} className="space-y-5">
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-neutral-900">
              <CalendarCheck className="h-5 w-5" style={{ color }} /> 1. Pick a time
            </h2>
            <p className="mt-1 flex items-center gap-1 text-sm text-neutral-600">
              <Clock className="h-4 w-4" /> {props.appointmentName}, about {props.minutes >= 60 ? `${Math.round((props.minutes / 60) * 10) / 10} hr` : `${props.minutes} min`}. Only open times are shown.
            </p>
            {props.days.length === 0 ? (
              <p className="mt-4 rounded-xl bg-neutral-100 p-4 text-neutral-700">
                Every time is booked right now.{props.phone ? ` Call or text ${props.phone} and we'll fit you in.` : " Please check back soon."}
              </p>
            ) : (
              <>
                <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
                  {props.days.map((d) => {
                    const on = d.date === date;
                    return (
                      <button
                        type="button"
                        key={d.date}
                        onClick={() => {
                          setDate(d.date);
                          setTime(null);
                        }}
                        className="shrink-0 rounded-xl border px-3 py-2 text-center"
                        style={on ? { background: color, borderColor: color, color: "#fff" } : { borderColor: "#d4d4d4" }}
                      >
                        <div className="text-xs font-semibold uppercase">{d.label.split(",")[0]}</div>
                        <div className="text-base font-bold">{d.label.split(", ")[1]}</div>
                      </button>
                    );
                  })}
                </div>
                {day && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {day.times.map((t) => {
                      const on = t.time === time;
                      return (
                        <button
                          type="button"
                          key={t.time}
                          onClick={() => setTime(t.time)}
                          className="rounded-xl border py-3 text-base font-semibold"
                          style={on ? { background: color, borderColor: color, color: "#fff" } : { borderColor: "#d4d4d4", color: "#171717" }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold text-neutral-900">2. Your details</h2>
            <input className={field} placeholder="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className={field} placeholder="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <input className={field} placeholder="Address (street, town, zip)" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <textarea className={`${field} min-h-28`} placeholder="What are you looking to get done?" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold text-neutral-900">3. Photos <span className="text-sm font-normal text-neutral-500">(optional)</span></h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((p) => (
                <button type="button" key={p.key} onClick={() => removePhoto(p)} className="relative aspect-square overflow-hidden rounded-xl bg-neutral-200" aria-label="Remove photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt="" className="h-full w-full object-cover" />
                  <span className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"><X className="h-3 w-3" /></span>
                  {!p.path && !p.error && <span className="absolute inset-0 flex items-center justify-center bg-black/30"><Loader2 className="h-6 w-6 animate-spin text-white" /></span>}
                  {p.error && <span className="absolute inset-x-0 bottom-0 bg-red-600 p-1 text-[10px] leading-tight text-white">{p.error}</span>}
                </button>
              ))}
              {photos.length < MAX_PHOTOS && (
                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-neutral-300 text-neutral-500">
                  <Camera className="h-7 w-7" />
                  <span className="mt-1 text-xs font-semibold">Add photos</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
                </label>
              )}
            </div>
          </section>

          {error && <p className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={sending || uploading || !props.days.length}
            className="w-full rounded-2xl py-4 text-lg font-bold text-white shadow-sm disabled:opacity-50"
            style={{ background: color }}
          >
            {sending ? "Booking…" : uploading ? "Uploading photos…" : time && day ? `Book ${day.label}, ${day.times.find((t) => t.time === time)?.label}` : "Book my time"}
          </button>
          {props.phone && (
            <p className="flex items-center justify-center gap-1 text-sm text-neutral-600">
              <Phone className="h-4 w-4" /> Questions? {props.phone}
            </p>
          )}
          {props.website && (
            <p className="text-center text-sm">
              <a href={props.website} target="_blank" rel="noreferrer" className="font-semibold underline" style={{ color }}>
                {props.website.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}
              </a>
            </p>
          )}
        </form>
      </main>
    </div>
  );
}
