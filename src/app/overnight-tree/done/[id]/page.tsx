import { CheckCircle2 } from "lucide-react";

import { overnightTreeSummary, settleOvernightTree } from "@/lib/actions/overnight-tree-actions";

/**
 * Where they land after paying. Settles the booking too, so a webhook that
 * is a few seconds behind never leaves them looking at "not paid yet".
 */
export const dynamic = "force-dynamic";

export default async function OvernightTreeDone({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await settleOvernightTree(id);
  const booking = await overnightTreeSummary(id);

  return (
    <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
      <div className="rounded-2xl bg-white p-6 text-center shadow-xl">
        {!booking ? (
          <p className="text-neutral-700">We couldn&apos;t find that booking. Text us and we&apos;ll sort it out.</p>
        ) : booking.paid || booking.test ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#14532d]" />
            <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Your night is booked{booking.test ? " (test)" : ""}</h1>
            <p className="mt-2 text-neutral-600">
              {booking.tree}, swap night {booking.night}. {booking.test ? "" : `Paid ${booking.total}.`}
            </p>
            <p className="mt-3 text-neutral-600">
              We&apos;ll text you to set up the drop-off the day before. On swap night, text us &quot;all clear&quot; once the
              kids are asleep.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold text-neutral-900">Almost there</h1>
            <p className="mt-2 text-neutral-600">
              We haven&apos;t seen your payment yet. If you just paid, refresh in a minute. Your night is held for 30 minutes.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
