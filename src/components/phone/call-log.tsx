"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { logLeadCall } from "@/lib/actions/lead-call-actions";
import type { Lead } from "@/lib/all-leads";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/lead-calls";

// The browser's speech-to-text, where there is one (Chrome, Safari on iPhone).
type Recognizer = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
function speech(): (new () => Recognizer) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const addDays = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * After a call: how it went, and what they said (tap Talk and say it, or
 * type). A call back needs a day. Saved on the lead and on their HighLevel
 * contact.
 */
export function CallLog({ lead, today, onClose }: { lead: Lead; today: string; onClose: () => void }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [note, setNote] = useState("");
  const [callback, setCallback] = useState(addDays(today, 1));
  const [listening, setListening] = useState(false);
  // Only ever opened by a tap, so this runs in the browser.
  const [canTalk] = useState(() => Boolean(speech()));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, start] = useTransition();
  const rec = useRef<Recognizer | null>(null);
  const base = useRef("");

  useEffect(() => () => rec.current?.stop(), []);

  function talk() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = speech();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-US";
    r.continuous = true;
    r.interimResults = true;
    base.current = note ? `${note.trim()} ` : "";
    r.onresult = (e) => {
      let finals = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finals += res[0].transcript;
        else interim += res[0].transcript;
      }
      setNote(`${base.current}${finals}${interim}`.replace(/\s+/g, " "));
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  }

  function save() {
    if (!outcome) {
      setError("Pick how the call went.");
      return;
    }
    rec.current?.stop();
    setError(null);
    start(async () => {
      const res = await logLeadCall({
        customerId: lead.customerId,
        ghlContactId: lead.ghlContactId,
        phone: lead.phone,
        name: lead.name,
        outcome,
        note,
        callbackOn: outcome === "call_back" ? callback : null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(true);
      router.refresh();
      setTimeout(onClose, 900);
    });
  }

  if (saved) return <div className="vx-calllog is-saved">Saved.</div>;

  return (
    <div className="vx-calllog">
      <b>How did the call go?</b>
      <div className="vx-calllog-outcomes" role="group" aria-label="How the call went">
        {CALL_OUTCOMES.map((o) => (
          <button key={o.key} type="button" className={outcome === o.key ? "on" : ""} aria-pressed={outcome === o.key} onClick={() => setOutcome(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      {outcome === "call_back" && (
        <label className="vx-calllog-day">
          Call back on <input type="date" value={callback} min={today} onChange={(e) => setCallback(e.target.value)} />
        </label>
      )}
      <b>What did they say?</b>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder={canTalk ? "Tap Talk and say it, or type" : "Type it, or tap the microphone on your keyboard"}
      />
      <div className="vx-calllog-buttons">
        {canTalk && (
          <button type="button" className={`vx-calllog-talk${listening ? " on" : ""}`} onClick={talk}>
            {listening ? "■ Stop" : "🎤 Talk"}
          </button>
        )}
        <button type="button" className="vx-calllog-save" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className="vx-calllog-cancel" onClick={onClose} disabled={saving}>
          Cancel
        </button>
      </div>
      {error && <div className="vx-calllog-error">{error}</div>}
    </div>
  );
}
