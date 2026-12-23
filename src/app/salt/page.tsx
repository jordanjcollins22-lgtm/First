import { isSupabaseAdminConfigured } from "@/lib/env";
import { saltOffer } from "@/lib/actions/public-salt-actions";
import { SaltForm } from "@/components/salt/salt-form";

/**
 * Prepaid ice melt, on one page.
 *
 * No sign-in and no account, because somebody deciding in October whether to
 * prepay a winter is not going to make one. The whole thing is four questions
 * and a card sheet, and every field after the fourth costs bookings.
 */
export const dynamic = "force-dynamic";

export default async function SaltPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Which ad they tapped, so the first screen shows that ad's picture and
  // words. Salting B links carry utm_content=salting-b; ad A, flyer QR codes
  // and plain visits all get A's look, which also fits someone who just
  // typed the address in.
  const tag = (await searchParams).utm_content;
  const adLook = (Array.isArray(tag) ? tag[0] : tag)?.toLowerCase().includes("salting-b") ? "b" : "a";

  if (!isSupabaseAdminConfigured) return <Closed />;

  const offer = await saltOffer();
  if (!offer) return <Closed />;

  return <SaltForm offer={offer} adLook={adLook} />;
}

function Closed() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-20 text-center">
      <p className="text-lg font-semibold">We are not taking prepaid salt orders right now.</p>
      <p className="text-sm text-muted-foreground">
        Get in touch and we will tell you when the next winter opens up.
      </p>
    </div>
  );
}
