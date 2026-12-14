"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { markFreeSaltingUsed } from "@/lib/actions/proposal-actions";

/** The same-day bonus's free salting is done: one tap and it stops showing as owed. */
export function FreeSaltingButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <div className="vx-2b">
        <button
          type="button"
          className="vx-cta"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const r = await markFreeSaltingUsed(jobId);
              setNote(r.ok ? "Marked done." : r.error);
              router.refresh();
            })
          }
        >
          Free salting done
        </button>
      </div>
      {note && <div className="vx-note">{note}</div>}
    </>
  );
}
