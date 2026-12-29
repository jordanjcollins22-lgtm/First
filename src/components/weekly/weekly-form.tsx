"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { cn } from "@/lib/utils";
import { searchAddress, type GeocodeSuggestion } from "@/lib/mapbox-geocoding";
import { checkWeeklyAddress, startWeeklyOrder, type WeeklyCheck } from "@/lib/actions/public-weekly-actions";
import { trackLandingStep } from "@/lib/landing-step-client";
import { locateAddress } from "@/lib/locate-address";
import {
  dollars,
  FREE_MONTHS_PAID_IN_FULL,
  MEMBER_DISCOUNT,
  neighbourSize,
  PLAN_CALENDAR,
  PLAN_NOT_INCLUDED,
  PLAN_SERVICES,
  PLAN_SIZES,
  planPrice,
  planSizeByKey,
  SALTINGS_INCLUDED,
  type PayWay,
} from "@/lib/weekly-plan";

/**
 * The Every Week Yard Plan funnel: address, price, what you get, book.
 *
 * Built like /salt for somebody on their phone from an ad: one thing per
 * screen, the price as soon as we know the yard, and the value stacked up
 * before the card sheet. Offer built on Hormozi's Grand Slam Offer (dream
 * outcome, proof, no waiting, no effort; guarantee, bonuses) and his
 * continuity offers (pay for the year = 2 months free; monthly with the
 * start-up fee waived for staying 12 months).
 */

const TEAL = "#0A4F5C";
const LIME = "#98D101";
const PHONE = "443-819-1521";

type Step = "address" | "price" | "value" | "details";
const STEPS: Step[] = ["address", "price", "value", "details"];

export function WeeklyForm({ canPay }: { canPay: boolean }) {
  const [step, setStep] = useState<Step>("address");
  const [address, setAddress] = useState("");
  const [picked, setPicked] = useState<GeocodeSuggestion | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [check, setCheck] = useState<WeeklyCheck | null>(null);
  const [sizeKey, setSizeKey] = useState("medium");
  const [payWay, setPayWay] = useState<PayWay>("year");
  const [requests, setRequests] = useState<string[]>([]);
  const [note, setNote] = useState("");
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
    trackLandingStep("weekly", step === "address" ? "opened" : step);
  }, [step]);

  const size = planSizeByKey(sizeKey) ?? PLAN_SIZES[1];
  const price = planPrice(size);
  const street = address.split(",")[0];
  const smaller = neighbourSize(size.key, -1);
  const bigger = neighbourSize(size.key, 1);
  const measured = check?.sizeKey ?? null;
  // The map is good to a size: one step down from it, any step up.
  const canGoSmaller = smaller && (!measured || PLAN_SIZES.findIndex((s) => s.key === smaller.key) >= PLAN_SIZES.findIndex((s) => s.key === measured) - 1);

  function onAddress(value: string) {
    setAddress(value);
    if (value.trim()) trackLandingStep("weekly", "typed");
    setPicked(null);
    setCheck(null);
    if (debounce.current) clearTimeout(debounce.current);
    if (!value.trim()) return setSuggestions([]);
    debounce.current = setTimeout(async () => {
      try {
        setSuggestions(await searchAddress(value));
      } catch (err) {
        setSuggestions([]);
        trackLandingStep("weekly", "error", `address search: ${err instanceof Error ? err.message : "failed"}`);
      }
    }, 300);
  }

  async function useMyLocation() {
    setError(null);
    setLocating(true);
    trackLandingStep("weekly", "typed", "location");
    const found = await locateAddress();
    setLocating(false);
    if (!found.ok) {
      setError(found.message);
      return;
    }
    setAddress(found.place.fullAddress);
    setPicked(null);
    setSuggestions([found.place]);
  }

  function seePrice(chosen?: GeocodeSuggestion) {
    const line = chosen?.fullAddress ?? address;
    if (line.trim().length < 6) return setError("Type your street address and pick it from the list.");
    setError(null);
    startCheck(async () => {
      const result = await checkWeeklyAddress({ address: line, lat: chosen?.lat ?? picked?.lat ?? null, lng: chosen?.lng ?? picked?.lng ?? null }).catch(
        () => null,
      );
      setCheck(result);
      if (result?.sizeKey) setSizeKey(result.sizeKey);
      else if (result?.tooBig) setSizeKey("acre");
      setStep("price");
    });
  }

  function pay() {
    setError(null);
    const params = new URLSearchParams(window.location.search);
    trackLandingStep("weekly", "checkout");
    start(async () => {
      const result = await startWeeklyOrder({
        name,
        email,
        phone,
        address,
        sizeKey: size.key,
        payWay,
        requests,
        note,
        lat: check?.lat ?? picked?.lat ?? null,
        lng: check?.lng ?? picked?.lng ?? null,
        fbclid: params.get("fbclid"),
        fbp: document.cookie.split("; ").find((c) => c.startsWith("_fbp="))?.slice(5) ?? null,
        source: [params.get("utm_source"), params.get("utm_campaign")].filter(Boolean).join(" / ") || (params.get("fbclid") ? "facebook" : null),
      });
      if (!result.ok) {
        setError(result.message);
        trackLandingStep("weekly", "error", result.message);
        return;
      }
      window.location.href = result.url;
    });
  }

  const index = STEPS.indexOf(step);
  const detailsReady = name.trim() !== "" && email.includes("@") && phone.replace(/\D/g, "").length >= 10;
  const pickedLine = payWay === "year" ? `${dollars(price.yearCents)} for the whole year` : `${dollars(price.monthlyCents)} a month`;

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f7f2]">
      {step === "address" ? (
        <Hero monthly={dollars(planPrice(PLAN_SIZES[0]).monthlyCents)} />
      ) : (
        <header style={{ background: TEAL }} className="px-4 pb-5 pt-6 text-white">
          <div className="mx-auto flex max-w-md flex-col gap-2">
            <span style={{ background: LIME, color: TEAL }} className="w-fit rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide">
              Every Week Yard Plan
            </span>
            <h1 className="text-2xl font-extrabold leading-tight">
              {step === "price" && "Your yard, your price"}
              {step === "value" && "Everything you get, every week"}
              {step === "details" && "Claim your spot on the route"}
            </h1>
            <Progress index={index} />
          </div>
        </header>
      )}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 py-5">
        {step === "address" && (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="weekly-address" className="text-sm font-semibold">
                Where’s the house?
              </label>
              <input
                id="weekly-address"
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
              {checking ? "Measuring your yard…" : "See my price"}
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
              <Check>We come every week, all 52 weeks. You never call to book.</Check>
              <Check>Mowing, bushes, mulch, leaves, storm cleanup and salting, all in.</Check>
              <Check>Miss a week and your next one is free.</Check>
            </ul>
            <p className="text-center text-xs text-muted-foreground">Serving Harford County. Local and family run.</p>
          </>
        )}

        {step === "price" && (
          <>
            <AreaNote check={check} street={street} />
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your yard</p>
              <p className="text-lg font-bold">{size.label}</p>
              <p className="text-xs text-muted-foreground">
                {check?.lawnSqft
                  ? `We measured about ${check.lawnSqft.toLocaleString("en-US")} sq ft of lawn from the county map.`
                  : check?.tooBig
                    ? "Your lawn is over an acre. We’ll confirm the price on a call; this is the closest size."
                    : "We couldn’t measure this yard from the map. Pick the size that fits; we check it on the first visit."}
              </p>
              <div className="mt-2 flex gap-2">
                {canGoSmaller && smaller && (
                  <button type="button" onClick={() => setSizeKey(smaller.key)} className="flex-1 rounded-xl border border-border py-2 text-xs font-semibold">
                    My yard is smaller
                  </button>
                )}
                {bigger && (
                  <button type="button" onClick={() => setSizeKey(bigger.key)} className="flex-1 rounded-xl border border-border py-2 text-xs font-semibold">
                    My yard is bigger
                  </button>
                )}
              </div>
            </div>

            <PriceBox monthly={dollars(price.monthlyCents)} year={dollars(price.yearCents)} saves={dollars(price.yearSavingsCents)} />

            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold">Your year, week by week</p>
              <ul className="mt-2 grid gap-2">
                {PLAN_CALENDAR.map((week) => (
                  <li key={week.key} className="flex gap-3 text-sm">
                    <span className="w-24 shrink-0 text-xs font-semibold" style={{ color: TEAL }}>
                      {week.when}
                    </span>
                    <span className="text-muted-foreground">{week.label}</span>
                  </li>
                ))}
                <li className="flex gap-3 text-sm">
                  <span className="w-24 shrink-0 text-xs font-semibold" style={{ color: TEAL }}>
                    Ice days
                  </span>
                  <span className="text-muted-foreground">Driveway and walks salted, up to {SALTINGS_INCLUDED} times a winter</span>
                </li>
              </ul>
            </div>
            <PrimaryButton onClick={() => setStep("value")}>See everything I get</PrimaryButton>
            <BackLink onClick={() => setStep("address")}>Change address</BackLink>
          </>
        )}

        {step === "value" && (
          <>
            <ul className="grid gap-2.5">
              <Value title="Every week, all 52 weeks" worth="Always done">
                Your yard never gets away from you. Summer, fall, winter and spring, we’re there every week doing what it needs.
              </Value>
              <Value title="We decide, or you ask" worth="Zero effort">
                We look at the yard each week and do what’s needed. Want something done? Text us and we fit it into your next visit.
              </Value>
              <Value title="Rain or storm? We come back" worth="Never skipped">
                If weather stops a visit, we come the next day we can. After a storm, cleanup of sticks and branches is part of your plan.
              </Value>
              <Value title={`Mulch, cleanups and salting included`} worth="No surprise bills">
                {price.mulchYards} yards of fresh mulch every spring, spring and fall cleanups, leaves every week of leaf season, and salting on ice days.
              </Value>
              <Value title="Photos after every visit" worth="Bonus">
                A text with photos of what we did, so you know it’s done even when you’re away.
              </Value>
              <Value title={`Member price: ${Math.round(MEMBER_DISCOUNT * 100)}% off everything else`} worth="Bonus">
                Plowing, new plants, patios, Christmas lights. Members get {Math.round(MEMBER_DISCOUNT * 100)}% off and are first in line.
              </Value>
              <Value title="Free design picture of your yard" worth="Bonus">
                We send you a picture of what your yard could look like, so you can plan what’s next.
              </Value>
            </ul>

            <div className="rounded-2xl border-2 p-4" style={{ borderColor: LIME, background: "#f3fae4" }}>
              <p className="text-sm font-bold" style={{ color: TEAL }}>
                Our promise
              </p>
              <p className="mt-1 text-sm">
                Miss a week and your next one is free. Not happy with a visit? Text us within 48 hours and we come back and make it right, free.
              </p>
            </div>

            <details className="rounded-2xl bg-white p-4 text-sm shadow-sm">
              <summary className="cursor-pointer font-semibold">What isn’t included</summary>
              <ul className="mt-2 list-disc pl-5 text-muted-foreground">
                {PLAN_NOT_INCLUDED.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">These are always priced and agreed with you first, at the member price.</p>
            </details>

            <PriceBox monthly={dollars(price.monthlyCents)} year={dollars(price.yearCents)} saves={dollars(price.yearSavingsCents)} compact />
            <p className="text-center text-xs font-semibold" style={{ color: TEAL }}>
              We only take so many homes on each route, so we can be there every week.
            </p>
            <PrimaryButton onClick={() => setStep("details")}>Claim my spot</PrimaryButton>
            <BackLink onClick={() => setStep("price")}>Back</BackLink>
          </>
        )}

        {step === "details" && (
          <>
            <div className="grid gap-2.5">
              <PayCard
                active={payWay === "year"}
                onClick={() => setPayWay("year")}
                title={`Pay for the year: ${FREE_MONTHS_PAID_IN_FULL} months free`}
                price={`${dollars(price.yearCents)} once`}
                note={`You save ${dollars(price.yearSavingsCents)}. Best value.`}
              />
              <PayCard
                active={payWay === "monthly"}
                onClick={() => setPayWay("monthly")}
                title="Pay monthly"
                price={`${dollars(price.monthlyCents)} a month`}
                note={`12-month plan. Your ${dollars(price.startupFeeCents)} start-up fee is waived when you stay the 12 months.`}
              />
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="text-sm font-semibold">Anything you want us to focus on? (optional)</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {PLAN_SERVICES.map((service) => {
                  const on = requests.includes(service);
                  return (
                    <button
                      key={service}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setRequests((now) => (on ? now.filter((r) => r !== service) : [...now, service]))}
                      style={{ borderColor: on ? TEAL : "#e5e7eb", background: on ? "#f3fae4" : "white" }}
                      className="rounded-full border-2 px-3 py-1.5 text-xs font-semibold"
                    >
                      {on ? "✓ " : ""}
                      {service}
                    </button>
                  );
                })}
              </div>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder="Anything else? Gate code, dog, a spot that needs love…"
                className="mt-3 w-full rounded-xl border border-border px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <Field id="weekly-name" label="Your name" value={name} onChange={setName} autoComplete="name" />
              <Field id="weekly-phone" label="Mobile number (to set your weekly day)" type="tel" value={phone} onChange={setPhone} autoComplete="tel" />
              <Field id="weekly-email" label="Email (for your receipt)" type="email" value={email} onChange={setEmail} autoComplete="email" />
              <p className="text-xs text-muted-foreground">Plan for: {address}</p>
            </div>

            {!canPay ? (
              <p className="rounded-xl border border-border bg-white p-3 text-sm text-muted-foreground">
                Card payments aren’t switched on yet. Call or text {PHONE} and we’ll sign you up.
              </p>
            ) : (
              <PrimaryButton onClick={pay} disabled={!detailsReady || pending}>
                {pending ? "Opening secure checkout…" : `Start my plan: ${pickedLine}`}
              </PrimaryButton>
            )}
            <p className="text-center text-xs text-muted-foreground">
              Secure checkout by Stripe.{" "}
              {payWay === "monthly" ? "Billed monthly for 12 months; leaving before 12 months adds the start-up fee." : "One payment covers all 52 weeks."}
            </p>
            <p className="text-center text-sm">
              Questions first? Call or text{" "}
              <a href="tel:+14438191521" className="font-semibold underline">
                {PHONE}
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

function Hero({ monthly }: { monthly: string }) {
  return (
    <header
      className="relative overflow-hidden px-4 pb-5 pt-5 text-white"
      style={{ backgroundImage: "url(/weekly/hero.jpg)", backgroundSize: "cover", backgroundPosition: "50% 60%" }}
    >
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(6,22,14,.88) 0%, rgba(6,22,14,.5) 45%, rgba(6,22,14,.9) 100%)" }} />
      <div className="relative mx-auto flex max-w-md flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <span style={{ background: LIME, color: "#0b2a17" }} className="w-fit rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.15em]">
            Every Week Yard Plan
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/junk/mark-white.png" alt="JS Landscaping" className="h-12 w-12 drop-shadow" />
        </div>
        <h1 className="text-[1.75rem] font-black leading-[1.05] tracking-tight">
          Never think about your yard <span style={{ color: LIME }}>again.</span>
        </h1>
        <div className="mt-2">
          <p className="text-xl font-black tracking-tight">
            We come every week. <span style={{ color: LIME }}>All 52.</span>
          </p>
          <p className="mt-1 text-sm text-white/85">Type your address to see your price. Plans from {monthly} a month.</p>
        </div>
        <Progress index={0} />
      </div>
    </header>
  );
}

function Progress({ index }: { index: number }) {
  return (
    <div className="mt-2 flex gap-1.5" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
      {STEPS.map((s, i) => (
        <span key={s} className="h-1.5 flex-1 rounded-full" style={{ background: i <= index ? LIME : "rgba(255,255,255,0.25)" }} />
      ))}
    </div>
  );
}

function AreaNote({ check, street }: { check: WeeklyCheck | null; street: string }) {
  if (check?.zone === "harford" || check?.zone === "nearby") {
    return (
      <p className="rounded-xl p-3 text-sm font-medium" style={{ background: "#eaf6d1", color: TEAL }}>
        Good news: {street} is in our service area.
      </p>
    );
  }
  if (check?.zone === "far") {
    return (
      <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {street} is a little outside our usual routes. You can still sign up: we’ll confirm we can get to you, and refund in full if we can’t.
      </p>
    );
  }
  return null;
}

function PriceBox({ monthly, year, saves, compact }: { monthly: string; year: string; saves: string; compact?: boolean }) {
  return (
    <div className="rounded-2xl p-4 text-center text-white shadow-sm" style={{ background: TEAL }}>
      <p className="text-xs text-white/80">52 visits a year</p>
      <p className={cn("font-extrabold tabular-nums", compact ? "text-3xl" : "text-4xl")} style={{ color: LIME }}>
        {monthly}
        <span className="text-base font-bold text-white/80"> /month</span>
      </p>
      <p className="mt-1 text-sm text-white/90">
        or {year} for the year: <span className="font-bold" style={{ color: LIME }}>save {saves}</span>
      </p>
    </div>
  );
}

function PayCard({ active, onClick, title, price, note }: { active: boolean; onClick: () => void; title: string; price: string; note: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{ borderColor: active ? TEAL : "transparent", background: active ? "#f3fae4" : "white" }}
      className="flex items-start gap-3 rounded-2xl border-[3px] p-4 text-left shadow-sm"
    >
      <span
        style={{ background: active ? TEAL : "white", borderColor: TEAL }}
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold text-white"
      >
        {active ? "✓" : ""}
      </span>
      <span className="flex flex-1 flex-col">
        <span className="text-base font-bold">{title}</span>
        <span className="text-lg font-extrabold" style={{ color: TEAL }}>
          {price}
        </span>
        <span className="text-xs text-muted-foreground">{note}</span>
      </span>
    </button>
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
