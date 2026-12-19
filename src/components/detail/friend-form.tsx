"use client";

import { useState, useTransition } from "react";
import { submitFriendRequest } from "@/lib/actions/detail-after-actions";
import {
  shortMoney,
  VEHICLE_TYPES,
  type VehicleType,
} from "@/lib/detail-quotes";
import {
  ApexHeader,
  GOLD,
  GOLD_TEXT,
  GoldTab,
  Panel,
} from "@/components/detail/apex-ui";

const input =
  "w-full rounded-lg border bg-black px-3 py-2.5 text-[16px] text-white placeholder:text-white/40 focus:outline-none";
const inputStyle = { borderColor: "rgba(233,191,79,0.55)" };

/** The friend's side of refer-a-friend: who they are, their vehicles, send. */
export function FriendForm({
  refSlug,
  referrerFirst,
  friendOffCents,
}: {
  refSlug: string;
  referrerFirst: string;
  friendOffCents: number;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [request, setRequest] = useState("");
  const [website, setWebsite] = useState("");
  const [vehicles, setVehicles] = useState<
    { type: VehicleType; name: string }[]
  >([{ type: "SUV", name: "" }]);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const off = shortMoney(friendOffCents);

  function send() {
    setError(null);
    start(async () => {
      const res = await submitFriendRequest({
        ref: refSlug,
        name,
        phone,
        address,
        vehicles,
        request,
        website,
      });
      if (res.ok) {
        setSent(true);
        window.scrollTo(0, 0);
      } else setError(res.message);
    });
  }

  return (
    <div className="min-h-screen w-full" style={{ background: "#000" }}>
      <main
        className="mx-auto w-full max-w-xl px-3 pb-16 pt-4 text-white"
        style={{ fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif" }}
      >
        <ApexHeader right="FRIENDS" />
        <Panel className="mt-4 text-center">
          <div className="text-2xl font-black" style={{ color: GOLD_TEXT }}>
            {referrerFirst} sent you {off} off
          </div>
          <p className="mt-1 text-sm text-white/85">
            Apex Shine comes to your home or work and details your vehicle
            inside and out. Tell us what you drive and we&apos;ll text you a
            quote with your {off} already taken off.
          </p>
        </Panel>

        {sent ? (
          <Panel className="mt-4 text-center">
            <div className="text-xl font-black">Got it, thank you!</div>
            <p className="mt-1 text-sm text-white/80">
              We&apos;ll text you your quote soon.
            </p>
          </Panel>
        ) : (
          <div className="mt-4">
            <GoldTab>Your quote</GoldTab>
            <Panel className="space-y-3 rounded-tl-none">
              <input
                className={input}
                style={inputStyle}
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
              <input
                className={input}
                style={inputStyle}
                placeholder="Mobile number (we text your quote)"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
              <input
                className={input}
                style={inputStyle}
                placeholder="Address where the vehicle will be"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                autoComplete="street-address"
              />
              {vehicles.map((v, i) => (
                <div key={i} className="grid grid-cols-[7rem_1fr] gap-2">
                  <select
                    className={input}
                    style={inputStyle}
                    value={v.type}
                    onChange={(e) =>
                      setVehicles(
                        vehicles.map((x, j) =>
                          j === i
                            ? { ...x, type: e.target.value as VehicleType }
                            : x,
                        ),
                      )
                    }
                  >
                    {VEHICLE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    className={input}
                    style={inputStyle}
                    placeholder="Make and model (e.g. Honda CR-V)"
                    value={v.name}
                    onChange={(e) =>
                      setVehicles(
                        vehicles.map((x, j) =>
                          j === i ? { ...x, name: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </div>
              ))}
              {vehicles.length < 6 && (
                <button
                  type="button"
                  onClick={() =>
                    setVehicles([...vehicles, { type: "Sedan", name: "" }])
                  }
                  className="w-full rounded-lg border border-dashed py-2 text-sm font-bold uppercase"
                  style={{ borderColor: GOLD_TEXT, color: GOLD_TEXT }}
                >
                  + Another vehicle
                </button>
              )}
              <textarea
                className={input}
                style={inputStyle}
                rows={2}
                placeholder="Anything we should know? (pet hair, stains, odors…)"
                value={request}
                onChange={(e) => setRequest(e.target.value)}
              />
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
              <button
                type="button"
                onClick={send}
                disabled={pending}
                className="w-full rounded-xl py-4 text-lg font-black uppercase text-black disabled:opacity-60"
                style={{ background: GOLD }}
              >
                {pending ? "Sending…" : `Get my quote with ${off} off`}
              </button>
              {error && (
                <p className="text-center text-sm text-red-400">{error}</p>
              )}
            </Panel>
          </div>
        )}
      </main>
    </div>
  );
}
