import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";

import { townhomeOrderSummary } from "@/lib/actions/townhome-lights-actions";

export const dynamic = "force-dynamic";

/** Where Stripe sends them back. Settles the order itself in case the webhook is behind. */
export default async function TownhomeDonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await townhomeOrderSummary(id);

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
      <div className="rounded-2xl bg-white p-6 text-center shadow-xl">
        {!order ? (
          <>
            <h1 className="text-2xl font-semibold text-neutral-900">We couldn&apos;t find that order</h1>
            <p className="mt-2 text-neutral-600">Give us a call or text and we&apos;ll sort it out.</p>
          </>
        ) : order.paid || order.test ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#0d4f5b]" />
            <h1 className="mt-3 text-2xl font-semibold text-neutral-900">
              You&apos;re booked{order.firstName ? `, ${order.firstName}` : ""}!
            </h1>
            <p className="mt-2 text-neutral-600">
              {order.test ? "Test order, nothing was charged. " : `We got your ${order.total} payment. `}
              We&apos;ll text you to confirm your install day.
            </p>
            <dl className="mt-5 space-y-1 rounded-xl bg-neutral-50 p-4 text-left text-sm">
              <div className="flex justify-between gap-3"><dt className="text-neutral-500">Lights</dt><dd className="text-right text-neutral-900">{order.order}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-neutral-500">Address</dt><dd className="text-right text-neutral-900">{order.address}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-neutral-500">Day you asked for</dt><dd className="text-right text-neutral-900">{order.day}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-neutral-500">Paid</dt><dd className="text-right font-semibold text-neutral-900">{order.total}</dd></div>
            </dl>
          </>
        ) : (
          <>
            <Clock className="mx-auto h-12 w-12 text-[#0d4f5b]" />
            <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Waiting on your payment</h1>
            <p className="mt-2 text-neutral-600">
              If you just paid, refresh this page in a few seconds. If you closed the card form, you can{" "}
              <Link href="/lights/townhome" className="font-medium text-[#0d4f5b] underline">start again here</Link>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
