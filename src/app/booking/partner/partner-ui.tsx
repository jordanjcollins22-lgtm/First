"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronDown, Copy, LogOut, MapPin, Phone, Mail } from "lucide-react";

import {
  assignBooking,
  logoutSchedulePartner,
  saveLogo,
  saveScheduleSettings,
  setBookingStatus,
  startLogoUpload,
} from "@/lib/actions/partner-schedule-actions";
import type { PartnerBooking } from "@/lib/data/partner-booking-data";
import { dayLabel, PIPELINE, stageOf, timeLabel, type BookingStatus, type PartnerBookingSettings } from "@/lib/partner-booking";
import type { SalesRep } from "@/lib/partner-team";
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
    <div className="mt-2 flex items-center gap-2">
      <input readOnly value={url.replace(/^https:\/\//, "")} aria-label="Link" className="min-w-0 flex-1 truncate bg-transparent text-sm text-neutral-800 outline-none" onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="flex shrink-0 items-center gap-1 rounded-xl px-4 py-2 font-semibold text-white"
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

type View = "list" | "calendar";

/** Schedule: a list or a month calendar, colored by sales rep. */
export function ScheduleView({ bookings, reps, today, color }: { bookings: PartnerBooking[]; reps: SalesRep[]; today: string; color: string }) {
  const [view, setView] = useState<View>("list");
  const [showPast, setShowPast] = useState(false);
  const [picked, setPicked] = useState<string | null>(today);
  const live = bookings.filter((b) => b.status !== "cancelled");
  const colorOf = (b: PartnerBooking) => stageOf(b.status).color;

  const toggle = (on: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      className="rounded-full border px-4 py-1.5 text-sm font-semibold"
      style={on ? { background: color, borderColor: color, color: "#fff" } : { borderColor: "#d4d4d4", color: "#404040", background: "#fff" }}
    >
      {label}
    </button>
  );

  let body: React.ReactNode;
  if (view === "calendar") {
    const dayList = picked ? live.filter((b) => b.date === picked) : [];
    body = (
      <div className="space-y-3">
        <CalendarMonth bookings={live} today={today} color={color} colorOf={colorOf} picked={picked} onPick={setPicked} />
        {picked && (
          <section>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-neutral-500">{dayLabel(picked)}</h2>
            {dayList.length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-neutral-600 shadow-sm">Nothing booked this day.</p>
            ) : (
              <div className="space-y-2">{dayList.map((b) => <BookingCard key={b.id} b={b} reps={reps} color={color} />)}</div>
            )}
          </section>
        )}
      </div>
    );
  } else {
    const key = (b: PartnerBooking) => `${b.date} ${b.time}`;
    const upcoming = live.filter((b) => b.date >= today).sort((a, b) => key(a).localeCompare(key(b)));
    const past = live.filter((b) => b.date < today).sort((a, b) => key(b).localeCompare(key(a)));
    const shown = showPast ? past : upcoming;
    const byDay = new Map<string, PartnerBooking[]>();
    for (const b of shown) byDay.set(b.date, [...(byDay.get(b.date) ?? []), b]);
    body = (
      <div className="space-y-4">
        <div className="flex gap-2">
          {toggle(!showPast, `Upcoming (${upcoming.length})`, () => setShowPast(false))}
          {toggle(showPast, `Past (${past.length})`, () => setShowPast(true))}
        </div>
        {byDay.size === 0 && (
          <p className="rounded-2xl bg-white p-5 text-neutral-600 shadow-sm">
            {showPast ? "Nothing in the past few weeks." : "No bookings yet. Send out your booking link."}
          </p>
        )}
        {[...byDay.entries()].map(([date, list]) => (
          <section key={date}>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-neutral-500">
              {date === today ? "Today, " : ""}
              {dayLabel(date)}
            </h2>
            <div className="space-y-2">{list.map((b) => <BookingCard key={b.id} b={b} reps={reps} color={color} />)}</div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-neutral-900">Schedule</h2>
        <div className="flex gap-2">
          {toggle(view === "list", "List", () => setView("list"))}
          {toggle(view === "calendar", "Calendar", () => setView("calendar"))}
        </div>
      </div>
      {body}
    </div>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function CalendarMonth({
  bookings,
  today,
  color,
  colorOf,
  picked,
  onPick,
}: {
  bookings: PartnerBooking[];
  today: string;
  color: string;
  colorOf: (b: PartnerBooking) => string;
  picked: string | null;
  onPick: (d: string) => void;
}) {
  const [ym, setYm] = useState(() => today.slice(0, 7));
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = first.getUTCDay();
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setYm(d.toISOString().slice(0, 7));
  };
  const byDay = new Map<string, PartnerBooking[]>();
  for (const b of bookings) byDay.set(b.date, [...(byDay.get(b.date) ?? []), b]);
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <section className="rounded-2xl bg-white p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} className="rounded-lg px-3 py-1 text-lg text-neutral-600" aria-label="Previous month">‹</button>
        <div className="font-bold text-neutral-900">{MONTHS[m - 1]} {y}</div>
        <button type="button" onClick={() => shift(1)} className="rounded-lg px-3 py-1 text-lg text-neutral-600" aria-label="Next month">›</button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs font-semibold text-neutral-500">
        {WEEKDAYS.map((w) => <div key={w} className="py-1">{w[0]}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={`x${i}`} />;
          const list = byDay.get(d) ?? [];
          const isToday = d === today;
          const isPicked = d === picked;
          return (
            <button
              type="button"
              key={d}
              onClick={() => onPick(d)}
              className="flex min-h-14 flex-col items-center rounded-lg border p-1 text-sm"
              style={{
                borderColor: isPicked ? color : "#f0f0f0",
                background: isPicked ? `${color}12` : "#fff",
                opacity: d < today ? 0.55 : 1,
              }}
            >
              <span className="font-semibold" style={isToday ? { color } : { color: "#262626" }}>{Number(d.slice(8))}</span>
              <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                {list.slice(0, 6).map((b) => (
                  <span key={b.id} className="h-2 w-2 rounded-full" style={{ background: colorOf(b) }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function BookingCard({ b, reps, color }: { b: PartnerBooking; reps: SalesRep[]; color: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const rep = reps.find((r) => r.id === b.assignedTo) ?? null;
  const run = (fn: () => Promise<{ ok: true } | { ok: false; message: string }>) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.ok) router.refresh();
      else setError(res.message);
    });
  const set = (status: BookingStatus) => run(() => setBookingStatus(b.id, status));
  const stage = stageOf(b.status);
  // Jordan 2026-12-19 ("a lot of visual clutter"): one line per visit; tap it for the details and buttons.
  const [open, setOpen] = useState(false);
  return (
    <article className="overflow-hidden rounded-2xl bg-white shadow-sm" style={{ borderLeft: `5px solid ${stage.color}` }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-sm font-bold" style={{ color }}>{timeLabel(b.time)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-neutral-900">{b.name}</span>
          <span className="block truncate text-sm text-neutral-500">
            {b.address.split(",")[0]}
            {b.refName ? ` · via ${b.refName}` : ""}
            {b.isTest ? " · test" : ""}
          </span>
        </span>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ background: stage.color }}>{stage.label}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="border-t border-neutral-100 px-4 pb-4 pt-3">
          <div className="flex gap-2">
            <a href={`tel:${b.phone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-100 py-2.5 text-sm font-semibold text-neutral-900">
              <Phone className="h-4 w-4" /> Call
            </a>
            <a
              href={`https://maps.google.com/?q=${encodeURIComponent(b.address)}`}
              target="_blank"
              rel="noreferrer"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-100 py-2.5 text-sm font-semibold text-neutral-900"
            >
              <MapPin className="h-4 w-4" /> Directions
            </a>
            <a href={`mailto:${b.email}`} aria-label="Email" className="flex items-center justify-center rounded-xl bg-neutral-100 px-4 py-2.5 text-neutral-900">
              <Mail className="h-4 w-4" />
            </a>
          </div>
          <p className="mt-3 text-sm text-neutral-600">
            {b.address} · {phoneLabel(b.phone)}
          </p>
          {b.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-900">&ldquo;{b.notes}&rdquo;</p>}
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
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-neutral-500">
              Stage
              <select
                className="mt-1 w-full rounded-lg border bg-white px-2 py-2 text-sm font-semibold"
                style={{ borderColor: stage.color, color: stage.color }}
                value={b.status}
                disabled={pending}
                onChange={(e) => set(e.target.value as BookingStatus)}
              >
                {PIPELINE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </label>
            {reps.length > 0 && (
              <label className="text-xs font-semibold text-neutral-500">
                Sales rep
                <select
                  className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900"
                  style={rep ? { borderColor: rep.color } : undefined}
                  value={b.assignedTo ?? ""}
                  disabled={pending}
                  onChange={(e) => run(() => assignBooking(b.id, e.target.value || null))}
                >
                  <option value="">No rep yet</option>
                  {reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Cancel ${b.name}'s booking? This frees the time for someone else.`)) set("cancelled");
            }}
            className="mt-3 text-sm font-semibold text-neutral-500 underline-offset-2 hover:underline disabled:opacity-50"
          >
            Cancel this visit
          </button>
        </div>
      )}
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
