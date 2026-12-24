import Link from "next/link";

import { subBidJobsFor, subBidSub } from "@/lib/sub-bids";

/**
 * One link per sub listing every open job we've sent them, each with its own
 * price page (Jordan, Dec 24: "a link I can send him where he's able to enter
 * his price per job").
 */
export default async function SubBidListPage({ params }: { params: Promise<{ sub: string }> }) {
  const { sub: slug } = await params;
  const sub = subBidSub(slug);
  if (!sub) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-20 text-center">
        <p className="text-lg font-semibold">This page isn&apos;t active.</p>
        <p className="text-sm text-neutral-600">If we sent you jobs to price, reply to our message and we&apos;ll resend the link.</p>
      </div>
    );
  }
  const jobs = subBidJobsFor(slug);
  const prefill = new URLSearchParams({ name: sub.name, company: sub.company }).toString();
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-3 py-5 sm:px-4">
      <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">JS Landscaping · jobs to price</p>
      <h1 className="mt-1 text-2xl font-bold text-neutral-900 sm:text-3xl">Hi {sub.name}, here are the jobs we&apos;d like your price on</h1>
      <p className="mt-2 text-neutral-700">Tap a job to see the sizes and scope, then type in your price. Each job gets its own price.</p>

      {jobs.length === 0 ? (
        <p className="mt-6 rounded-2xl bg-white p-5 text-center text-neutral-700 shadow">No open jobs right now. We&apos;ll text you when there&apos;s a new one.</p>
      ) : (
        <ul className="mt-5 space-y-3">
          {jobs.map((job) => (
            <li key={job.ref}>
              <Link href={`/bid/${job.ref}?${prefill}`} className="block rounded-2xl bg-white p-4 shadow ring-teal-700 hover:ring-2 sm:p-5">
                <p className="text-lg font-semibold text-neutral-900">{job.title}</p>
                <p className="mt-0.5 text-sm text-neutral-600">{job.town}</p>
                <p className="mt-2 text-neutral-800">{job.summary}</p>
                <span className="mt-3 inline-block rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">Enter my price</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-6 pb-6 text-center text-sm text-neutral-500">
        Questions? Call or text JS Landscaping at <a className="font-medium text-teal-700" href="tel:+14438191521">(443) 819-1521</a>.
      </p>
    </main>
  );
}
