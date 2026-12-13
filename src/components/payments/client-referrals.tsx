"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { markReferralRewardGiven } from "@/lib/actions/client-referral-actions";
import { dollars, REFERRER_REWARD_CENTS } from "@/lib/client-referral";
import type { ClientReferralRow } from "@/lib/data/client-referral";

/**
 * Friends that clients sent us through their share link, and who is owed a
 * reward. Owed once the friend's job is paid; marked given once the office
 * has put the credit on the client's next job (or sent it).
 */
export function ClientReferrals({ rows }: { rows: ClientReferralRow[] }) {
  const owed = rows.filter((r) => r.paidAt && !r.rewardGivenAt);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Clients get a share link right after they order. A friend who books through it gets money off their first job, and
        the client earns {dollars(REFERRER_REWARD_CENTS)} once the friend&apos;s job is paid.
        {owed.length > 0 && <strong className="text-foreground"> {owed.length} reward{owed.length === 1 ? "" : "s"} owed.</strong>}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-border bg-card/60 px-3 py-3 text-sm text-muted-foreground">
          No friends have booked through a client&apos;s link yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Friend</th>
                <th className="px-3 py-2">Booked</th>
                <th className="px-3 py-2">Reward</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Row key={r.jobId} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Row({ row }: { row: ClientReferralRow }) {
  const [given, setGiven] = useState(Boolean(row.rewardGivenAt));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2 font-medium">{row.referrerName}</td>
      <td className="px-3 py-2">{row.friendName}</td>
      <td className="px-3 py-2 text-muted-foreground">{day(row.createdAt)}</td>
      <td className="px-3 py-2">
        {!row.paidAt ? (
          <span className="text-muted-foreground">Waiting on their payment</span>
        ) : (
          <div className="flex items-center gap-2">
            <span className={given ? "text-muted-foreground" : "font-semibold"}>
              {given ? "Given" : `Owed ${dollars(REFERRER_REWARD_CENTS)}`}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await markReferralRewardGiven(row.jobId, !given);
                  if (result.ok) setGiven(!given);
                  else setError(result.error ?? "Couldn't save.");
                })
              }
            >
              {given ? "Undo" : "Mark given"}
            </Button>
            {error && <span className="text-xs text-red-600">{error}</span>}
          </div>
        )}
      </td>
    </tr>
  );
}
