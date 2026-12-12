"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

import { startOvernightTree } from "@/lib/actions/overnight-tree-actions";
import { DEFAULT_TREE } from "@/lib/overnight-tree";

const field =
  "w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#14532d] focus:ring-2 focus:ring-[#14532d]/20";

const STEPS = [
  ["The day before", "We drop off a tiny real tree and a door board at your front door."],
  ["Bedtime", "Your kids plant it by the door and give it a cup of water."],
  ["Overnight", "You text us \"all clear\". We swap it at the door for a full-size, fresh-cut tree in its stand. Nobody has to let us in."],
  ["Morning", "It grew. Later that day we set it up inside: straight, on a mat, watered."],
  ["After Christmas", "We come back and take it away. Included."],
];

const FAQ = [
  ["Do I have to stay up?", "Only until the kids are asleep. Text us \"all clear\" and we're there between 9 PM and midnight."],
  ["Do you come inside at night?", "No. The swap is at your front door. Next day, at a time you pick, we bring it in and set it up."],
  ["When does it leave?", "Pick a day between Dec 26 and Jan 10. It's included."],
];

export function TreeForm({
  nights,
  trees,
}: {
  nights: { night: string; label: string; left: number }[];
  trees: { id: string; label: string }[];
}) {
  const test = useSearchParams().get("test") === "1";
  const firstOpen = nights.find((n) => n.left > 0)?.night ?? "";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [tree, setTree] = useState(DEFAULT_TREE);
  const [night, setNight] = useState(firstOpen);
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const soldOut = !firstOpen;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await startOvernightTree({ name, phone, email, address, tree, night, website, test });
    if (result.ok) {
      window.location.href = result.url;
      return;
    }
    setSending(false);
    setError(result.error);
  }

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
      <div className="overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/overnight-tree/hero.jpg"
          alt="A tiny real spruce in a bucket at bedtime, and a full-size Christmas tree the next morning"
          className="block w-full"
        />
        <div className="p-5">
          <h1 className="text-2xl font-semibold text-neutral-900">Your Christmas tree grows overnight.</h1>
          <p className="mt-2 text-neutral-600">
            Your kids plant a tiny real tree at bedtime. While they sleep, we swap it for a fresh-cut Christmas tree in its
            stand. One price: the tree, stand, mat, setup and takeaway after Christmas are all included.
          </p>

          <ol className="mt-4 space-y-2">
            {STEPS.map(([when, what], i) => (
              <li key={when} className="flex gap-3 text-sm text-neutral-700">
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-[#14532d] text-xs font-semibold text-white">
                  {i + 1}
                </span>
                <span>
                  <b className="text-neutral-900">{when}.</b> {what}
                </span>
              </li>
            ))}
          </ol>

          {soldOut ? (
            <p className="mt-6 rounded-xl bg-neutral-100 p-4 text-center text-neutral-700">
              Every swap night is booked for this year. Text us to get on next year&apos;s list.
            </p>
          ) : (
            <form onSubmit={submit} className="mt-6 space-y-3">
              <label className="block text-sm font-medium text-neutral-700">
                Your tree
                <select className={`${field} mt-1`} value={tree} onChange={(e) => setTree(e.target.value)}>
                  {trees.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}, all included
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-neutral-700">
                Swap night
                <select className={`${field} mt-1`} value={night} onChange={(e) => setNight(e.target.value)}>
                  {nights.map((n) => (
                    <option key={n.night} value={n.night} disabled={n.left === 0}>
                      {n.label}: {n.left === 0 ? "full" : `${n.left} ${n.left === 1 ? "spot" : "spots"} left`}
                    </option>
                  ))}
                </select>
              </label>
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
              <p className="text-sm font-semibold text-[#14532d]">
                Free: texts from the tree when it&apos;s thirsty, a growth certificate, and a picture of your house lit up
                for Christmas.
              </p>
              <p className="text-sm text-neutral-600">If we miss your swap night, you get every dollar back.</p>
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <button
                type="submit"
                disabled={sending}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 py-3.5 text-base font-semibold text-white disabled:opacity-60"
              >
                {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                Book my night
              </button>
              <p className="text-center text-xs text-neutral-500">We only do about 3 swaps a night.</p>
            </form>
          )}

          <ul className="mt-6 space-y-3 border-t border-neutral-200 pt-4">
            {FAQ.map(([q, a]) => (
              <li key={q} className="text-sm text-neutral-700">
                <b className="block text-neutral-900">{q}</b>
                {a}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-neutral-400">
            By booking you agree to get texts about your booking. Msg and data rates may apply. Reply STOP to stop.
          </p>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-white/70">JS Landscaping Services LLC, Harford County, MD</p>
    </main>
  );
}
