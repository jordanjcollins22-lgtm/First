"use client";

import { useState, useTransition } from "react";

import { answerLeadQuote } from "@/lib/actions/lead-quote-actions";

/** The draft, editable, and Yes (send it to the lead) or No (and why). */
export function LeadAnswer({ token, draft }: { token: string; draft: string }) {
  const [message, setMessage] = useState(draft);
  const [saying, setSaying] = useState<"none" | "no">("none");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function answer(decision: "yes" | "no") {
    setError(null);
    start(async () => {
      const result = await answerLeadQuote({ token, decision, message, reason });
      if (result.ok) setDone(result.status === "sent" ? "Sent. It's in their HighLevel conversation." : "Skipped. Nothing was sent.");
      else setError(result.error);
    });
  }

  if (done) {
    return (
      <div className="rounded-xl border border-teal-700 p-4">
        <p className="font-medium">{done}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-sm text-muted-foreground">Draft reply (change it if you like)</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={6}
          className="mt-1 w-full rounded-lg border p-3 text-base"
        />
      </label>
      {saying === "no" ? (
        <div className="space-y-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why not? (I'll call them, wrong price, not a lead...)"
            className="w-full rounded-lg border p-3 text-base"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => answer("no")}
              className="flex-1 rounded-lg bg-gray-800 py-3 font-semibold text-white disabled:opacity-50"
            >
              Skip it
            </button>
            <button type="button" onClick={() => setSaying("none")} className="rounded-lg border px-4 py-3">
              Back
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending || !message.trim()}
            onClick={() => answer("yes")}
            className="flex-1 rounded-lg bg-teal-700 py-3 font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Sending..." : "Yes, send it"}
          </button>
          <button type="button" disabled={pending} onClick={() => setSaying("no")} className="flex-1 rounded-lg border py-3 font-semibold">
            No
          </button>
        </div>
      )}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
