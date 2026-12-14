"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { closeTicket } from "@/lib/actions/ticket-actions";

/** Close on a customer's ticket, with an optional note on what was done. */
export function CloseTicket({ id }: { id: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = () =>
    start(async () => {
      const r = await closeTicket(id, what);
      setNote(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });

  return (
    <>
      {open && (
        <textarea className="vx-why" rows={2} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What was done? (optional)" aria-label="What was done" />
      )}
      <div className="vx-2b">
        {open ? (
          <>
            <button type="button" className="vx-cta" disabled={busy} onClick={save}>
              {busy ? "Closing…" : "Close ticket"}
            </button>
            <button type="button" className="vx-cta vx-alt" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="vx-cta" onClick={() => setOpen(true)}>
            Close ticket
          </button>
        )}
      </div>
      {note && <div className={note.ok ? "vx-note ok" : "vx-note bad"}>{note.text}</div>}
    </>
  );
}
