"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { STAGE_LABEL, actionRank, bookingDay, type Lead, type LeadBooking } from "@/lib/all-leads";

/** The heading over each group, most action first. */
const GROUPS = [
  "Visit today",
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

type Show = "all" | "booked" | "waiting";

/**
 * Every lead, one row each, grouped by how soon they need someone to act
 * (most first, no action last): who, whether they're on the calendar (and
 * when), where they came from and how far along. Search by name, phone or
 * address; the chips narrow to booked or not booked yet.
 */
export function LeadsList({ leads, ghlLocationId, today }: { leads: Lead[]; ghlLocationId: string | null; today: string }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const booked = leads.filter((l) => l.next).length;
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = q.replace(/\D/g, "");
    return leads.filter((l) => {
      if (show === "booked" && !l.next) return false;
      if (show === "waiting" && (l.next || l.stage === "sold" || l.stage === "done" || l.stage === "lost")) return false;
      if (!words.length) return true;
      const hay = `${l.name} ${l.address ?? ""} ${l.email ?? ""} ${l.sources.join(" ")}`.toLowerCase();
      if (digits.length >= 3 && (l.phone ?? "").replace(/\D/g, "").includes(digits)) return true;
      return words.every((w) => hay.includes(w));
    });
  }, [leads, q, show]);
  const waiting = leads.filter((l) => !l.next && l.stage !== "sold" && l.stage !== "done" && l.stage !== "lost").length;

  return (
    <div className="vx-leads">
      <input className="vx-leads-q" type="search" placeholder="Search name, phone or address" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
      <div className="vx-leads-chips" role="group" aria-label="Show">
        {(
          [
            ["all", `All ${leads.length}`],
            ["booked", `On the calendar ${booked}`],
            ["waiting", `Not booked yet ${waiting}`],
          ] as [Show, string][]
        ).map(([k, label]) => (
          <button key={k} type="button" className={show === k ? "on" : ""} aria-pressed={show === k} onClick={() => setShow(k)}>
            {label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="vx-cal-empty">No leads match.</p>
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
          return (
            <div key={l.key}>
              {heading && <h4 className="vx-leads-h">{heading} · {rows.filter((r) => actionRank(r, today) === rank).length}</h4>}
            <div className="vx-lead">
              <div className="vx-lead-top">
                <b className="vx-lead-name">{name}</b>
                {tel && (
                  <a href={`tel:${tel}`} className="vx-call">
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
              <div className="vx-lead-meta">
                <span className={`vx-lead-stage is-${l.stage}`}>{l.stage === "visit" && !l.next ? "Visit date passed" : STAGE_LABEL[l.stage]}</span>
                {l.notes.length > 0 && <span>{l.notes.join(" · ")}</span>}
                <span>{l.sources.join(" + ")}</span>
                {l.cameIn && <span>came in {cameIn(l.cameIn)}</span>}
              </div>
              {l.address && <div className="vx-lead-addr">{l.address}</div>}
            </div>
            </div>
          );
        })
      )}
    </div>
  );
}
