import Link from "next/link";

import { STATUS_LABEL, type FlowStatus, type PassStep } from "@/lib/automation-runs";
import "./automations.css";

/** A time in the business's zone, short: "Dec 1, 3:15 PM". */
export function when(at: string | null | undefined): string {
  if (!at) return "";
  return new Date(at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function StatusTag({ status }: { status: FlowStatus }) {
  return <em className={`au-tag ${status}`}>{STATUS_LABEL[status]}</em>;
}

const PERIODS: [string, string][] = [
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["all", "All"],
];

/** The window the page shows, as links so it works without script. */
export function PeriodChips({ base, days }: { base: string; days: number | null }) {
  const on = days === null ? "all" : String(days);
  return (
    <div className="au-chips" aria-label="Time window">
      {PERIODS.map(([k, label]) => (
        <Link key={k} href={`${base}?days=${k}`} className={k === on ? "on" : undefined}>
          {label}
        </Link>
      ))}
    </div>
  );
}

/** Every step of an automation, with this person's time on the ones they reached. */
export function PersonSteps({ all, reached }: { all: string[]; reached: PassStep[] }) {
  const labels = [...all, ...reached.map((s) => s.label).filter((l) => !all.includes(l))];
  return (
    <ul className="au-steps">
      {labels.map((label) => {
        const s = reached.find((x) => x.label === label);
        return (
          <li key={label} className={s ? s.state : "todo"}>
            <span>
              {label}
              {s?.note ? <small>{s.note}</small> : null}
            </span>
            <em>{s ? when(s.at) || "Yes" : "Not yet"}</em>
          </li>
        );
      })}
    </ul>
  );
}

export function windowWords(days: number | null): string {
  return days === null ? "ever" : `in the last ${days} days`;
}
