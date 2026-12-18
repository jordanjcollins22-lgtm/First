"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Copy, LogOut, MapPin, Phone, Mail } from "lucide-react";

import {
  logoutSchedulePartner,
  saveLogo,
  saveScheduleSettings,
  setBookingStatus,
  startLogoUpload,
} from "@/lib/actions/partner-schedule-actions";
import type { PartnerBooking } from "@/lib/data/partner-booking-data";
import { dayLabel, timeLabel, type PartnerBookingSettings } from "@/lib/partner-booking";
import { createClient } from "@/lib/supabase/client";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-base text-neutral-900 outline-none focus:border-neutral-500";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Log out"
      className="rounded-lg p-2 text-white/80 hover:bg-white/10"
      onClick={async () => {
        await logoutSchedulePartner();
        router.push("/booking/login");
      }}
    >
      <LogOut className="h-5 w-5" />
    </button>
  );
}

export function CopyLink({ url, color }: { url: string; color: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 flex gap-2">
      <input readOnly value={url} className={`${field} text-sm`} onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="flex shrink-0 items-center gap-1 rounded-xl px-4 font-semibold text-white"
        style={{ background: color }}
        onClick={async () => {
          await navigator.clipboard.writeText(url).catch(() => undefined);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function phoneLabel(e164: string): string {
  const d = e164.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : e164;
}

export function BookingList({ bookings, today, color }: { bookings: PartnerBooking[]; today: string; color: string }) {
  const [showPast, setShowPast] = useState(false);
  const live = bookings.filter((b) => b.status !== "cancelled");
  const upcoming = live.filter((b) => b.date >= today);
  const past = live.filter((b) => b.date < today).reverse();
  const shown = showPast ? past : upcoming;
  const byDay = new Map<string, PartnerBooking[]>();
  for (const b of shown) byDay.set(b.date, [...(byDay.get(b.date) ?? []), b]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {[
          { on: !showPast, label: `Upcoming (${upcoming.length})`, past: false },
          { on: showPast, label: `Past week (${past.length})`, past: true },
        ].map((b) => (
          <button
            key={b.label}
            type="button"
            onClick={() => setShowPast(b.past)}
            className="rounded-full border px-4 py-1.5 text-sm font-semibold"
            style={b.on ? { background: color, borderColor: color, color: "#fff" } : { borderColor: "#d4d4d4", color: "#404040" }}
          >
            {b.label}
          </button>
        ))}
      </div>
      {byDay.size === 0 && (
        <p className="rounded-2xl bg-white p-5 text-neutral-600 shadow-sm">
          {showPast ? "Nothing in the past week." : "No bookings yet. Share your booking link from the Links tab."}
        </p>
      )}
      {[...byDay.entries()].map(([date, list]) => (
        <section key={date}>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-neutral-500">
            {date === today ? "Today, " : ""}
            {dayLabel(date)}
          </h2>
          <div className="space-y-3">
            {list.map((b) => (
              <BookingCard key={b.id} b={b} color={color} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function BookingCard({ b, color }: { b: PartnerBooking; color: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (status: "booked" | "done" | "cancelled") =>
    start(async () => {
      setError(null);
      const res = await setBookingStatus(b.id, status);
      if (res.ok) router.refresh();
      else setError(res.message);
    });
  return (
    <article className="rounded-2xl bg-white p-4 shadow-sm" style={{ opacity: b.status === "done" ? 0.7 : 1 }}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-lg font-bold" style={{ color }}>{timeLabel(b.time)}</div>
          <div className="text-lg font-semibold text-neutral-900">{b.name}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          {b.refName && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Sent by {b.refName}</span>}
          {b.status === "done" && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Done</span>}
          {b.isTest && <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-semibold text-neutral-700">Test</span>}
        </div>
      </div>
      <div className="mt-2 space-y-1 text-sm text-neutral-800">
        <a className="flex items-center gap-2 underline-offset-2 hover:underline" href={`https://maps.google.com/?q=${encodeURIComponent(b.address)}`} target="_blank" rel="noreferrer">
          <MapPin className="h-4 w-4 shrink-0 text-neutral-500" /> {b.address}
        </a>
        <a className="flex items-center gap-2 hover:underline" href={`tel:${b.phone}`}>
          <Phone className="h-4 w-4 shrink-0 text-neutral-500" /> {phoneLabel(b.phone)}
        </a>
        <a className="flex items-center gap-2 break-all hover:underline" href={`mailto:${b.email}`}>
          <Mail className="h-4 w-4 shrink-0 text-neutral-500" /> {b.email}
        </a>
      </div>
      {b.notes && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-neutral-50 p-3 text-sm text-neutral-800">{b.notes}</p>}
      {b.photoUrls.length > 0 && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {b.photoUrls.map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer" className="aspect-square overflow-hidden rounded-lg bg-neutral-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" className="h-full w-full object-cover" />
            </a>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        {b.status === "booked" ? (
          <button type="button" disabled={pending} onClick={() => set("done")} className="flex-1 rounded-xl py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: color }}>
            Mark done
          </button>
        ) : (
          <button type="button" disabled={pending} onClick={() => set("booked")} className="flex-1 rounded-xl border border-neutral-300 py-2 text-sm font-semibold text-neutral-800 disabled:opacity-50">
            Not done yet
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Cancel ${b.name}'s booking? This frees the time for someone else.`)) set("cancelled");
          }}
          className="rounded-xl border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-700 disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </article>
  );
}

export function SettingsForm({
  companyName: startName,
  logoUrl,
  settings,
}: {
  companyName: string;
  logoUrl: string | null;
  settings: PartnerBookingSettings;
}) {
  const router = useRouter();
  const [companyName, setCompanyName] = useState(startName);
  const [s, setS] = useState(settings);
  const [timesText, setTimesText] = useState(settings.times.join(", "));
  const [newBlocked, setNewBlocked] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [logoBusy, setLogoBusy] = useState(false);
  const upd = (patch: Partial<PartnerBookingSettings>) => setS((was) => ({ ...was, ...patch }));

  function parseTimes(v: string): string[] {
    return v
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .map((t) => {
        const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
        if (!m) return "";
        let h = Number(m[1]);
        const min = m[2] ?? "00";
        if (m[3] === "pm" && h < 12) h += 12;
        if (m[3] === "am" && h === 12) h = 0;
        if (!m[3] && h >= 1 && h <= 6) h += 12; // "2" means 2 PM
        return h <= 23 ? `${String(h).padStart(2, "0")}:${min}` : "";
      })
      .filter(Boolean);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const times = parseTimes(timesText);
    start(async () => {
      const res = await saveScheduleSettings({ companyName, settings: { ...s, times } });
      setMsg(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.message });
      if (res.ok) router.refresh();
    });
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    setLogoBusy(true);
    setMsg(null);
    try {
      const type = /^image\/(png|webp)$/.test(file.type) ? file.type : "image/jpeg";
      const slot = await startLogoUpload({ type, size: file.size });
      if (!slot.ok) return setMsg({ ok: false, text: slot.error });
      const sent = await createClient().storage.from("canvas-images").uploadToSignedUrl(slot.path, slot.uploadToken, file, { contentType: type });
      if (sent.error) return setMsg({ ok: false, text: "The logo didn't upload. Try again." });
      const res = await saveLogo(slot.path);
      setMsg(res.ok ? { ok: true, text: "Logo saved." } : { ok: false, text: res.message });
      router.refresh();
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-neutral-900">Your company</h2>
        <label className="block text-sm font-semibold text-neutral-700">
          Company name
          <input className={`${field} mt-1`} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
        </label>
        <div className="flex items-center gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="Logo" className="h-16 w-16 rounded-lg border border-neutral-200 object-contain p-1" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 text-xs text-neutral-500">No logo</div>
          )}
          <label className="cursor-pointer rounded-xl border border-neutral-300 px-4 py-2 text-sm font-semibold text-neutral-800">
            {logoBusy ? "Uploading…" : logoUrl ? "Change logo" : "Upload logo"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void uploadLogo(e.target.files?.[0])} />
          </label>
        </div>
        <label className="block text-sm font-semibold text-neutral-700">
          Color
          <div className="mt-1 flex items-center gap-2">
            <input type="color" value={s.brandColor} onChange={(e) => upd({ brandColor: e.target.value })} className="h-11 w-16 rounded-lg border border-neutral-300" />
            <span className="text-sm text-neutral-600">{s.brandColor}</span>
          </div>
        </label>
        <label className="block text-sm font-semibold text-neutral-700">
          Phone clients can call or text
          <input className={`${field} mt-1`} value={s.phone} onChange={(e) => upd({ phone: e.target.value })} placeholder="(410) 555-1234" />
        </label>
        <label className="block text-sm font-semibold text-neutral-700">
          Website
          <input className={`${field} mt-1`} value={s.website} onChange={(e) => upd({ website: e.target.value })} placeholder="https://www.yourcompany.com" />
        </label>
        <label className="block text-sm font-semibold text-neutral-700">
          Email me when someone books
          <input className={`${field} mt-1`} type="email" value={s.notifyEmail} onChange={(e) => upd({ notifyEmail: e.target.value })} placeholder="you@company.com" />
        </label>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-neutral-900">When clients can book</h2>
        <label className="block text-sm font-semibold text-neutral-700">
          What they&apos;re booking
          <input className={`${field} mt-1`} value={s.appointmentName} onChange={(e) => upd({ appointmentName: e.target.value })} />
        </label>
        <div>
          <div className="text-sm font-semibold text-neutral-700">Days</div>
          <div className="mt-1 flex flex-wrap gap-2">
            {WEEKDAYS.map((w, i) => {
              const on = s.days.includes(i);
              return (
                <button
                  type="button"
                  key={w}
                  onClick={() => upd({ days: on ? s.days.filter((d) => d !== i) : [...s.days, i].sort() })}
                  className="rounded-lg border px-3 py-2 text-sm font-semibold"
                  style={on ? { background: s.brandColor, borderColor: s.brandColor, color: "#fff" } : { borderColor: "#d4d4d4", color: "#404040" }}
                >
                  {w}
                </button>
              );
            })}
          </div>
        </div>
        <label className="block text-sm font-semibold text-neutral-700">
          Start times (one client each)
          <input className={`${field} mt-1`} value={timesText} onChange={(e) => setTimesText(e.target.value)} placeholder="10am, 12pm, 2pm" />
          <span className="mt-1 block text-xs font-normal text-neutral-500">
            Now: {parseTimes(timesText).map(timeLabel).join(", ") || "none"}
          </span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-semibold text-neutral-700">
            Each visit (minutes)
            <input className={`${field} mt-1`} type="number" min={15} value={s.minutes} onChange={(e) => upd({ minutes: Number(e.target.value) })} />
          </label>
          <label className="block text-sm font-semibold text-neutral-700">
            Book up to (days ahead)
            <input className={`${field} mt-1`} type="number" min={1} max={90} value={s.daysAhead} onChange={(e) => upd({ daysAhead: Number(e.target.value) })} />
          </label>
        </div>
        <div>
          <div className="text-sm font-semibold text-neutral-700">Days off</div>
          <div className="mt-1 flex gap-2">
            <input type="date" className={field} value={newBlocked} onChange={(e) => setNewBlocked(e.target.value)} />
            <button
              type="button"
              className="shrink-0 rounded-xl border border-neutral-300 px-4 text-sm font-semibold"
              onClick={() => {
                if (newBlocked && !s.blockedDates.includes(newBlocked)) upd({ blockedDates: [...s.blockedDates, newBlocked].sort() });
                setNewBlocked("");
              }}
            >
              Add
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {s.blockedDates.map((d) => (
              <button type="button" key={d} onClick={() => upd({ blockedDates: s.blockedDates.filter((x) => x !== d) })} className="rounded-full bg-neutral-100 px-3 py-1 text-sm text-neutral-700">
                {dayLabel(d)} ✕
              </button>
            ))}
          </div>
        </div>
      </section>

      {msg && <p className={msg.ok ? "text-green-700" : "text-red-600"}>{msg.text}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-2xl py-4 text-lg font-bold text-white disabled:opacity-50" style={{ background: s.brandColor }}>
        {pending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
