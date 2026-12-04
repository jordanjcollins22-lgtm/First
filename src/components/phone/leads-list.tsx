"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { JOURNEY, actionRank, bookingDay, journeyOf, type Journey, type Lead, type LeadBooking } from "@/lib/all-leads";
import { CallLog } from "@/components/phone/call-log";
import { outcomeLabel } from "@/lib/lead-calls";

/** The heading over each group, most action first. */
const GROUPS = [
  "Visit today or call back due",
  "Book a visit",
  "Proposal out, follow up",
  "Visit coming up",
  "Sold, needs a crew day",
  "Sold and scheduled, or done",
  "Said no",
];

const TZ = "America/New_York";

const when = (b: LeadBooking) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.at))
    return new Date(`${b.at}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const d = new Date(b.at);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }).replace(":00", "").toLowerCase();
  return `${day}, ${time}`;
};
const cameIn = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ }) : "";
const shortDay = (iso: string) =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? "UTC" : TZ,
  });

/**
 * Every lead, one row each. On top, the whole journey from new lead to a
 * happy client with how many are at each step (tap one to see just them).
 * Below, the leads grouped by how soon they need someone to act. Call opens
 * the phone and a box to say what they said.
 */
export function LeadsList({ leads, ghlLocationId, today }: { leads: Lead[]; ghlLocationId: string | null; today: string }) {
  const [q, setQ] = useState("");
  const [step, setStep] = useState<Journey | null>(null);
  const [calling, setCalling] = useState<string | null>(null);
  const journeyOfLead = useMemo(() => new Map(leads.map((l) => [l.key, journeyOf(l)])), [leads]);
  const counts = useMemo(() => {
    const m = new Map<Journey, number>();
    for (const j of journeyOfLead.values()) m.set(j, (m.get(j) ?? 0) + 1);
    return m;
  }, [journeyOfLead]);
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = q.replace(/\D/g, "");
    return leads.filter((l) => {
      if (step && journeyOfLead.get(l.key) !== step) return false;
      if (!words.length) return true;
      const hay = `${l.name} ${l.address ?? ""} ${l.email ?? ""} ${l.sources.join(" ")}`.toLowerCase();
      if (digits.length >= 3 && (l.phone ?? "").replace(/\D/g, "").includes(digits)) return true;
      return words.every((w) => hay.includes(w));
    });
  }, [leads, q, step, journeyOfLead]);

  return (
    <div className="vx-leads">
      <div className="vx-journey" role="group" aria-label="The journey, new lead to happy client">
        {JOURNEY.map((s, i) => (
          <button
            key={s.key}
            type="button"
            className={`vx-journey-step${step === s.key ? " on" : ""}${s.key === "lost" ? " is-lost" : ""}`}
            aria-pressed={step === s.key}
            onClick={() => setStep(step === s.key ? null : s.key)}
          >
            <b>{counts.get(s.key) ?? 0}</b>
            <span>
              {s.key === "lost" ? "" : `${i + 1}. `}
              {s.label}
            </span>
          </button>
        ))}
      </div>
      {step && (
        <button type="button" className="vx-journey-clear" onClick={() => setStep(null)}>
          Showing {JOURNEY.find((s) => s.key === step)!.label}. Show everyone
        </button>
      )}
      <input className="vx-leads-q" type="search" placeholder="Search name, phone or address" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
      {rows.length === 0 ? (
        <p className="vx-cal-empty">No leads here.</p>
      ) : (
        rows.map((l, i) => {
          const rank = actionRank(l, today);
          const heading = i === 0 || actionRank(rows[i - 1], today) !== rank ? GROUPS[rank] : null;
          const tel = (l.phone ?? "").replace(/[^\d+]/g, "");
          const ghl = !l.href && l.ghlContactId && ghlLocationId ? `https://app.gohighlevel.com/v2/location/${ghlLocationId}/contacts/detail/${l.ghlContactId}` : null;
          const name = l.href ? (
            <Link href={l.href}>{l.name}</Link>
          ) : ghl ? (
            <a href={ghl} target="_blank" rel="noreferrer">
              {l.name} ↗
            </a>
          ) : (
            l.name
          );
          const journey = JOURNEY.find((s) => s.key === journeyOfLead.get(l.key))!;
          const call = l.calls[0];
          return (
            <div key={l.key}>
              {heading && (
                <h4 className="vx-leads-h">
                  {heading} · {rows.filter((r) => actionRank(r, today) === rank).length}
                </h4>
              )}
              <div className="vx-lead">
                <div className="vx-lead-top">
                  <b className="vx-lead-name">{name}</b>
                  {tel && (
                    <a href={`tel:${tel}`} className="vx-call" onClick={() => setCalling(l.key)}>
                      Call
                    </a>
                  )}
                </div>
                {l.next ? (
                  <div className={`vx-lead-cal${bookingDay(l.next) === today ? " is-today" : ""}`}>
                    On the calendar: {when(l.next)} · {l.next.kind === "visit" ? l.next.what : `Crew: ${l.next.what}`}
                  </div>
                ) : (
                  <div className="vx-lead-cal is-none">
                    {l.stage === "done"
                      ? "Job done"
                      : l.stage === "sold"
                        ? "Not on the calendar: on the wait list (sold, no crew day yet)"
                        : l.stage === "new" || l.stage === "visit"
                          ? "Not on the calendar: evaluation to book"
                          : "Not on the calendar"}
                    {l.last ? ` (last: ${when(l.last)} · ${l.last.what})` : ""}
                  </div>
                )}
                {call && (
                  <div className={`vx-lead-call${call.callbackOn && call.callbackOn <= today ? " is-due" : ""}`}>
                    <b>
                      {shortDay(call.at)} call{call.by ? ` (${call.by})` : ""}: {outcomeLabel(call.outcome)}
                      {call.callbackOn ? ` · call back ${shortDay(call.callbackOn)}` : ""}
                    </b>
                    {call.note && <span>&ldquo;{call.note}&rdquo;</span>}
                    {l.calls.length > 1 && <small>{l.calls.length - 1} earlier call{l.calls.length > 2 ? "s" : ""}</small>}
                  </div>
                )}
                <div className="vx-lead-meta">
                  <span className={`vx-lead-stage is-${journey.key}`}>{journey.label}</span>
                  {l.notes.length > 0 && <span>{l.notes.join(" · ")}</span>}
                  <span>{l.sources.join(" + ")}</span>
                  {l.cameIn && <span>came in {cameIn(l.cameIn)}</span>}
                </div>
                {l.address && <div className="vx-lead-addr">{l.address}</div>}
                {calling === l.key ? (
                  <CallLog lead={l} today={today} onClose={() => setCalling(null)} />
                ) : (
                  <button type="button" className="vx-lead-log" onClick={() => setCalling(l.key)}>
                    Write down a call
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
