"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";

import { sendLightsSignup } from "@/lib/actions/partner-lights-actions";

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#0d4f5b] focus:ring-2 focus:ring-[#0d4f5b]/20";

export function LightsForm({ partner }: { partner: string }) {
  const test = useSearchParams().get("test") === "1";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await sendLightsSignup({ partner, name, phone, email, address, website, test });
    setSending(false);
    if (result.ok) setDone(true);
    else setError(result.error);
  }

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
      <div className="overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/lights/example-house.jpg" alt="A house lit up with warm white Christmas lights, deck lights, lit bushes, candy canes and a Santa" className="block w-full" />
        <div className="p-5">
          {done ? (
            <div className="py-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#0d4f5b]" />
              <h1 className="mt-3 text-2xl font-semibold text-neutral-900">You&apos;re on the list</h1>
              <p className="mt-2 text-neutral-600">
                We&apos;ll send you a picture of your own house lit up, with your price, by text and email.
              </p>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-semibold text-neutral-900">Get your house lit up for Christmas</h1>
              <p className="mt-2 text-neutral-600">
                Warm white lights along the roofline, with extras like deck lights, lit bushes, candy canes and a Santa if you
                want them. We hang everything, put it on a timer and take it down in January.
              </p>
              <p className="mt-2 text-sm font-medium text-[#0d4f5b]">Install days are filling up for December.</p>
              <form onSubmit={submit} className="mt-5 space-y-3">
                <input className={field} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                <input className={field} placeholder="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <input
                  className={field}
                  placeholder="Street address and town"
                  autoComplete="street-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <input
                  className="hidden"
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                {error ? <p className="text-sm text-red-600">{error}</p> : null}
                <button
                  type="submit"
                  disabled={sending}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0d4f5b] px-4 py-3.5 text-base font-semibold text-white disabled:opacity-60"
                >
                  {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                  Send me my picture and price
                </button>
              </form>
            </>
          )}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-neutral-500">Harford County, MD</p>
    </main>
  );
}
