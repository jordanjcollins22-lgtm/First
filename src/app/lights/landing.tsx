"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ChevronDown, Loader2 } from "lucide-react";

import { sendLightsSignup } from "@/lib/actions/partner-lights-actions";
import { lightsSourceFor, reportLightsConversion } from "@/lib/google-ads";

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#0d4f5b] focus:ring-2 focus:ring-[#0d4f5b]/20";

/**
 * The 3 biggest objections, most common first (Hormozi's landing page
 * framework: 3 bullets under the fold, in order of how often they come up).
 */
const OBJECTIONS: { q: string; a: string }[] = [
  {
    q: "How much will it cost?",
    a: "Roofline lights start at $450, and most houses land between $450 and $900. Your exact price comes with your free picture. Book the same day you get it and take 10% off.",
  },
  {
    q: "Will it hurt my roof or gutters?",
    a: "No. A local installer hangs everything with clips, never nails, and puts it all on a timer so it turns on by itself every night.",
  },
  {
    q: "What happens after Christmas?",
    a: "We come back in January and take everything down, and the lights are yours to keep. Any bulb out before New Year's, we fix it free. Bonus: a free salting this winter (buy 2, get the 3rd free).",
  },
];

/**
 * The Christmas lights landing page, built on Alex Hormozi's landing page
 * framework (Instagram, Dec 2026): a headline that promises one clear
 * outcome, a sub headline that clarifies it, a hero image that shows it,
 * a call to action that says what you get and how, a short form with a
 * one-line reason to fill it in, 3 objection bullets under the fold, legal
 * at the bottom, and nothing else on the page. Headline and picture match
 * the live Facebook ad ("Christmas lights hung for you, from $450").
 */
export function LightsLanding({ partner }: { partner: string }) {
  const params = useSearchParams();
  const test = params.get("test") === "1";
  const source = lightsSourceFor(partner, params);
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
    const result = await sendLightsSignup({ partner: source, name, phone, email, address, website, test });
    setSending(false);
    if (result.ok) {
      setDone(true);
      if (!test) reportLightsConversion();
    } else setError(result.error);
  }

  return (
    <div className="flex-1 bg-gradient-to-b from-[#0b1a2e] via-[#10233c] to-[#0b1a2e] text-white">
      <main className="mx-auto w-full max-w-md px-4 pb-10 pt-7">
        {/* Headline: stop them and promise one clear outcome. */}
        <h1 className="text-[2rem] font-extrabold leading-[1.1] tracking-tight">Christmas lights hung for you, from $450.</h1>
        {/* Sub headline: clarifies the promise. */}
        <p className="mt-3 text-lg leading-snug text-[#f5c26b]">You keep the lights. Takedown in January included.</p>

        {/* Hero image: proof of the outcome, and the free picture they get. */}
        <div className="relative mt-5 overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/lights/landing-hero.jpg"
            alt="A two-story house at dusk with warm white lights along every roofline and lit bushes out front"
            width={1200}
            height={793}
            fetchPriority="high"
            className="block w-full"
          />
          <div className="absolute left-2 top-2 overflow-hidden rounded-lg border-2 border-white shadow-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/lights/landing-before.jpg" alt="The same house in daylight, before" width={480} height={318} className="block w-24" />
            <span className="absolute inset-x-0 bottom-0 bg-black/70 py-0.5 text-center text-[10px] font-semibold">Your photo</span>
          </div>
          <span className="absolute bottom-2 left-2 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold">Design preview</span>
        </div>

        {/* Call to action + form: what they get and how, nothing else. */}
        <div id="get-picture" className="mt-5 rounded-2xl bg-white p-5 text-neutral-900 shadow-xl">
          {done ? (
            <div className="py-5 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#0d4f5b]" />
              <h2 className="mt-3 text-2xl font-bold">You&apos;re on the list</h2>
              <p className="mt-2 text-neutral-600">
                We&apos;ll text you a picture of your house lit up within 24 hours, with your exact price.
              </p>
            </div>
          ) : (
            <>
              <h2 className="text-xl font-bold leading-tight">Get a free picture of your house lit up</h2>
              <p className="mt-1 text-sm text-neutral-600">Tell us where you live and we&apos;ll text it to you within 24 hours, with your price.</p>
              <form onSubmit={submit} className="mt-4 space-y-3">
                <input
                  className={field}
                  placeholder="Street address and town"
                  autoComplete="street-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <input className={field} placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                <input className={field} placeholder="Cell phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <input className={field} placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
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
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#e8a93b] px-4 py-4 text-lg font-bold text-[#0b1a2e] shadow disabled:opacity-60"
                >
                  {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                  Text me my free picture
                </button>
              </form>
              {/* One line of justification: why give us your details. */}
              <p className="mt-3 text-center text-sm text-neutral-700">
                We use your address to draw lights on <em>your</em> house. No ladder, no obligation. Install days are limited.
              </p>
              <p className="mt-2 text-center text-[11px] leading-snug text-neutral-500">
                By tapping, you agree we can text and email you about your lights. Msg and data rates may apply. Reply STOP to opt out.
              </p>
            </>
          )}
        </div>

        {/* Under the fold: the 3 biggest objections, most common first. */}
        <div className="mt-6 space-y-2">
          {OBJECTIONS.map((o) => (
            <details key={o.q} className="group rounded-xl bg-white/[0.06] ring-1 ring-white/10">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 font-semibold">
                {o.q}
                <ChevronDown className="h-5 w-5 shrink-0 transition group-open:rotate-180" />
              </summary>
              <p className="px-4 pb-4 text-[15px] leading-relaxed text-white/80">{o.a}</p>
            </details>
          ))}
        </div>

        {/* Legal at the very bottom. */}
        <footer className="mt-10 space-y-1 text-center text-xs text-white/50">
          <p>J&apos;s Landscaping Services LLC · Harford County and nearby Baltimore County, MD</p>
          <p>House shown is a design preview. Starting price is for roofline lights.</p>
          <p>
            <a href="/privacy" className="underline">
              Privacy
            </a>
          </p>
        </footer>
      </main>
    </div>
  );
}
