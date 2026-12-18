"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Loader2, Lock } from "lucide-react";

import { startTownhomeLightsOrder } from "@/lib/actions/townhome-lights-actions";
import {
  TAKEDOWN_CENTS,
  TOWNHOME_PACKAGES,
  dollars,
  townhomeTotalCents,
  type TownhomePackage,
} from "@/lib/townhome-lights";

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#0d4f5b] focus:ring-2 focus:ring-[#0d4f5b]/20";

const PACKAGES = Object.entries(TOWNHOME_PACKAGES) as [TownhomePackage, (typeof TOWNHOME_PACKAGES)[TownhomePackage]][];

export function TownhomeForm({ days }: { days: { key: string; label: string }[] }) {
  const test = useSearchParams().get("test") === "1";
  const [pkg, setPkg] = useState<TownhomePackage>("roofline");
  const [takedown, setTakedown] = useState(false);
  const [installDay, setInstallDay] = useState("any");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = townhomeTotalCents(pkg, takedown);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await startTownhomeLightsOrder({
      package: pkg,
      takedown,
      installDay,
      name,
      phone,
      email,
      address,
      note,
      website,
      test,
    });
    if (result.ok) {
      window.location.href = result.url;
      return;
    }
    setSending(false);
    setError(result.message);
  }

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
      <div className="overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/lights/example-house.jpg" alt="A house lit up with warm white Christmas lights" className="block w-full" />
        <div className="p-5">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#0d4f5b]">Leftover lights special</p>
          <h1 className="mt-1 text-2xl font-semibold text-neutral-900">Townhome roofline lights, $249 installed</h1>
          <p className="mt-2 text-neutral-600">
            Lights, clips, timer and setup. You don&apos;t touch a ladder. We only have material for a handful of homes, so
            once it&apos;s gone, it&apos;s gone.
          </p>

          <form onSubmit={submit} className="mt-5 space-y-5">
            <section>
              <h2 className="text-sm font-semibold text-neutral-900">1. Pick your package</h2>
              <div className="mt-2 space-y-2">
                {PACKAGES.map(([key, p]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPkg(key)}
                    className={`flex w-full items-start gap-3 rounded-xl border-2 p-3 text-left ${
                      pkg === key ? "border-[#0d4f5b] bg-[#0d4f5b]/5" : "border-neutral-200"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        pkg === key ? "border-[#0d4f5b] bg-[#0d4f5b] text-white" : "border-neutral-300"
                      }`}
                    >
                      {pkg === key ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-neutral-900">{p.label}</span>
                        <span className="font-semibold text-neutral-900">{dollars(p.cents)}</span>
                      </span>
                      <span className="mt-0.5 block text-sm text-neutral-600">{p.detail}</span>
                    </span>
                  </button>
                ))}
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-neutral-200 p-3">
                  <input
                    type="checkbox"
                    checked={takedown}
                    onChange={(e) => setTakedown(e.target.checked)}
                    className="h-5 w-5 accent-[#0d4f5b]"
                  />
                  <span className="flex-1 text-sm text-neutral-800">Take them down for me after the holidays</span>
                  <span className="text-sm font-semibold text-neutral-900">+{dollars(TAKEDOWN_CENTS)}</span>
                </label>
              </div>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-neutral-900">2. Which day works best?</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {days.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setInstallDay(d.key)}
                    className={`rounded-full border px-3 py-1.5 text-sm ${
                      installDay === d.key
                        ? "border-[#0d4f5b] bg-[#0d4f5b] text-white"
                        : "border-neutral-300 text-neutral-700"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-neutral-900">3. Your details</h2>
              <input className={field} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              <input className={field} placeholder="Cell phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <input
                className={field}
                placeholder="Street address and town"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
              <input
                className={field}
                placeholder="Anything we should know? (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <input
                className="hidden"
                tabIndex={-1}
                aria-hidden="true"
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </section>

            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <button
              type="submit"
              disabled={sending}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0d4f5b] px-4 py-3.5 text-base font-semibold text-white disabled:opacity-60"
            >
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lock className="h-4 w-4" />}
              Book and pay {dollars(total)}
            </button>
            <p className="text-center text-xs text-neutral-500">
              {test ? "Test mode: no card is charged." : "Secure checkout by Stripe. Card, Apple Pay or Google Pay."}
            </p>
          </form>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-neutral-500">JS Landscaping, Harford County, MD</p>
    </main>
  );
}
