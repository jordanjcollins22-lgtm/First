"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { cn } from "@/lib/utils";
import { searchAddress, type GeocodeSuggestion } from "@/lib/mapbox-geocoding";
import { checkSaltAddress, startSaltOrder, type SaltAreaCheck, type SaltOffer } from "@/lib/actions/public-salt-actions";
import { MINIMUM_TREATMENTS } from "@/lib/salt";
import { trackLandingStep } from "@/lib/landing-step-client";
import { locateAddress } from "@/lib/locate-address";
import { CAR_CENTS, MAX_CARS, priceHouse, SALT_PART_LABEL, SALT_PARTS, sizeOf, typicalHouse, type SaltPart } from "@/lib/salt-house";

/**
 * The salting pre-book funnel: address, instant price, what you get, book.
 *
 * Built for somebody who tapped a Facebook ad on their phone. Each screen
 * asks one thing, and the price shows up as soon as we know the house, so
 * the question in their head ("how much?") is answered before we ask for
 * anything personal. The screen before the card sheet stacks up what the
 * money buys, because a prepaid winter is bought on peace of mind, not on
 * the per-visit price.
 *
 * Client copy says "snow melt", never "calcium chloride" (owner's rule), and
 * plowing is only ever offered to route clients, priced per storm.
 */

const TEAL = "#0A4F5C";
const LIME = "#98D101";

type Step = "address" | "pick" | "value" | "details";

/**
 * The first screen wears the ad's own picture, tag, headline and price line
 * (Jordan 2026-12-23: the page should look like the ad they tapped), so
 * nobody wonders if they landed in the right place. Copy here must match
 * the ad images in Ads Manager word for word.
 */
const AD_LOOKS = {
  a: {
    photo: "/salt/ad-a.jpg",
    position: "50% 40%",
    tag: "Before the next ice",
    head: "Done salting your own driveway",
    accent: "at 6 AM?",
    sub: "Type your address, see YOUR exact price in 2 minutes.",
  },
  b: {
    photo: "/salt/ad-b.jpg",
    position: "50% 70%",
    tag: "Pre-book your salting",
    head: "Ice tonight?",
    accent: "You’re already on our route.",
    sub: "Priced to your driveway. Unused ones carry to next winter.",
  },
} as const;
export type SaltAdLook = keyof typeof AD_LOOKS;
const STEPS: Step[] = ["address", "pick", "value", "details"];

export function SaltForm({ offer, adLook = "a" }: { offer: SaltOffer; adLook?: SaltAdLook }) {
  const [step, setStep] = useState<Step>("address");
  const [address, setAddress] = useState("");
  const [picked, setPicked] = useState<GeocodeSuggestion | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [area, setArea] = useState<SaltAreaCheck | null>(null);
  const [parts, setParts] = useState<SaltPart[]>(["driveway", "walkways"]);
  const [cars, setCars] = useState(0);
  const [petFriendly, setPetFriendly] = useState(false);
  const [treatments, setTreatments] = useState(MINIMUM_TREATMENTS);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [checking, startCheck] = useTransition();
  const [pending, start] = useTransition();
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Where people leave the page: each screen reached, once per visit.
    trackLandingStep("salt", step === "address" ? "opened" : step);
  }, [step]);

  const house = area?.house ?? typicalHouse();
  const price = priceHouse(house, { parts, cars });
  const pet = petFriendly ? offer.petSurchargeCents : 0;
  const each = price ? (price.perTreatmentCents + pet) / 100 : 0;
  const total = each * treatments;
  const whatLine = [
    ...SALT_PARTS.filter((p) => parts.includes(p)).map((p) => SALT_PART_LABEL[p].title.toLowerCase()),
    ...(cars > 0 ? [`${cars} car${cars === 1 ? "" : "s"} dug out`] : []),
  ].join(", ");
  const toggle = (part: SaltPart) =>
    setParts((now) => (now.includes(part) ? now.filter((p) => p !== part) : [...now, part]));
  const fmt = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  function onAddress(value: string) {
    setAddress(value);
    if (value.trim()) trackLandingStep("salt", "typed");
    setPicked(null);
    setArea(null);
    if (debounce.current) clearTimeout(debounce.current);
    if (!value.trim()) {
      setSuggestions([]);
      return;
    }
    debounce.current = setTimeout(async () => {
      try {
        setSuggestions(await searchAddress(value));
      } catch (err) {
        setSuggestions([]);
        trackLandingStep("salt", "error", `address search: ${err instanceof Error ? err.message : "failed"}`);
      }
    }, 300);
  }

  // The phone's location, offered as the one suggestion to tap.
  async function useMyLocation() {
    setError(null);
    setLocating(true);
    trackLandingStep("salt", "typed", "location");
    const found = await locateAddress();
    setLocating(false);
    if (!found.ok) {
      setError(found.message);
      trackLandingStep("salt", "error", `location: ${found.message}`);
      return;
    }
    setAddress(found.place.fullAddress);
    setPicked(null);
    setSuggestions([found.place]);
  }

  function seePrice(chosen?: GeocodeSuggestion) {
    const line = chosen?.fullAddress ?? address;
    if (line.trim().length < 6) {
      setError("Type your street address and pick it from the list.");
      return;
    }
    setError(null);
    startCheck(async () => {
      const result = await checkSaltAddress({ address: line, lat: chosen?.lat ?? picked?.lat ?? null, lng: chosen?.lng ?? picked?.lng ?? null }).catch(
        () => ({ zone: "unknown", lat: null, lng: null, house: typicalHouse() }) as SaltAreaCheck
      );
      setArea(result);
      trackLandingStep("salt", "pick", result.zone);
      // A townhouse's walk is a few feet of path; the sidewalk out front is what matters there.
      setParts(result.house.townhouse ? ["driveway", "sidewalk"] : ["driveway", "walkways"]);
      setStep("pick");
    });
  }

  function pay() {
    setError(null);
    // The ad click, read at the moment of paying: fbclid from the link, _fbp from the cookie.
    const params = new URLSearchParams(window.location.search);
    const ad = {
      fbclid: params.get("fbclid"),
      fbp: document.cookie.split("; ").find((c) => c.startsWith("_fbp="))?.slice(5) ?? null,
      source: [params.get("utm_source"), params.get("utm_campaign")].filter(Boolean).join(" / ") || (params.get("fbclid") ? "facebook" : null),
    };
    trackLandingStep("salt", "checkout");
    start(async () => {
      const result = await startSaltOrder({
        name,
        email,
        address,
        phone,
        parts,
        cars,
        shownSize: { drivewaySqft: house.drivewaySqft, walkwaysSqft: house.walkwaysSqft, sidewalkSqft: house.sidewalkSqft },
        petFriendly,
        treatments,
        lat: area?.lat ?? picked?.lat ?? null,
        lng: area?.lng ?? picked?.lng ?? null,
        fbclid: ad.fbclid,
        fbp: ad.fbp,
        source: ad.source,
      });
      if (!result.ok) {
        setError(result.message);
        trackLandingStep("salt", "error", result.message);
        return;
      }
      window.location.href = result.url;
    });
  }

  const index = STEPS.indexOf(step);
  const detailsReady = name.trim() !== "" && email.includes("@") && phone.replace(/\D/g, "").length >= 10;
  const street = address.split(",")[0];

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f7f2]">
      {step === "address" ? (
        <AdHero look={AD_LOOKS[adLook]} />
      ) : (
      <header style={{ background: TEAL }} className="px-4 pb-5 pt-6 text-white">
        <div className="mx-auto flex max-w-md flex-col gap-2">
          <span
            style={{ background: LIME, color: TEAL }}
            className="w-fit rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide"
          >
            Winter salting pre-book
          </span>
          <h1 className="text-2xl font-extrabold leading-tight">
            {step === "pick" && "Your house, measured"}
            {step === "value" && "Here’s everything you get"}
            {step === "details" && "Lock in your spot on the route"}
          </h1>
          <div className="mt-2 flex gap-1.5" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <span key={s} className="h-1.5 flex-1 rounded-full" style={{ background: i <= index ? LIME : "rgba(255,255,255,0.25)" }} />
            ))}
          </div>
        </div>
      </header>
      )}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-5">
        {step === "address" && (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="salt-address" className="text-sm font-semibold">
                Where’s the house?
              </label>
              <input
                id="salt-address"
                type="text"
                value={address}
                onChange={(event) => onAddress(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && seePrice()}
                name="address"
                autoComplete="street-address"
                enterKeyHint="go"
                placeholder="Start typing your address"
                className="h-12 rounded-xl border border-border bg-white px-3 text-base shadow-sm"
              />
              {suggestions.length > 0 && !picked && (
                <ul className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
                  {suggestions.length === 1 && address === suggestions[0].fullAddress && (
                    <li className="px-3 pt-2 text-xs font-semibold text-muted-foreground">Is this your house? Tap it to see your price.</li>
                  )}
                  {suggestions.slice(0, 4).map((suggestion) => (
                    <li key={suggestion.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setAddress(suggestion.fullAddress);
                          setPicked(suggestion);
                          setSuggestions([]);
                          seePrice(suggestion);
                        }}
                        className="w-full border-b border-border px-3 py-3 text-left text-sm last:border-0 hover:bg-accent"
                      >
                        {suggestion.fullAddress}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <PrimaryButton onClick={() => seePrice()} disabled={checking || address.trim().length < 6}>
              {checking ? "Finding your house…" : "See my price"}
            </PrimaryButton>
            <button
              type="button"
              onClick={useMyLocation}
              disabled={locating || checking}
              style={{ borderColor: TEAL, color: TEAL }}
              className="-mt-1 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 bg-white text-sm font-bold shadow-sm disabled:opacity-60"
            >
              <span aria-hidden>📍</span>
              {locating ? "Finding your address…" : "I’m at home: use my location"}
            </button>
            <ul className="mt-2 grid gap-2 text-sm">
              <Check>We come out every time ice is coming. You never have to call.</Check>
              <Check>Real snow melt, not rock salt that eats your concrete.</Check>
              <Check>Treatments you don’t use carry over to next winter.</Check>
            </ul>
            <p className="text-center text-xs text-muted-foreground">Serving Harford County and nearby. Local and family run.</p>
          </>
        )}

        {step === "pick" && (
          <>
            <AreaNote area={area} street={street} />
            <p className="text-sm text-muted-foreground">
              {area?.house.found
                ? "We measured your driveway and walks from the county’s aerial map. Tick what you want treated."
                : "We couldn’t measure this one from the map, so these are typical sizes. We check your house before the first visit."}
            </p>
            <div className="grid gap-2.5">
              {SALT_PARTS.map((part) => {
                const active = parts.includes(part);
                const sqft = sizeOf(house, part);
                const typical = !house.measured[part];
                const none = !typical && sqft === 0;
                return (
                  <button
                    key={part}
                    type="button"
                    onClick={() => toggle(part)}
                    disabled={none && !active}
                    aria-pressed={active}
                    style={{ borderColor: active ? TEAL : "transparent", background: active ? "#f3fae4" : "white" }}
                    className={cn("flex items-center gap-3 rounded-2xl border-[3px] p-4 text-left shadow-sm transition", none && !active && "opacity-50")}
                  >
                    <span
                      style={{ background: active ? TEAL : "white", borderColor: TEAL }}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-sm font-bold text-white"
                    >
                      {active ? "✓" : ""}
                    </span>
                    <span className="flex flex-1 flex-col">
                      <span className="text-base font-bold">
                        {part === "driveway" && house.townhouse ? "Parking pad" : SALT_PART_LABEL[part].title}
                      </span>
                      <span className="text-xs text-muted-foreground">{SALT_PART_LABEL[part].note}</span>
                    </span>
                    <span className="text-right text-sm font-semibold tabular-nums" style={{ color: TEAL }}>
                      {none ? "None on the map" : `${sqft.toLocaleString("en-US")} sq ft`}
                      {typical && <span className="block text-[10px] font-normal text-muted-foreground">typical size</span>}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold">Dig out your cars too?</p>
              <p className="text-xs text-muted-foreground">
                After a snow we brush off and dig out each car so you can just get in and go. {fmt(CAR_CENTS / 100)} a car, each visit.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <StepButton label="One fewer car" onClick={() => setCars((n) => Math.max(0, n - 1))}>−</StepButton>
                <span className="flex-1 text-center text-2xl font-extrabold tabular-nums">
                  {cars === 0 ? "No cars" : `${cars} car${cars === 1 ? "" : "s"}`}
                </span>
                <StepButton label="One more car" onClick={() => setCars((n) => Math.min(MAX_CARS, n + 1))}>+</StepButton>
              </div>
            </div>

            {price ? (
              <PriceBox what={whatLine} treatments={MINIMUM_TREATMENTS} each={fmt(each)} total={fmt(each * MINIMUM_TREATMENTS)} />
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Tick at least one thing to treat to see your price.</p>
            )}
            <PrimaryButton onClick={() => setStep("value")} disabled={!price}>Continue</PrimaryButton>
            <BackLink onClick={() => setStep("address")}>Change address</BackLink>
          </>
        )}

        {step === "value" && (
          <>
            <ul className="grid gap-2.5">
              <Value title="On the route all winter" worth="Peace of mind">
                We watch the forecast. When ice is coming, your house is already on the list. No calling around at 5 AM hoping someone picks up.
              </Value>
              <Value title="Done before you leave the house" worth="Your mornings back">
                We treat early so the driveway and walk are safe when you head out.
              </Value>
              <Value title="Snow melt, not rock salt" worth="Protects your concrete">
                Rock salt pits and flakes concrete after a couple of winters. Snow melt works colder and goes down thinner.
              </Value>
              <Value title="Pet safe blend, free" worth="Kind on paws">
                Have dogs? Ask for the pet safe blend at no extra charge.
              </Value>
              <Value title="Nothing wasted" worth="Your money is safe">
                Light winter? Treatments you don’t use carry over to next winter. Storage is included.
              </Value>
              <Value title="First in line for plowing" worth="Route clients only">
                Big snow? Route clients get plowing first, priced per storm. We only plow for people on the salting route.
              </Value>
            </ul>

            <label className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <input type="checkbox" checked={petFriendly} onChange={(event) => setPetFriendly(event.target.checked)} className="mt-1 h-5 w-5" />
              <span className="text-sm">
                <span className="font-semibold">Use the pet safe blend</span>
                <span className="block text-xs text-muted-foreground">{offer.petSurcharge ? `${offer.petSurcharge} a visit` : "No extra charge"}</span>
              </span>
            </label>

            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold">How many treatments?</p>
              <div className="mt-2 flex items-center gap-2">
                <StepButton label="One fewer treatment" onClick={() => setTreatments((n) => Math.max(MINIMUM_TREATMENTS, n - 1))}>−</StepButton>
                <span className="flex-1 text-center text-2xl font-extrabold tabular-nums">{treatments}</span>
                <StepButton label="One more treatment" onClick={() => setTreatments((n) => Math.min(20, n + 1))}>+</StepButton>
              </div>
              <p className="mt-1 text-center text-xs text-muted-foreground">
                {MINIMUM_TREATMENTS} is the minimum. Most winters here need 5 or 6.
              </p>
            </div>

            <PriceBox what={whatLine} treatments={treatments} each={fmt(each)} total={fmt(total)} />
            <PrimaryButton onClick={() => setStep("details")}>Book my spot</PrimaryButton>
            <BackLink onClick={() => setStep("pick")}>Change what gets treated</BackLink>
          </>
        )}

        {step === "details" && (
          <>
            <PriceBox what={whatLine} treatments={treatments} each={fmt(each)} total={fmt(total)} compact />
            <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <Field id="salt-name" label="Your name" value={name} onChange={setName} autoComplete="name" />
              <Field id="salt-phone" label="Mobile number (so we can reach you about your route)" type="tel" value={phone} onChange={setPhone} autoComplete="tel" />
              <Field id="salt-email" label="Email (for your receipt)" type="email" value={email} onChange={setEmail} autoComplete="email" />
              <p className="text-xs text-muted-foreground">Salting at: {address}</p>
            </div>
            {!offer.canPay ? (
              <p className="rounded-xl border border-border bg-white p-3 text-sm text-muted-foreground">
                Card payments aren’t switched on yet. Call or text 443-819-1521 and we’ll book you in.
              </p>
            ) : (
              <PrimaryButton onClick={pay} disabled={!detailsReady || pending}>
                {pending ? "Opening secure checkout…" : `Pay ${fmt(total)} and get on the route`}
              </PrimaryButton>
            )}
            <p className="text-center text-xs text-muted-foreground">
              Secure checkout by Stripe. Paid once, up front. Unused treatments carry over to next winter.
            </p>
            <p className="text-center text-sm">
              Questions first? Call or text{" "}
              <a href="tel:+14438191521" className="font-semibold underline">
                443-819-1521
              </a>
            </p>
            <BackLink onClick={() => setStep("value")}>Back</BackLink>
          </>
        )}

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </main>
    </div>
  );
}

function AdHero({ look }: { look: (typeof AD_LOOKS)[SaltAdLook] }) {
  return (
    <header
      className="relative overflow-hidden px-4 pb-5 pt-5 text-white"
      style={{ backgroundImage: `url(${look.photo})`, backgroundSize: "cover", backgroundPosition: look.position }}
    >
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(6,22,14,.88) 0%, rgba(6,22,14,.55) 45%, rgba(6,22,14,.9) 100%)" }} />
      <div className="relative mx-auto flex max-w-md flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <span
            style={{ background: LIME, color: "#0b2a17" }}
            className="w-fit rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.15em]"
          >
            {look.tag}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/junk/mark-white.png" alt="JS Landscaping" className="h-12 w-12 drop-shadow" />
        </div>
        <h1 className="text-[1.75rem] font-black leading-[1.05] tracking-tight">
          {look.head} <span style={{ color: LIME }}>{look.accent}</span>
        </h1>
        <div className="mt-3">
          <p className="text-2xl font-black tracking-tight">
            From <span style={{ color: LIME }}>$55</span> a treatment
          </p>
          <p className="mt-1 text-sm text-white/85">{look.sub}</p>
        </div>
        <div className="mt-2 flex gap-1.5" aria-label="Step 1 of 4">
          {STEPS.map((s, i) => (
            <span key={s} className="h-1.5 flex-1 rounded-full" style={{ background: i === 0 ? LIME : "rgba(255,255,255,0.25)" }} />
          ))}
        </div>
      </div>
    </header>
  );
}

function AreaNote({ area, street }: { area: SaltAreaCheck | null; street: string }) {
  if (area?.zone === "harford" || area?.zone === "nearby") {
    return (
      <p className="rounded-xl p-3 text-sm font-medium" style={{ background: "#eaf6d1", color: TEAL }}>
        Good news: {street} is in our salting area.
      </p>
    );
  }
  if (area?.zone === "far") {
    return (
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {street} is a little outside our usual routes. You can still book: we’ll confirm we can get to you, and refund in full if we can’t.
      </p>
    );
  }
  return null;
}

function PriceBox({ what, treatments, each, total, compact }: { what: string; treatments: number; each: string; total: string; compact?: boolean }) {
  return (
    <div className="rounded-2xl p-4 text-center text-white shadow-sm" style={{ background: TEAL }}>
      <p className="text-xs text-white/80">
        {treatments} treatments · {what} · {each} each
      </p>
      <p className={cn("font-extrabold tabular-nums", compact ? "text-3xl" : "text-4xl")} style={{ color: LIME }}>
        {total}
      </p>
      {!compact && <p className="mt-0.5 text-xs text-white/80">One payment for the winter. No contract, no monthly bill.</p>}
    </div>
  );
}

function PrimaryButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{ background: LIME, color: TEAL }}
      className={cn("h-14 w-full rounded-2xl text-base font-extrabold shadow-md transition active:scale-[0.99]", disabled && "opacity-50")}
    >
      {children}
    </button>
  );
}

function BackLink({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mx-auto text-sm text-muted-foreground underline">
      {children}
    </button>
  );
}

function StepButton({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="h-12 w-12 rounded-xl border border-border text-xl font-bold">
      {children}
    </button>
  );
}

function Check({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span style={{ background: LIME, color: TEAL }} className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold">
        ✓
      </span>
      <span>{children}</span>
    </li>
  );
}

function Value({ title, worth, children }: { title: string; worth: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <span style={{ background: LIME, color: TEAL }} className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold">
        ✓
      </span>
      <span className="flex flex-col">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-bold">{title}</span>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "#5b8a00" }}>
            {worth}
          </span>
        </span>
        <span className="text-sm text-muted-foreground">{children}</span>
      </span>
    </li>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        className="h-12 rounded-xl border border-border bg-background px-3 text-base"
      />
    </div>
  );
}
