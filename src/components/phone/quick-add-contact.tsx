"use client";

import { useState, useTransition } from "react";

import { quickAddContact } from "@/lib/actions/contact-trigger-actions";

export function QuickAddContact({ items }: { items: { key: string; n: number; label: string }[] }) {
  const [busy, start] = useTransition();
  const [item, setItem] = useState(items[0]?.key ?? "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [what, setWhat] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = () =>
    start(async () => {
      const r = await quickAddContact({ item, name, phone, note: what });
      setNote(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) {
        setName("");
        setPhone("");
        setWhat("");
      }
    });

  return (
    <div className="vx-card">
      <div className="vx-ct">Add someone you met or were handed</div>
      <select className="vx-why" value={item} onChange={(e) => setItem(e.target.value)} aria-label="Where they came from">
        {items.map((i) => (
          <option key={i.key} value={i.key}>
            #{i.n} {i.label}
          </option>
        ))}
      </select>
      <input className="vx-why" value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" aria-label="Their name" />
      <input className="vx-why" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" inputMode="tel" aria-label="Phone number" />
      <textarea className="vx-why" rows={2} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What do they need? (optional)" aria-label="What they need" />
      <button type="button" className="vx-cta" disabled={busy} onClick={save}>
        {busy ? "Saving…" : "Save"}
      </button>
      {note && <div className="vx-sm">{note.text}</div>}
    </div>
  );
}
