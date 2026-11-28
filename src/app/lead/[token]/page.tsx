import type { Metadata } from "next";

import { LeadAnswer } from "@/components/lead/lead-answer";
import { loadLeadQuote } from "@/lib/data/lead-quote";
import { ghlContactUrl } from "@/lib/lead-quote";
import { env, isSupabaseAdminConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New lead · JS Landscaping",
  robots: { index: false, follow: false },
};

function money(cents: number | null): string {
  return cents == null ? "No price yet" : `$${(cents / 100).toLocaleString("en-US")}`;
}

/**
 * One new lead, for the account manager to say Yes or No to: who and where,
 * what they sent, the photos, the recommended price and how it was worked
 * out, and the draft reply, which they can change before it goes.
 */
export default async function LeadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = isSupabaseAdminConfigured ? await loadLeadQuote(token) : null;

  if (!quote) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16 text-center">
        <h1 className="text-lg font-semibold">This lead link doesn&apos;t work</h1>
        <p className="mt-2 text-sm text-muted-foreground">It may be from an old text. Check the HighLevel inbox.</p>
      </div>
    );
  }

  const answered =
    quote.status === "sent"
      ? `Sent${quote.decided_by ? ` by ${quote.decided_by}` : ""}.`
      : quote.status === "declined"
        ? `Skipped${quote.decided_by ? ` by ${quote.decided_by}` : ""}${quote.decline_reason ? `: ${quote.decline_reason}` : "."}`
        : quote.status === "failed"
          ? `Tried to send, HighLevel refused: ${quote.error ?? "unknown error"}. Reply from the HighLevel inbox.`
          : null;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 space-y-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-teal-700">New lead</p>
        <h1 className="text-xl font-semibold">{quote.contact_name ?? "Someone new"}</h1>
        <p className="text-sm text-muted-foreground">
          {[quote.area ?? quote.address ?? "No address yet", quote.source].filter(Boolean).join(" · ")}
        </p>
        {quote.phone ? <p className="text-sm">{quote.phone}</p> : null}
        <a
          className="mt-1 inline-block text-sm text-teal-700 underline"
          href={ghlContactUrl(env.ghlLocationId, quote.ghl_contact_id)}
          target="_blank"
          rel="noreferrer"
        >
          Open in HighLevel
        </a>
      </div>

      <div className="rounded-xl border p-4">
        <p className="text-sm text-muted-foreground">Wants</p>
        <p className="font-medium">{quote.work_summary ?? "Not clear yet"}</p>
        <p className="mt-3 text-sm text-muted-foreground">Recommended price</p>
        <p className="text-2xl font-semibold">{money(quote.price_cents)}</p>
        {quote.price_basis ? <p className="mt-1 text-xs text-muted-foreground">{quote.price_basis}</p> : null}
        {quote.confidence ? <p className="mt-1 text-xs text-muted-foreground">Confidence: {quote.confidence}</p> : null}
      </div>

      {quote.photo_urls.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {quote.photo_urls.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="Photo they sent" className="aspect-square w-full rounded-lg object-cover" />
            </a>
          ))}
        </div>
      ) : null}

      {quote.lead_message ? (
        <div className="rounded-xl bg-muted p-3">
          <p className="text-xs text-muted-foreground">What they sent</p>
          <p className="whitespace-pre-line text-sm">{quote.lead_message}</p>
        </div>
      ) : null}

      {answered ? (
        <div className="rounded-xl border border-teal-700 p-4">
          <p className="font-medium">{answered}</p>
          {quote.sent_text ? <p className="mt-2 text-sm text-muted-foreground">&ldquo;{quote.sent_text}&rdquo;</p> : null}
        </div>
      ) : (
        <LeadAnswer token={token} draft={quote.draft} />
      )}
    </div>
  );
}
