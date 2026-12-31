import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

import { isSupabaseAdminConfigured } from "@/lib/env";
import { settleWeeklyOrder, weeklyOrderSummary } from "@/lib/actions/public-weekly-actions";
import { TrackStep } from "@/components/landing/track-step";

/**
 * Where they land after paying. Settled here as well as on the webhook, so
 * somebody who just paid never sees "not paid yet". The page's job is to
 * answer "what happens now".
 */
export const dynamic = "force-dynamic";

export default async function WeeklyDonePage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { orderId } = await params;
  const { paid } = await searchParams;
  if (!isSupabaseAdminConfigured) return <NotFound />;
  if (paid) await settleWeeklyOrder(orderId).catch(() => {});

  const order = await weeklyOrderSummary(orderId).catch(() => null);
  if (!order) return <NotFound />;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-12">
      {order.paid && <TrackStep page="weekly" step="paid" />}
      <div className="flex flex-col items-center gap-2 text-center">
        <CheckCircle2 className="h-10 w-10 text-primary" />
        <h1 className="text-2xl font-bold">{order.paid ? "Welcome to the Every Week Yard Plan." : "Nearly there."}</h1>
        <p className="text-sm text-muted-foreground">
          {order.paid
            ? `Thanks ${order.name.split(" ")[0]}. Your yard is taken care of, every week of the year.`
            : "Your payment is still going through. Give it a moment and refresh."}
        </p>
      </div>

      <dl className="divide-y divide-border rounded-xl border border-border">
        <Row label="Address" value={order.address} />
        <Row label="Plan" value={order.size} />
        <Row label="Paid" value={order.payWay === "year" ? `${order.amount} for the year` : `${order.amount} a month`} />
      </dl>

      <section className="rounded-xl border border-border bg-muted/30 p-4">
        <p className="text-sm font-medium">What happens now</p>
        <p className="mt-1 text-sm text-muted-foreground">
          We’ll call or text you within one business day to pick your weekly day and walk through anything you want us to focus on.
          After every visit you get a text with photos of what we did. Want something done? Just text us and we’ll fit it into your next visit.
        </p>
      </section>

      <p className="text-center text-sm">
        Questions? Call or text{" "}
        <a href="tel:+14438191521" className="font-semibold underline">
          443-819-1521
        </a>
      </p>
      <p className="text-center text-xs text-muted-foreground">
        <Link href="/weekly" className="underline">
          Sign up another property
        </Link>
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-sm font-medium">{value}</dd>
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-20 text-center">
      <p className="text-lg font-semibold">We cannot find that order.</p>
      <p className="text-sm text-muted-foreground">If you have paid and this is not right, call or text 443-819-1521.</p>
    </div>
  );
}
