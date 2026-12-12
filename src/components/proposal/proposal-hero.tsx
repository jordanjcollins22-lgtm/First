"use client";

import { FocusableSiteMap } from "@/components/proposal/focusable-site-map";
import { ResizedImage } from "@/components/proposal/resized-image";
import { LotPicker } from "@/components/intake/lot-picker";
import { cn } from "@/lib/utils";
import { PREVIEW } from "@/lib/storage-image-url";
import type { LotData } from "@/lib/lot-map";
import type { ProposalOption, RenderingZone } from "@/lib/proposal-options";
import { renderingFor } from "@/lib/proposal-options";
import type { ProposalSiteImageTransform, ProposalZoneSnapshot } from "@/types/domain";

/**
 * The one picture at the top of the proposal: their property with what they
 * have picked on it.
 *
 * Jordan (Dec 12): the page had too much on it. The top is now one picture
 * that changes as the client picks. The package they tap swaps in that
 * package's drawing, and every add-on they tick is laid over it (add-ons with a
 * see-through layer). An add-on with only a whole picture of its own shows that
 * picture while it is the last one ticked, so the top still answers "what does
 * it look like with that".
 */
export function ProposalHero({
  siteImagePath,
  transform,
  zones,
  lot,
  renderings,
  options,
  selected,
  onSelect,
  locked,
  layers,
  addonPicture,
}: {
  siteImagePath: string | null;
  transform: ProposalSiteImageTransform | null;
  zones: ProposalZoneSnapshot[];
  lot: LotData | null;
  renderings: RenderingZone[];
  options: ProposalOption[];
  selected: string | null;
  onSelect: (key: string) => void;
  locked: boolean;
  /** See-through add-on pictures to lay over the main one. */
  layers: string[];
  /** A ticked add-on's own whole picture, shown in place of the main one. */
  addonPicture: { url: string; name: string } | null;
}) {
  const showing = selected ?? options.find((o) => o.recommended)?.key ?? options[0]?.key ?? null;
  const rendered = renderings[0] ? renderingFor(renderings[0], showing) : null;
  const base = rendered ?? siteImagePath;
  const showingName = options.find((o) => o.key === showing)?.name ?? null;

  let picture: React.ReactNode = null;
  if (addonPicture) {
    // eslint-disable-next-line @next/next/no-img-element
    picture = <img src={addonPicture.url} alt={`${addonPicture.name} on your property`} className="w-full rounded-2xl border border-border object-cover" />;
  } else if (base && transform) {
    // Same size as the site picture, so the add-on layers and the work areas line up.
    picture = <FocusableSiteMap imagePath={base} transform={transform} zones={rendered ? [] : zones} layers={layers} />;
  } else if (base) {
    picture = <ResizedImage key={base} path={base} transform={PREVIEW} alt={showingName ?? "Your property"} aspect="aspect-[4/3]" />;
  } else if (lot) {
    picture = <LotPicker lot={lot} picked={["whole"]} readOnly caption="Your property line and house from the county map." />;
  }
  if (!picture) return null;

  return (
    <div className="flex flex-col gap-3">
      {picture}
      {options.length > 1 && (
        <div className="flex flex-wrap justify-center gap-2">
          {options.map((o) => {
            const on = showing === o.key;
            return (
              <button
                key={o.key}
                type="button"
                disabled={locked && !on}
                onClick={() => onSelect(o.key)}
                aria-pressed={on}
                className={cn(
                  "rounded-full border-2 px-4 py-1.5 text-sm font-semibold transition-colors",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/50",
                  locked && !on && "opacity-50"
                )}
              >
                {o.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
