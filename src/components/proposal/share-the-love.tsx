"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, MessageCircle, Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { dollars, shareMessage } from "@/lib/client-referral";

/**
 * "Share the love, earn rewards" — under the order confirmation.
 *
 * The client's own link in a box with a copy button, plus Text it (opens
 * their messages with the note filled in) and the phone's share sheet where
 * there is one. Nothing is sent by us: they pick who gets it.
 */
export function ShareTheLove({
  link,
  business,
  friendCreditCents,
  rewardCents,
}: {
  link: string;
  business: string;
  friendCreditCents: number;
  rewardCents: number;
}) {
  const [copied, setCopied] = useState(false);
  const message = shareMessage({ link, business, friendCreditCents });
  // Read after hydration, so the server's HTML and the phone's first render agree.
  const canShare = useSyncExternalStore(
    noop,
    () => typeof navigator.share === "function",
    () => false
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Older phones: the box is selectable, so they can still long-press it.
    }
  }

  async function share() {
    try {
      await navigator.share({ text: message });
    } catch {
      // Closed the sheet. Nothing to do.
    }
  }

  return (
    <section className="w-full rounded-2xl border border-border bg-background p-5 text-left shadow-sm">
      <h2 className="text-xl font-bold">Share the love, earn rewards!</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Share this link to give your friends {dollars(friendCreditCents)} off their first job. 💰
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        You&apos;ll earn {dollars(rewardCents)} toward your next service when their job is paid. 💵
      </p>

      <div className="mt-4 flex items-center gap-2 rounded-xl border border-border bg-muted/40 py-2 pl-3 pr-1">
        <input
          readOnly
          value={link}
          aria-label="Your share link"
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 truncate bg-transparent text-sm outline-none"
        />
        <Button type="button" variant="ghost" size="sm" onClick={copy} aria-label="Copy link">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          <span className="ml-1">{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="w-full">
          <a href={`sms:?&body=${encodeURIComponent(message)}`}>
            <MessageCircle className="mr-1 h-4 w-4" /> Text it
          </a>
        </Button>
        {canShare ? (
          <Button type="button" variant="outline" className="w-full" onClick={share}>
            <Share2 className="mr-1 h-4 w-4" /> Share
          </Button>
        ) : (
          <Button asChild variant="outline" className="w-full">
            <a href={`mailto:?subject=${encodeURIComponent(`${dollars(friendCreditCents)} off with ${business}`)}&body=${encodeURIComponent(message)}`}>
              <Share2 className="mr-1 h-4 w-4" /> Email it
            </a>
          </Button>
        )}
      </div>
    </section>
  );
}

function noop() {
  return () => {};
}
