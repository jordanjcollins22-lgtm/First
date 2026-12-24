"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";

import { sendSubBid } from "@/lib/actions/sub-bid-actions";

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20";

export function BidForm({ refId, open, priceIncludes }: { refId: string; open: boolean; priceIncludes: string[] }) {
  const params = useSearchParams();
  const test = params.get("test") === "1";
  // A sub's own list page links here with their name and company filled in.
  const [company, setCompany] = useState(params.get("company") ?? "");
  const [contactName, setContactName] = useState(params.get("name") ?? "");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [price, setPrice] = useState("");
  const [startDate, setStartDate] = useState("");
  const [needsSiteVisit, setNeedsSiteVisit] = useState(false);
  const [notes, setNotes] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await sendSubBid({ ref: refId, company, contactName, phone, email, price, startDate, needsSiteVisit, notes, website, test });
    setSending(false);
    if (result.ok) setDone(true);
    else setError(result.error);
  }

  if (!open) {
    return (
      <section className="mt-4 rounded-2xl bg-white p-5 text-center shadow">
        <p className="font-semibold text-neutral-900">This job is no longer taking bids.</p>
        <p className="mt-1 text-sm text-neutral-600">Thanks for looking. We&apos;ll send you the next one.</p>
      </section>
    );
  }

  if (done) {
    return (
      <section className="mt-4 rounded-2xl bg-white p-6 text-center shadow">
        <CheckCircle2 className="mx-auto h-12 w-12 text-teal-700" />
        <h2 className="mt-3 text-2xl font-semibold text-neutral-900">Got your price. Thank you!</h2>
        <p className="mt-2 text-neutral-600">Jace from JS Landscaping will call or text you about next steps.</p>
      </section>
    );
  }

  return (
    <section id="price" className="mt-4 rounded-2xl border-2 border-teal-700 bg-white p-4 shadow sm:p-5">
      <h2 className="text-xl font-semibold text-neutral-900">Your price</h2>
      <p className="mt-1 text-sm text-neutral-600">
        One total price for the whole job: {priceIncludes.join(", ").toLowerCase()}. If you need to see it first, tick the box
        and give your best estimate.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <input className={field} placeholder="Company name" autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} />
        <input className={field} placeholder="Your name" autoComplete="name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
        <input className={field} placeholder="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <input className={field} placeholder="Email (optional)" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-neutral-800">Total price for the job</span>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-neutral-500">$</span>
            <input className={`${field} pl-8 text-lg font-semibold`} placeholder="0" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-neutral-800">Earliest you could start</span>
          <input className={field} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="flex items-center gap-3 rounded-xl border border-neutral-200 px-4 py-3">
          <input type="checkbox" className="h-5 w-5 accent-teal-700" checked={needsSiteVisit} onChange={(e) => setNeedsSiteVisit(e.target.checked)} />
          <span className="text-neutral-800">I need to see the site before this price is final</span>
        </label>
        <textarea
          className={`${field} min-h-28`}
          placeholder="Notes: materials, what's included, anything else"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} />
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={sending}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-4 text-lg font-semibold text-white disabled:opacity-60"
        >
          {sending && <Loader2 className="h-5 w-5 animate-spin" />}
          Send my price
        </button>
      </form>
    </section>
  );
}
