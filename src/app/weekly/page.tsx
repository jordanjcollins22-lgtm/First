import { isSupabaseAdminConfigured } from "@/lib/env";
import { weeklyCanPay } from "@/lib/actions/public-weekly-actions";
import { WeeklyForm } from "@/components/weekly/weekly-form";

/**
 * The Every Week Yard Plan, on one page: address, price, what you get, book.
 * No sign-in, same as /salt.
 */
export const dynamic = "force-dynamic";

export default async function WeeklyPage() {
  if (!isSupabaseAdminConfigured) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <p className="text-lg font-semibold">We are not taking new plans right now.</p>
        <p className="text-sm text-muted-foreground">Call or text 443-819-1521 and we will tell you when spots open up.</p>
      </div>
    );
  }
  return <WeeklyForm canPay={await weeklyCanPay()} />;
}
