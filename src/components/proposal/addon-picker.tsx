"use client";

import type { ReactNode } from "react";
import { CheckCircle2, Circle, Square, SquareCheck } from "lucide-react";

import { cn } from "@/lib/utils";
import { addonLines, areaPick, type ProposalAddon } from "@/lib/proposal-addons";

const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString()}`;

/**
 * Extras the client can add when they accept, like Christmas lights. Each is
 * a box to tick, with its price and what it covers. An add-on split into
 * areas (roofline, bushes...) gets one box per area instead, each with its
 * own price, so the client takes only the parts they want. Once the
 * proposal is answered, only what they added is shown, as added.
 */
export function AddonPicker({
  addons,
  selected,
  onToggle,
  locked,
}: {
  addons: ProposalAddon[];
  selected: string[];
  onToggle: (key: string) => void;
  locked: boolean;
}) {
  const shown = locked ? addons.filter((a) => a.chosen) : addons;
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{locked ? "Added to your proposal" : "Add to your proposal"}</h2>
      {shown.map((addon) => (addon.areas ? <AreaAddon key={addon.key} addon={addon} selected={selected} onToggle={onToggle} locked={locked} /> : <WholeAddon key={addon.key} addon={addon} selected={selected} onToggle={onToggle} locked={locked} />))}
    </div>
  );
}

/** The add-on's picture, when it has one: what it will look like on their property. */
function AddonImage({ addon }: { addon: ProposalAddon }) {
  if (!addon.imageUrl) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={addon.imageUrl} alt={`${addon.name} on your property`} loading="lazy" className="mb-2 w-full rounded-xl border object-cover" />
  );
}

type Props = { addon: ProposalAddon; selected: string[]; onToggle: (key: string) => void; locked: boolean };

function Tick({ id, on, locked, onToggle, className, children }: { id: string; on: boolean; locked: boolean; onToggle: (key: string) => void; className: string; children: ReactNode }) {
  const Box = locked ? CheckCircle2 : on ? SquareCheck : Square;
  const body = (
    <>
      <Box className={cn("mt-0.5 h-6 w-6 shrink-0", on ? "text-primary" : "text-muted-foreground")} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </>
  );
  return locked ? (
    <div className={className}>{body}</div>
  ) : (
    <button type="button" role="checkbox" aria-checked={on} className={className} onClick={() => onToggle(id)}>
      {body}
    </button>
  );
}

function WholeAddon({ addon, selected, onToggle, locked }: Props) {
  const on = locked || selected.includes(addon.key);
  return (
    <Tick
      id={addon.key}
      on={on}
      locked={locked}
      onToggle={onToggle}
      className={cn("flex w-full items-start gap-3 rounded-2xl border p-4 text-left", on ? "border-primary bg-primary/5" : "border-border")}
    >
      <AddonImage addon={addon} />
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{addon.name}</p>
        <p className="shrink-0 font-semibold text-primary">+{dollars(addon.priceCents)}</p>
      </div>
      <ul className="mt-1 flex flex-col gap-0.5">
        {addonLines(addon).map((line) => (
          <li key={line} className="text-sm text-muted-foreground">
            {line}
          </li>
        ))}
      </ul>
      {!locked && <p className="mt-2 text-xs text-muted-foreground">{on ? "Added. Tap to remove." : "Tap to add it."}</p>}
    </Tick>
  );
}

function AreaAddon({ addon, selected, onToggle, locked }: Props) {
  const areas = (addon.areas ?? []).filter((a) => !locked || a.chosen);
  const ids = areas.map((a) => areaPick(addon.key, a.key));
  const picked = locked ? areas : areas.filter((a, i) => selected.includes(ids[i]));
  const pickedCents = picked.reduce((sum, a) => sum + a.priceCents, 0);
  // The area list is already the "what we decorate", so it is not repeated.
  const lines = addonLines({ ...addon, decorate: "", areas: undefined });
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl border p-4", picked.length ? "border-primary bg-primary/5" : "border-border")}>
      <AddonImage addon={addon} />
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{addon.name}</p>
        {picked.length > 0 && <p className="shrink-0 font-semibold text-primary">+{dollars(pickedCents)}</p>}
      </div>
      {!locked && <p className="text-sm text-muted-foreground">Pick the areas you want decorated. Each one has its own price.</p>}
      <div className="flex flex-col gap-2">
        {areas.map((area, i) => {
          const on = locked || selected.includes(ids[i]);
          return (
            <Tick
              key={area.key}
              id={ids[i]}
              on={on}
              locked={locked}
              onToggle={onToggle}
              className={cn("flex w-full items-start gap-3 rounded-xl border bg-background p-3 text-left", on ? "border-primary" : "border-border")}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium">{area.name}</p>
                <p className="shrink-0 font-semibold text-primary">+{dollars(area.priceCents)}</p>
              </div>
            </Tick>
          );
        })}
      </div>
      {lines.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {lines.map((line) => (
            <li key={line} className="text-sm text-muted-foreground">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A pick-one question inside a work area, such as how to fix the driveway:
 * "nothing", or one of the add-ons asked there. Each answer shows what it
 * adds, and the total underneath follows the one tapped, so the client sees
 * the difference before they accept. Once answered, only their answer shows.
 */
export function ZoneChoice({
  choices,
  selected,
  onPick,
  locked,
  baseCents,
}: {
  choices: ProposalAddon[];
  selected: string[];
  /** The add-on picked, or null for "none". */
  onPick: (key: string | null) => void;
  locked: boolean;
  /** The total without this question's answer, or null when it is not known yet. */
  baseCents: number | null;
}) {
  if (choices.length === 0) return null;
  const { title, none } = choices[0].choice!;
  const pickedKey = (locked ? choices.find((c) => c.chosen)?.key : choices.find((c) => selected.includes(c.key))?.key) ?? null;
  const picked = choices.find((c) => c.key === pickedKey) ?? null;
  const answers: { key: string | null; name: string; cents: number; lines: string[] }[] = [
    { key: null, name: none, cents: 0, lines: [] },
    ...choices.map((c) => ({ key: c.key as string | null, name: c.name, cents: c.priceCents, lines: addonLines(c) })),
  ];
  const shown = locked ? answers.filter((a) => a.key === pickedKey) : answers;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-primary/40 bg-primary/5 p-3">
      <p className="font-semibold">{locked ? "Your choice" : title}</p>
      {shown.map((a) => {
        const on = a.key === pickedKey;
        const Box = on ? CheckCircle2 : Circle;
        const body = (
          <>
            <Box className={cn("mt-0.5 h-6 w-6 shrink-0", on ? "text-primary" : "text-muted-foreground")} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-medium">{a.name}</p>
                <p className="shrink-0 font-semibold text-primary">{a.cents ? `+${dollars(a.cents)}` : "+$0"}</p>
              </div>
              {a.lines.map((line) => (
                <p key={line} className="mt-0.5 text-sm text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
          </>
        );
        const className = cn("flex w-full items-start gap-3 rounded-xl border bg-background p-3 text-left", on ? "border-primary" : "border-border");
        return locked ? (
          <div key={a.key ?? "none"} className={className}>
            {body}
          </div>
        ) : (
          <button key={a.key ?? "none"} type="button" role="radio" aria-checked={on} className={className} onClick={() => onPick(a.key)}>
            {body}
          </button>
        );
      })}
      {!locked && baseCents != null && (
        <p className="text-center text-sm font-semibold">
          Your total with this choice: <span className="text-primary">{dollars(baseCents + (picked?.priceCents ?? 0))}</span>
          {picked && <span className="font-normal text-muted-foreground"> ({dollars(baseCents)} + {dollars(picked.priceCents)})</span>}
        </p>
      )}
    </div>
  );
}
