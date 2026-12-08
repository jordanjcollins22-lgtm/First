import { Suspense } from "react";

import { subBidJob } from "@/lib/sub-bids";
import { BidForm } from "./bid-form";

/**
 * A job we sub out, for a contractor to price: the map, each side's length,
 * the terrain, and a box for their price. No client name or street address.
 */
export default async function BidPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const job = subBidJob(ref);
  if (!job) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-20 text-center">
        <p className="text-lg font-semibold">This bid page isn&apos;t active.</p>
        <p className="text-sm text-neutral-600">If we sent you a job to price, reply to our message and we&apos;ll resend the link.</p>
      </div>
    );
  }
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-3 py-5 sm:px-4">
      <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">JS Landscaping · bid request</p>
      <h1 className="mt-1 text-2xl font-bold text-neutral-900 sm:text-3xl">{job.title}</h1>
      <p className="mt-1 text-neutral-600">{job.town}</p>
      <p className="mt-3 text-neutral-800">{job.summary}</p>
      <a href="#price" className="mt-3 inline-block rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">
        Enter your price
      </a>

      <a href={job.mapImage} target="_blank" rel="noreferrer" className="mt-4 block overflow-hidden rounded-2xl border border-neutral-300 bg-white shadow">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={job.mapImage} alt={job.mapAlt} className="block w-full" />
        <span className="block px-3 py-2 text-center text-xs text-neutral-500">Tap the map to open it full size</span>
      </a>

      <section className="mt-5 rounded-2xl bg-white p-4 shadow sm:p-5">
        <h2 className="text-lg font-semibold text-neutral-900">Footage by side</h2>
        <table className="mt-2 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-neutral-500">
              <th className="py-2 pr-2">Side</th>
              <th className="py-2 pr-2">Length</th>
              <th className="py-2">What&apos;s there</th>
            </tr>
          </thead>
          <tbody>
            {job.sides.map((side) => (
              <tr key={side.letter} className="border-b border-neutral-100 align-top">
                <td className="py-2 pr-2 font-semibold text-neutral-900">
                  {side.letter}. {side.name}
                </td>
                <td className="whitespace-nowrap py-2 pr-2 text-neutral-900">~{side.feet} ft</td>
                <td className="py-2 text-neutral-700">{side.note}</td>
              </tr>
            ))}
            <tr className="font-semibold text-neutral-900">
              <td className="py-2 pr-2">Total</td>
              <td className="whitespace-nowrap py-2 pr-2">~{job.totalFeet} ft</td>
              <td className="py-2 font-normal text-neutral-600">Measured from the 2025 county aerial, about plus or minus 10%.</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="mt-4 rounded-2xl bg-white p-4 shadow sm:p-5">
        <h2 className="text-lg font-semibold text-neutral-900">Scope</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-800">
          {job.scope.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section className="mt-4 rounded-2xl bg-white p-4 shadow sm:p-5">
        <h2 className="text-lg font-semibold text-neutral-900">Terrain (from the aerial)</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-800">
          {job.terrain.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <Suspense fallback={null}>
        <BidForm refId={job.ref} open={job.open} priceIncludes={job.priceIncludes} />
      </Suspense>

      <p className="mt-6 pb-6 text-center text-sm text-neutral-500">
        Questions? Call or text JS Landscaping at <a className="font-medium text-teal-700" href="tel:+14438191521">(443) 819-1521</a>.
      </p>
    </main>
  );
}
