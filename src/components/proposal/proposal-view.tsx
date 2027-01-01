"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { THUMBNAIL } from "@/lib/storage-image-url";
import { ScopeText } from "@/components/proposal/scope-text";
import { shareScope } from "@/lib/scope-format";
import { ResizedImage } from "./resized-image";
import { groupByService, groupHeading } from "@/lib/service-grouping";
import { respondToProposal } from "@/lib/actions/public-proposal-actions";
import { declinedWording } from "@/lib/proposal-close";
import { clientValidityLine, expiredWording, isExpired } from "@/lib/proposal-validity";
import {
  PROPOSAL_ACCEPT_NOTE,
  termsForProposal,
  PROPOSAL_TERMS_TITLE,
  PROPOSAL_TERMS_TITLE_AGREED,
} from "@/lib/proposal-terms";
import {
  AttentionProvider,
  Watched,
  useAttention,
} from "@/components/proposal/attention-tracker";
import type { PublicProposal } from "@/lib/data/public-proposal";
import { displayLabel } from "@/lib/zone-scope";
import { payNowPath, payPath, PREVIEW_BLOCKED } from "@/lib/proposal-flow";
import { readOptions } from "@/lib/proposal-options";
import { OptionCards } from "@/components/proposal/option-cards";
import { AddonPicker, ZoneChoice } from "@/components/proposal/addon-picker";
import { addonLayers, addonsCents, choicesFor, pickAddons, readAddons } from "@/lib/proposal-addons";
import { StickyAcceptBar } from "@/components/proposal/sticky-accept-bar";
import { ProposalHero } from "@/components/proposal/proposal-hero";
import { sameDayDiscountCents } from "@/lib/same-day-offer";
import { MhicContractBlock } from "@/components/proposal/mhic-contract-block";
import type { MhicBlock } from "@/lib/data/mhic-contract";
import type { LotData } from "@/lib/lot-map";
import type { JobMessage, ProposalStatus } from "@/types/domain";

function formatTotal(total: number | null): string {
  if (total == null) return "Contact us for pricing";
  return `$${Math.round(total).toLocaleString()}`;
}

/**
 * Whether an area is worth a block of its own.
 *
 * It has earned one by having something of its own to show: wording written
 * about that area, or photographs of it. An area that only repeats the
 * service's scope is named in the line under it instead.
 */
function hasOwnBlock(zone: { scopeText: string; photoPaths: string[] } | undefined, differs: boolean): boolean {
  if (!zone) return false;
  return (differs && Boolean(zone.scopeText?.trim())) || zone.photoPaths.length > 0;
}

/**
 * The client's proposal, with the reading of it measured.
 *
 * The provider wraps rather than sits inside, so every part of the page can
 * report what it was doing without each one being handed a token. Nothing
 * inside it blocks on the measuring: a quote that would not open because an
 * analytics write failed is a far worse outcome than not knowing what they
 * read.
 */
export function ProposalView(props: {
  data: PublicProposal;
  token: string;
  messages: JobMessage[];
  preview?: boolean;
  /** Their lot from the county, shown when nobody drew a site map. */
  lot?: LotData | null;
  /** The Maryland home-improvement contract wording, for work that needs it. */
  mhic?: MhicBlock | null;
  /** When the same-day bonus ends (midnight Eastern), or null when there is none to offer. */
  sameDayEndsAt?: string | null;
  /** The office's Send bar is pinned under the page, so the Accept bar sits above it. */
  hasSendBar?: boolean;
}) {
  return (
    <AttentionProvider token={props.token} preview={props.preview}>
      <ProposalBody {...props} />
    </AttentionProvider>
  );
}

function ProposalBody({
  data,
  token,
  preview = false,
  lot = null,
  mhic = null,
  sameDayEndsAt = null,
  hasSendBar = false,
}: {
  data: PublicProposal;
  token: string;
  messages: JobMessage[];
  preview?: boolean;
  lot?: LotData | null;
  mhic?: MhicBlock | null;
  sameDayEndsAt?: string | null;
  hasSendBar?: boolean;
}) {
  const { click } = useAttention();
  const { proposal, propertyAddress, customerName, organizationName, serviceNames } = data;

  /**
   * The service name, repaired if the snapshot holds a raw id.
   *
   * Proposals freeze their wording, so ones generated while custom services
   * failed to resolve still carry `custom-<uuid>`. Rebuilding fixes them; this
   * makes sure no client reads a database id in the meantime.
   */
  const scopeGroups = groupByService(
    proposal.scope_snapshot.map((zone) => ({ ...zone, serviceLabel: labelFor(zone.serviceLabel) }))
  );

  function labelFor(stored: string): string {
    return displayLabel(stored, serviceNames[stored] ? { name: serviceNames[stored] } : undefined);
  }


  // More than one way to do the job: the client picks one, and Accept accepts it.
  const offered = readOptions(proposal.options, proposal.scope_snapshot.length);
  const [optionKey, setOptionKey] = useState<string | null>(offered?.chosen ?? null);
  const picked = offered?.options.find((o) => o.key === optionKey) ?? null;
  // Extras they can tick on (Christmas lights, say), each with its own price.
  const addons = readAddons(proposal.options);
  const digitalEstimate =
    !!proposal.options && typeof proposal.options === "object" && (proposal.options as { digitalEstimate?: unknown }).digitalEstimate === true;
  const [addonKeys, setAddonKeys] = useState<string[]>([]);
  // The last ticked add-on that has only a whole picture of its own (no
  // see-through layer): the top picture shows it while it is ticked.
  const lastPictured = [...addonKeys].reverse().map((k) => addons.find((a) => a.key === k)).find((a) => a && !a.layerUrl && a.imageUrl);
  const addonPicture = lastPictured ? { url: lastPictured.imageUrl!, name: lastPictured.name } : null;
  const addedCents = addonsCents(pickAddons(addons, addonKeys));
  // The total a pick-one question's answer goes on top of: the price (or the
  // picked option's) plus every other add-on ticked. Null until it is known.
  const baseOfChoice = (zone: number): number | null => {
    const others = addonsCents(pickAddons(addons.filter((a) => a.choice?.zone !== zone), addonKeys));
    if (offered) return picked ? picked.totalCents + others : null;
    if (proposal.total_cost == null) return null;
    return Math.round(Math.max(0, proposal.total_cost - proposal.discount_amount) * 100) + others;
  };
  const pickChoice = (zone: number, key: string | null) => {
    click("choose-in-area", key ?? `none-${zone}`);
    const group = new Set(choicesFor(addons, zone).map((a) => a.key));
    setAddonKeys((keys) => [...keys.filter((k) => !group.has(k)), ...(key ? [key] : [])]);
  };
  // Each area on its own, in the order drawn, when grouping by service has
  // nothing to save: no wording shared by two areas of one service. Grouped,
  // areas that each say something different came out as one area's wording
  // under the service heading and the rest as exceptions, out of order.
  const flatScope =
    !offered &&
    scopeGroups.every((g) => new Set(g.zones.map((z) => (z.scopeText ?? "").trim())).size === g.zones.length);
  // What they would pay at the full price with what they have picked so far,
  // for the same-day banner's "today" figure. Null until an option is picked.
  const sameDayFullCents = offered
    ? picked
      ? picked.totalCents + addedCents
      : null
    : proposal.total_cost == null
      ? null
      : Math.round(Math.max(0, proposal.total_cost - proposal.discount_amount) * 100) + addedCents;
  const [status, setStatus] = useState<ProposalStatus>(proposal.status);
  const open = status === "sent" || status === "needs_approval";
  // The same-day offer: on the client's page while it is live, and on the
  // office's preview of one not sent yet, to see what the client will get.
  const showSameDay = Boolean(sameDayEndsAt) && (status === "sent" || (preview && status === "needs_approval"));
  const sameDayTodayCents = sameDayFullCents == null ? null : sameDayFullCents - sameDayDiscountCents(sameDayFullCents);
  const [respondedAt, setRespondedAt] = useState(proposal.responded_at);
  const [decliningNote, setDecliningNote] = useState("");
  const [showDeclineForm, setShowDeclineForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // The real Accept buttons, so the sticky bar can step aside once they show.
  const acceptRef = useRef<HTMLDivElement | null>(null);
  const router = useRouter();

  /**
   * payNow: straight into the card checkout (the default, "Accept and pay").
   * False lands on the pay page with every way to pay, for the client who
   * said up front they would rather use the bank, Klarna or a check.
   */
  function respond(response: "accepted" | "declined", note = "", payNow = true) {
    // Preview opens the client's real proposal on the client's real token,
    // because that is the only honest way to see what they will see. It used
    // to act on it too, so a staff member who tapped Accept to find out what
    // happened accepted on the client's behalf.
    if (preview) {
      setError(PREVIEW_BLOCKED);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await respondToProposal(token, response, note, optionKey, addonKeys);
        setStatus(response);
        setRespondedAt(new Date().toISOString());
        // Straight on to how they are paying, on its own page. Leaving them
        // on the proposal with a panel underneath let somebody who had
        // already decided scroll back up and talk themselves out of it.
        // Accept and pay is one tap: the pay page opens the checkout itself.
        if (response === "accepted") router.push(payNow ? payNowPath(token) : payPath(token));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong, please try again.");
      }
    });
  }

  if (status === "needs_approval" && !preview) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-16 text-center">
        <p className="text-lg font-semibold">Your proposal is being finalized.</p>
        <p className="text-sm text-muted-foreground">Check back soon, or reach out if you have questions.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-10">
      {preview && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-center text-xs font-semibold text-amber-700">
          Internal preview, the client doesn&apos;t see this banner
        </div>
      )}

      <div className="flex flex-col items-center gap-2 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-primary">{organizationName}</p>
        <h1 className="text-2xl font-bold">Your Property Proposal</h1>
        <p className="text-muted-foreground">
          {customerName ? `Prepared for ${customerName}` : "Prepared for you"} · {propertyAddress}
        </p>
      </div>

      {/* 1. The picture: their property with what they have picked on it,
          changing as they tap a package or tick an add-on. */}
      <Watched section="property-map">
        <ProposalHero
          siteImagePath={proposal.site_image_transform ? proposal.site_image_path : null}
          transform={proposal.site_image_transform ?? null}
          zones={proposal.scope_snapshot}
          lot={lot}
          renderings={offered?.renderings ?? []}
          options={offered?.options ?? []}
          selected={optionKey}
          layers={addonLayers(addons, addonKeys, !open)}
          addonPicture={addonPicture}
        />
      </Watched>

      {/* 2. The main scope. */}
      {(!offered || proposal.scope_snapshot.some((zone) => zone.photoPaths.length > 0)) && (
      <Watched section="scope" className="flex flex-col gap-6">
        {/* With packages, the package cards below are the scope: the same
            work written out here too asked the client the same question twice. */}
        {!offered && <h2 className="text-lg font-semibold">Scope of work</h2>}
        {proposal.scope_snapshot.length === 0 ? (
          <p className="text-sm text-muted-foreground">No work areas on this proposal.</p>
        ) : flatScope ? (
          proposal.scope_snapshot.map((zone, i) => {
            const text = (zone.scopeText ?? "").trim();
            const choices = choicesFor(addons, i + 1);
            if (!text && zone.photoPaths.length === 0 && choices.length === 0) return null;
            return (
              <div key={`zone-${i}`} className="flex flex-col gap-3 rounded-2xl border border-border p-4">
                <p className="font-semibold">{zone.zoneName}</p>
                {text && <ScopeText text={text} />}
                {zone.photoPaths.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {zone.photoPaths.map((path) => (
                      <ResizedImage key={path} path={path} transform={THUMBNAIL} alt={`${zone.zoneName} photo`} />
                    ))}
                  </div>
                )}
                <ZoneChoice choices={choices} selected={addonKeys} locked={!open} baseCents={baseOfChoice(i + 1)} onPick={(key) => pickChoice(i + 1, key)} />
              </div>
            );
          })
        ) : (
          /* Gathered by service. Six lawn areas listed separately reads as
             being charged six times for lawn care; under one heading it reads
             as what it is, which is one service in six places. */
          scopeGroups.map((group) => {
            // Said once for the service, not once for every area of it. The
            // same six hundred words twenty times reads as twenty charges for
            // one service, and it buries the one area that is different.
            const { shared, exceptions } = shareScope(group.zones.map((zone) => zone.scopeText ?? ""));
            const apart = new Set(exceptions);
            // One area: its name repeats the heading, so it is left off.
            const namesAreas = group.zones.length > 1;
            return (
            <div key={group.service} className="flex flex-col gap-3">
              {/* Always. The service used to be named inside each area's box,
                  and areas that say nothing of their own no longer have a box
                  to name it in. For a service with one area the heading is
                  just its name, which is what that box said anyway. */}
              {!offered && <h3 className="text-base font-semibold">{groupHeading(group)}</h3>}

              {/* Framed like everything else on the page. The scope moved out
                  of the per-area boxes and briefly lost the box with it, which
                  left the one thing a client is agreeing to as loose text
                  between two headings. */}
              {!offered && (shared || namesAreas) && (
                <div className="flex flex-col gap-3 rounded-2xl border border-border p-4">
                  {shared && <ScopeText text={shared} />}
                  {namesAreas && (
                    /* The areas it covers, named, each one a way to ask about
                       that area. Twenty boxes saying only a zone number was
                       twenty boxes of scrolling between the work and the
                       price. An area that already has a block of its own is
                       named in it, so it is not named twice. */
                    <p className="border-t border-border/60 pt-3 text-sm text-muted-foreground">
                      Covers{" "}
                      {group.zones.map((zone) => zone.zoneName).join(", ")}
                      .
                    </p>
                  )}
                </div>
              )}

              {group.zones.map((zone, i) => {
                // An area earns a block of its own by having something of its
                // own to show: wording written about it, or photographs of it.
                const ownScope = !offered && apart.has(i) ? (zone.scopeText ?? "").trim() : "";
                const choices = choicesFor(addons, group.positions[i]);
                if (choices.length === 0 && (offered ? zone.photoPaths.length === 0 : !hasOwnBlock(zone, apart.has(i)))) return null;
                return (
            <div key={`${group.service}-${i}`} className="flex flex-col gap-3 rounded-2xl border border-border p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{zone.zoneName}</p>
                </div>
              </div>
              {ownScope && <ScopeText text={ownScope} />}
              {zone.photoPaths.length > 0 && (
                /* Whole photos, not squares cut out of the middle of them.
                   A square crop of a wide garden shot is a close-up of the
                   lawn with the beds either side of it removed, which is the
                   part being quoted for. */
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {zone.photoPaths.map((path) => (
                    // A thumbnail, at the size it is displayed. These were the
                    // originals: full camera photos, several megabytes each,
                    // several per zone, downloaded whole to fill a tile a few
                    // hundred pixels across. On a phone on mobile data that is
                    // most of why a sent proposal took so long to appear.
                    <ResizedImage
                      key={path}
                      path={path}
                      transform={THUMBNAIL}
                      alt={`${zone.zoneName} photo`}
                    />
                  ))}
                </div>
              )}
              <ZoneChoice choices={choices} selected={addonKeys} locked={!open} baseCents={baseOfChoice(group.positions[i])} onPick={(key) => pickChoice(group.positions[i], key)} />
            </div>
                );
              })}

            </div>
            );
          })
        )}
      </Watched>
      )}

      {/* The packages, when there is more than one way to do it: part of the
          scope, since picking one is picking the work. */}
      {offered ? (
        <Watched section="price" id="proposal-price">
          <OptionCards
            options={offered.options}
            selected={optionKey}
            onSelect={(key) => {
              click("choose-option", key);
              setOptionKey(key);
            }}
            locked={!open}
          />
        </Watched>
      ) : (
        <Watched section="price" id="proposal-price" className="flex items-baseline justify-between rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3">
          <p className="text-sm font-medium text-muted-foreground">
            Total{proposal.discount_amount > 0 && proposal.discount_reason ? `, ${proposal.discount_reason}` : ""}
          </p>
          <p className="text-2xl font-bold text-primary">
            {proposal.discount_amount > 0 && proposal.total_cost != null && (
              <span className="mr-2 text-sm font-normal text-muted-foreground line-through">{formatTotal(proposal.total_cost)}</span>
            )}
            {formatTotal(proposal.total_cost == null ? null : Math.max(0, proposal.total_cost - proposal.discount_amount))}
          </p>
        </Watched>
      )}

      {/* 3. Add-ons. */}
      {addons.length > 0 && (
        <Watched section="addons">
          <AddonPicker
            addons={addons.filter((a) => !a.choice)}
            selected={addonKeys}
            locked={!open}
            onToggle={(key) => {
              click("toggle-addon", key);
              setAddonKeys((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
            }}
          />
          {addedCents > 0 && (status === "sent" || status === "needs_approval") && (
            <p className="mt-3 text-center text-sm font-semibold">
              New total with what you added:{" "}
              <span className="text-primary">
                {offered
                  ? picked
                    ? formatTotal((picked.totalCents + addedCents) / 100)
                    : `your option + ${formatTotal(addedCents / 100)}`
                  : formatTotal(Math.max(0, (proposal.total_cost ?? 0) - proposal.discount_amount) + addedCents / 100)}
              </span>
            </p>
          )}
        </Watched>
      )}

      {/* 4. The contract. */}
      {digitalEstimate && (
        <p className="rounded-2xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          This is a digital estimate, made from satellite imagery and county property records. If anything is different
          once we&apos;re on site, we may need to adjust the proposal, and we&apos;ll always let you know before we start.
        </p>
      )}
      {mhic && <MhicContractBlock block={mhic} />}

      {/* Between the price and the buttons deliberately. These terms exist
          because work gets added on the day, and a clause a client scrolls
          past after accepting protects nobody. */}
      <Watched
        section="terms"
        id="proposal-terms"
        className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-4"
      >
        <h2 className="text-lg font-semibold">
          {status === "sent" || status === "needs_approval"
            ? PROPOSAL_TERMS_TITLE
            : PROPOSAL_TERMS_TITLE_AGREED}
        </h2>
        <ul className="flex flex-col gap-3">
          {termsForProposal(proposal.options).map((term) => (
            <li key={term.heading}>
              <p className="text-sm font-semibold">{term.heading}</p>
              <p className="text-sm text-muted-foreground">{term.body}</p>
            </li>
          ))}
        </ul>
      </Watched>

      <div ref={acceptRef} className="flex flex-col items-center gap-3">
        {status === "needs_approval" ? (
          <p className="text-sm text-muted-foreground">
            Not approved yet, the client can&apos;t see or act on this until it&apos;s sent.
          </p>
        ) : status === "sent" && isExpired(proposal.expires_at, new Date()) ? (
          // Over, whether or not the morning run has closed it yet. The
          // buttons go, because a price that stopped standing is not for
          // accepting; the message box below stays, because that is how a
          // fresh one gets asked for.
          <div className="flex flex-col items-center gap-2 text-center">
            <XCircle className="h-8 w-8 text-muted-foreground" />
            <p className="font-semibold">{expiredWording(proposal.expires_at!).headline}</p>
            <p className="text-sm text-muted-foreground">{expiredWording(proposal.expires_at!).detail}</p>
          </div>
        ) : status === "sent" ? (
          <>
            {!showDeclineForm ? (
              // Stacked on a phone: two xl buttons side by side pushed Decline
              // off the right edge of a 390px screen, which is most of the
              // screens this page is ever opened on.
              <div className="flex w-full flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  size="xl"
                  className="w-full sm:flex-1"
                  disabled={isPending || (offered != null && !picked)}
                  onClick={() => {
                    click("accept");
                    respond("accepted");
                  }}
                >
                  {offered
                    ? picked
                      ? `Accept ${picked.name} and pay, ${formatTotal((picked.totalCents + addedCents) / 100)}`
                      : "Choose an option above"
                    : proposal.total_cost != null
                      ? `Accept and pay, ${formatTotal(Math.max(0, proposal.total_cost - proposal.discount_amount) + addedCents / 100)}`
                      : "Accept and pay"}
                </Button>
                <Button
                  type="button"
                  size="xl"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={isPending}
                  onClick={() => {
                    // Recorded on the press rather than on the submit: a
                    // client who opens the decline box and closes it again
                    // has told us something, and it is not nothing.
                    click("decline-opened");
                    setShowDeclineForm(true);
                  }}
                >
                  Decline
                </Button>
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2">
                <Textarea
                  placeholder="Anything we should know? (optional)"
                  value={decliningNote}
                  onChange={(e) => setDecliningNote(e.target.value)}
                  rows={3}
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    className="flex-1"
                    onClick={() => setShowDeclineForm(false)}
                    disabled={isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="flex-1"
                    disabled={isPending}
                    onClick={() => {
                      click("decline");
                      respond("declined", decliningNote);
                    }}
                  >
                    Confirm decline
                  </Button>
                </div>
              </div>
            )}
            {!showDeclineForm && (offered == null || picked) && (
              // Accept and pay opens the card sheet straight away, so the
              // other ways to pay need a way in before the tap, not after.
              <button
                type="button"
                className="text-center text-sm text-primary underline disabled:opacity-50"
                disabled={isPending}
                onClick={() => {
                  click("accept-other-ways");
                  respond("accepted", "", false);
                }}
              >
                Accept and pay by bank, over time, or check
              </button>
            )}
            {!showDeclineForm && (
              <p className="text-center text-xs text-muted-foreground">{PROPOSAL_ACCEPT_NOTE}</p>
            )}
            {!showDeclineForm && clientValidityLine(proposal.expires_at, new Date()) && (
              <p className="text-center text-xs font-medium text-muted-foreground">
                {clientValidityLine(proposal.expires_at, new Date())}
              </p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </>
        ) : status === "accepted" ? (
          // Already accepted, so the only thing left is the next step. Kept
          // as one button rather than a panel of choices, because the choices
          // live on their own page where nothing else competes with them.
          <div className="flex w-full flex-col items-center gap-2 text-center">
            <CheckCircle2 className="h-8 w-8 text-primary" />
            <p className="font-semibold">You accepted this proposal. Thank you.</p>
            {proposal.payment_path ? (
              <p className="text-sm text-muted-foreground">
                We have your payment choice and we will be in touch to book you in.
              </p>
            ) : (
              <Button
                type="button"
                size="xl"
                className="w-full"
                onClick={() => {
                  if (preview) setError(PREVIEW_BLOCKED);
                  else router.push(payNowPath(token));
                }}
              >
                Pay now
              </Button>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <XCircle className="h-8 w-8 text-muted-foreground" />
            <p className="font-semibold">
              {declinedWording({ closedByOffice: Boolean(proposal.office_declined_from), respondedAt, expiresAt: proposal.expires_at }).headline}
            </p>
            <p className="text-sm text-muted-foreground">
              {declinedWording({ closedByOffice: Boolean(proposal.office_declined_from), respondedAt, expiresAt: proposal.expires_at }).detail}
            </p>
          </div>
        )}
      </div>


      {/* Accept and pay without scrolling to the end. Last in the column so
          it sticks to the bottom of the screen the whole way down. */}
      {(status === "sent" || (preview && status === "needs_approval")) &&
        !isExpired(proposal.expires_at, new Date()) &&
        !showDeclineForm && (
          <StickyAcceptBar
            watchRef={acceptRef}
            fullCents={sameDayFullCents}
            todayCents={showSameDay ? sameDayTodayCents : null}
            sameDayEndsAt={showSameDay ? sameDayEndsAt : null}
            needsOption={offered != null && !picked}
            fromCents={offered ? Math.min(...offered.options.map((o) => o.totalCents)) : null}
            pending={isPending}
            error={error}
            liftForPreview={hasSendBar}
            // A discount already on the proposal (agreed or same-day by hand):
            // the bar shows it the way the total box does, not just the net.
            wasCents={!offered && sameDayFullCents != null && proposal.discount_amount > 0 ? sameDayFullCents + Math.round(proposal.discount_amount * 100) : null}
            discountNote={proposal.discount_reason ? proposal.discount_reason.charAt(0).toUpperCase() + proposal.discount_reason.slice(1) : null}
            onAccept={() => {
              click("accept-sticky");
              respond("accepted");
            }}
            onChooseOption={() => {
              click("sticky-choose-option");
              document.getElementById("proposal-price")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
        )}
    </div>
  );
}
