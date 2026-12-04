"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * The tabs along the bottom of an app (Sales, Schedule). Each tab is built on
 * the server and some take seconds (every lead, HighLevel), so a tap used to
 * look like it did nothing until the whole page arrived (Jordan, Dec 1: "the
 * buttons don't work"). Now the tapped tab lights up at once and the page
 * says it's opening it.
 */
export function TabBar({
  label,
  current,
  tabs,
  fixed = false,
}: {
  label: string;
  current: string;
  tabs: { key: string; label: string; href: string }[];
  fixed?: boolean;
}) {
  const router = useRouter();
  const [opening, start] = useTransition();
  const [want, setWant] = useState(current);
  const on = opening ? want : current;
  const name = tabs.find((t) => t.key === want)?.label ?? "";

  return (
    <>
      {opening && (
        <div className="vx-tab-opening" role="status" aria-live="polite">
          <span className="vx-tab-spin" aria-hidden />
          Opening {name}…
        </div>
      )}
      <nav className={`vx-tabs${fixed ? " is-fixed" : ""}`} aria-label={label}>
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={t.key === on ? "on" : ""}
            aria-current={t.key === current ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              setWant(t.key);
              start(() => router.push(t.href));
            }}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
