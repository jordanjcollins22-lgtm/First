"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { clearProblem } from "@/lib/actions/inventory-office-actions";

/** "Handled" on a problem the crew flagged from the pick page. */
export function ClearProblemButton({ jobId, lineKey }: { jobId: string; lineKey: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await clearProblem(jobId, lineKey);
          router.refresh();
        })
      }
      className="ml-2 rounded border border-red-700 px-2 py-0.5 text-xs font-semibold disabled:opacity-40"
    >
      Handled
    </button>
  );
}
