"use client";

/* eslint-disable @next/next/no-img-element -- item photos are public storage URLs of any size */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, Car, ChevronLeft, Handshake, Minus, Plus, Store, Tag, X } from "lucide-react";

import { addFlipItem, flipPhotoUpload, removeFlipItem, resetFlipState, saveFlipState } from "@/lib/actions/flip-actions";
import {
  FLIP_CATEGORIES,
  JOBS,
  PHRASE_CHIPS,
  VEHICLES,
  acceptAndDeliver,
  acceptCounter,
  buyVehicle,
  finishJob,
  garageCapacity,
  garageUsed,
  guideSteps,
  haulHome,
  levelOf,
  listingQuality,
  makeOffer,
  marginFor,
  meetAndPay,
  newState,
  offerFeedback,
  parseState,
  priceShortcuts,
  publish,
  qualityLabel,
  repair,
  sellStats,
  tick,
  unlist,
  vehicleOf,
  worthOf,
  type FlipItem,
  type FlipState,
  type Job,
  type Owned,
  type Result,
} from "@/lib/flip";
import { createClient } from "@/lib/supabase/client";

type Tab = "market" | "deals" | "sell" | "jobs" | "garage";
type Screen =
  | { kind: "item"; id: string }
  | { kind: "offer"; id: string }
  | { kind: "draft"; uid: string }
  | { kind: "listing"; uid: string }
  | { kind: "job"; id: string }
  | { kind: "guide" }
  | { kind: "add" }
  | null;

/** The clock, read only in handlers and timers. */
const now = () => Date.now();
const $ = (n: number) => `$${Math.round(n).toLocaleString()}`;
const ICON: Record<string, string> = { Tools: "🔧", Equipment: "🚜", Furniture: "🛋️", Outdoor: "🌳", Vehicles: "🚗", Electronics: "📺", Other: "📦" };

export function FlipGame(props: { profileId: string; name: string; isOwner: boolean; ready: boolean; items: FlipItem[]; state: FlipState }) {
  const storeKey = `jsflip:${props.profileId}`;
  const [items, setItems] = useState(props.items);
  const [state, setState] = useState<FlipState>(props.state);
  const [tab, setTab] = useState<Tab>("market");
  const [screen, setScreen] = useState<Screen>(null);
  const [toast, setToast] = useState<string | null>(null);
  const loaded = useRef(false);

  // Without the server tables, the browser keeps the save.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!props.ready) {
        try {
          const raw = localStorage.getItem(storeKey);
          if (raw) setState(parseState(JSON.parse(raw)));
        } catch {
          /* a broken save starts fresh */
        }
      }
      loaded.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, [props.ready, storeKey]);

  // Save: browser at once, server a moment later.
  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(storeKey, JSON.stringify(state));
    } catch {
      /* private mode */
    }
    if (!props.ready) return;
    const t = setTimeout(() => void saveFlipState(state), 1200);
    return () => clearTimeout(t);
  }, [state, props.ready, storeKey]);

  // Buyers keep sending offers while you play.
  useEffect(() => {
    const first = setTimeout(() => setState((s) => tick(s, now())), 0);
    const t = setInterval(() => setState((s) => tick(s, now())), 4000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const apply = useCallback((r: Result) => {
    if (r.ok) setState(r.state);
    setToast(r.message);
    return r.ok;
  }, []);

  const stats = sellStats(state);
  const level = levelOf(state.xp);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  return (
    <div className="flex min-h-[calc(100dvh-56px)] items-start justify-center bg-[#0b2a27] py-4 sm:py-8">
      <div className="relative flex h-[min(860px,calc(100dvh-88px))] w-full max-w-[420px] flex-col overflow-hidden rounded-none bg-[#f4f6f4] text-[#14201e] shadow-2xl sm:rounded-[36px] sm:border-[10px] sm:border-[#111]">
        {/* Status bar + header */}
        <div className="bg-[#0e3b37] px-5 pb-3 pt-2 text-white">
          <div className="flex justify-between text-[11px] opacity-70">
            <span>JS Flip</span>
            <span>Level {level} · {state.xp % 100}/100 XP</span>
          </div>
          <div className="mt-1 flex items-end justify-between">
            <div>
              <div className="text-xs opacity-70">Cash</div>
              <div className="text-2xl font-bold tracking-tight">{$(state.cash)}</div>
            </div>
            <div className="text-right text-xs leading-5 opacity-80">
              <div>{vehicleOf(state).name}</div>
              <div>
                Garage {garageUsed(state)}/{garageCapacity(state)}
              </div>
            </div>
          </div>
        </div>

        <div className="relative flex-1 overflow-y-auto">
          {tab === "market" && <Market items={items} state={state} isOwner={props.isOwner} ready={props.ready} open={(id) => setScreen({ kind: "item", id })} add={() => setScreen({ kind: "add" })} />}
          {tab === "deals" && <Deals state={state} itemById={itemById} apply={apply} goMarket={() => setTab("market")} open={(id) => setScreen({ kind: "item", id })} goGarage={() => setTab("garage")} />}
          {tab === "sell" && <Sell state={state} stats={stats} draft={(uid) => setScreen({ kind: "draft", uid })} listing={(uid) => setScreen({ kind: "listing", uid })} goGarage={() => setTab("garage")} />}
          {tab === "jobs" && <Jobs state={state} open={(id) => setScreen({ kind: "job", id })} guide={() => setScreen({ kind: "guide" })} />}
          {tab === "garage" && (
            <Garage
              state={state}
              apply={apply}
              draft={(uid) => setScreen({ kind: "draft", uid })}
              reset={async () => {
                if (!window.confirm("Start over with $250 and an empty garage?")) return;
                if (props.ready) await resetFlipState();
                setState(newState());
                setToast("Fresh start.");
              }}
            />
          )}

          {screen?.kind === "item" && (
            <ItemScreen
              item={itemById.get(screen.id)}
              state={state}
              isOwner={props.isOwner}
              back={() => setScreen(null)}
              apply={apply}
              offer={() => setScreen({ kind: "offer", id: screen.id })}
              toDeals={() => {
                setScreen(null);
                setTab("deals");
              }}
              remove={async (id) => {
                const r = await removeFlipItem(id);
                if (!r.ok) return setToast(r.message);
                setItems((xs) => xs.filter((x) => x.id !== id));
                setScreen(null);
                setToast("Taken off the Market.");
              }}
            />
          )}
          {screen?.kind === "draft" && <Draft owned={state.owned.find((o) => o.uid === screen.uid)} back={() => setScreen(null)} publish={(input) => apply(publish(state, screen.uid, input, now())) && (setScreen(null), setTab("sell"))} />}
          {screen?.kind === "listing" && <ListingScreen owned={state.owned.find((o) => o.uid === screen.uid)} back={() => setScreen(null)} apply={apply} state={state} />}
          {screen?.kind === "job" && <JobScreen job={JOBS.find((j) => j.id === screen.id)!} state={state} back={() => setScreen(null)} done={(id) => apply(finishJob(state, id)) && setScreen(null)} />}
          {screen?.kind === "guide" && <Guide state={state} back={() => setScreen(null)} />}
          {screen?.kind === "add" && (
            <AddItem
              back={() => setScreen(null)}
              added={(item) => {
                setItems((xs) => [item, ...xs]);
                setScreen(null);
                setToast("Added to the Market.");
              }}
            />
          )}
        </div>

        {screen?.kind === "offer" && itemById.get(screen.id) && (
          <OfferSheet
            item={itemById.get(screen.id)!}
            close={() => setScreen({ kind: "item", id: screen.id })}
            send={(amount) => {
              const item = itemById.get(screen.id)!;
              const ok = apply(makeOffer(state, item, amount, now()));
              if (ok) setScreen({ kind: "item", id: screen.id });
            }}
          />
        )}

        {toast && <div className="pointer-events-none absolute inset-x-4 bottom-20 z-50 rounded-xl bg-[#14201e] px-4 py-3 text-center text-sm text-white shadow-lg">{toast}</div>}

        {/* Bottom tabs */}
        <nav className="grid grid-cols-5 border-t border-black/10 bg-white pb-[env(safe-area-inset-bottom)]">
          {(
            [
              ["market", "Market", Store],
              ["deals", "Deals", Handshake],
              ["sell", "Sell", Tag],
              ["jobs", "Jobs", Briefcase],
              ["garage", "Garage", Car],
            ] as const
          ).map(([id, label, Icon]) => {
            const badge = id === "deals" ? state.deals.filter((d) => d.status === "accepted" || d.status === "countered").length + state.owned.filter((o) => o.where === "seller").length : id === "sell" ? state.owned.reduce((n, o) => n + (o.listing?.status === "live" ? o.listing.offers.length : 0), 0) : 0;
            const on = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setScreen(null);
                }}
                className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-[#0e7c74]" : "text-black/50"}`}
              >
                <Icon size={22} strokeWidth={on ? 2.4 : 1.8} />
                {label}
                {badge > 0 && <span className="absolute right-[22%] top-1 min-w-4 rounded-full bg-[#84cc16] px-1 text-[10px] font-bold text-[#14201e]">{badge}</span>}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

/* ---------- small parts ---------- */

function Photo({ item, className }: { item: { photos: string[]; category: string; title: string }; className?: string }) {
  if (item.photos[0]) return <img src={item.photos[0]} alt={item.title} className={`object-cover ${className ?? ""}`} />;
  return <div className={`flex items-center justify-center bg-[#dfe7e4] text-4xl ${className ?? ""}`}>{ICON[item.category] ?? "📦"}</div>;
}

function Head({ title, back, right }: { title: string; back?: () => void; right?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-black/5 bg-[#f4f6f4]/95 px-4 py-3 backdrop-blur">
      {back && (
        <button type="button" onClick={back} aria-label="Back" className="-ml-1 rounded-full p-1 hover:bg-black/5">
          <ChevronLeft size={22} />
        </button>
      )}
      <h2 className="flex-1 text-lg font-bold">{title}</h2>
      {right}
    </div>
  );
}

function Btn({ children, onClick, kind = "primary", disabled, className }: { children: React.ReactNode; onClick?: () => void; kind?: "primary" | "ghost" | "dark"; disabled?: boolean; className?: string }) {
  const look = kind === "primary" ? "bg-[#0e7c74] text-white" : kind === "dark" ? "bg-[#14201e] text-white" : "bg-white text-[#14201e] border border-black/10";
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-40 ${look} ${className ?? ""}`}>
      {children}
    </button>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      <div className="text-lg font-bold">{title}</div>
      <p className="mt-1 text-sm text-black/60">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-20 overflow-y-auto bg-[#f4f6f4]">{children}</div>;
}

/* ---------- Market ---------- */

function Market({ items, state, isOwner, ready, open, add }: { items: FlipItem[]; state: FlipState; isOwner: boolean; ready: boolean; open: (id: string) => void; add: () => void }) {
  const [cat, setCat] = useState<string>("All");
  const available = items.filter((i) => !state.bought.includes(i.id));
  const shown = cat === "All" ? available : available.filter((i) => i.category === cat);
  return (
    <div>
      <Head title="Local Market" right={isOwner && ready ? <Btn onClick={add} className="!px-3 !py-1.5">+ Add item</Btn> : undefined} />
      <div className="flex gap-2 overflow-x-auto px-4 pb-2 pt-3">
        {["All", ...FLIP_CATEGORIES].map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${cat === c ? "bg-[#0e7c74] text-white" : "bg-white text-black/70 border border-black/10"}`}>
            {c}
          </button>
        ))}
      </div>
      {!ready && isOwner && <div className="mx-4 mt-2 rounded-xl bg-amber-100 p-3 text-xs text-amber-900">The Market can&apos;t hold items until the 0411 SQL is run. Until then saves stay on this device.</div>}
      {shown.length === 0 ? (
        <Empty
          title="No listings yet"
          body={isOwner ? "The Market shows real items you add. Tap + Add item to put the first one up." : "Real items show up here as the company adds them. Do a job in the meantime to build up cash."}
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 p-4">
          {shown.map((i) => {
            const m = marginFor(i, i.askingPrice);
            return (
              <button key={i.id} type="button" onClick={() => open(i.id)} className="overflow-hidden rounded-2xl bg-white text-left shadow-sm">
                <Photo item={i} className="aspect-square w-full" />
                <div className="p-2.5">
                  <div className="text-base font-bold">{$(i.askingPrice)}</div>
                  <div className="truncate text-xs text-black/70">{i.title}</div>
                  <div className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${m.profit > 0 ? "bg-lime-100 text-lime-800" : "bg-red-100 text-red-700"}`}>
                    Est. {$(i.resaleValue)} · {m.profit >= 0 ? "+" : "−"}{$(Math.abs(m.profit))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ItemScreen({ item, state, isOwner, back, apply, offer, toDeals, remove }: { item?: FlipItem; state: FlipState; isOwner: boolean; back: () => void; apply: (r: Result) => boolean; offer: () => void; toDeals: () => void; remove: (id: string) => void }) {
  const [shot, setShot] = useState(0);
  const [checked, setChecked] = useState(false);
  const [chat, setChat] = useState<string | null>(null);
  if (!item) {
    return (
      <Overlay>
        <Head title="Listing" back={back} />
        <Empty title="Gone" body="This item was taken off the Market." />
      </Overlay>
    );
  }
  const deal = state.deals.find((d) => d.itemId === item.id);
  const m = marginFor(item, deal?.status === "accepted" || deal?.status === "countered" ? deal.price : item.askingPrice, vehicleOf(state).gasPerSize);
  return (
    <Overlay>
      <Head title={item.title} back={back} />
      <div className="relative">
        {item.photos.length > 0 ? <img src={item.photos[shot]} alt={item.title} className="aspect-[4/3] w-full object-cover" /> : <Photo item={item} className="aspect-[4/3] w-full" />}
        {item.photos.length > 1 && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
            {item.photos.map((p, i) => (
              <button key={p} type="button" aria-label={`Photo ${i + 1}`} onClick={() => setShot(i)} className={`h-2 w-2 rounded-full ${i === shot ? "bg-white" : "bg-white/50"}`} />
            ))}
          </div>
        )}
      </div>
      <div className="space-y-4 p-4">
        <div>
          <div className="text-2xl font-bold">{$(item.askingPrice)}</div>
          <div className="text-sm text-black/60">
            {item.condition} · {item.category}
            {item.location ? ` · ${item.location}` : ""} · takes {item.size} truck space{item.size > 1 ? "s" : ""}
          </div>
        </div>
        {item.description && <p className="whitespace-pre-line text-sm">{item.description}</p>}

        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="font-bold">Price check</div>
            {!checked && <Btn kind="ghost" className="!py-1.5" onClick={() => setChecked(true)}>Run it</Btn>}
          </div>
          {checked && (
            <div className="mt-2 space-y-1 text-sm">
              <Line a="Resells for" b={$(m.resale)} />
              <Line a={deal?.status === "accepted" ? "Your price" : "Buy at"} b={`− ${$(m.buy)}`} />
              <Line a="Repairs" b={`− ${$(m.repairs)}`} />
              <Line a="Gas there and back" b={`− ${$(m.gas)}`} />
              <div className="flex justify-between border-t border-black/10 pt-1 font-bold">
                <span>Profit</span>
                <span className={m.profit >= 0 ? "text-lime-700" : "text-red-600"}>
                  {m.profit >= 0 ? "" : "−"}{$(Math.abs(m.profit))} ({m.percent}%)
                </span>
              </div>
              <div className="text-xs text-black/60">{m.verdict === "great" ? "Great flip." : m.verdict === "ok" ? "Decent. Try for a lower price." : m.verdict === "thin" ? "Thin margin. Only worth it with a lower price." : "You'd lose money at this price."}</div>
            </div>
          )}
        </div>

        {deal && (
          <div className="rounded-2xl bg-[#e7f3f1] p-3 text-sm">
            <div className="text-xs font-semibold text-black/50">Seller</div>
            <div>“{deal.message}”</div>
          </div>
        )}
        {chat && (
          <div className="rounded-2xl bg-[#e7f3f1] p-3 text-sm">
            <div className="text-xs font-semibold text-black/50">Seller</div>
            <div>“{chat}”</div>
          </div>
        )}

        {deal?.status === "accepted" ? (
          <Btn className="w-full" onClick={toDeals}>Deal agreed at {$(deal.price)}. Go meet the seller</Btn>
        ) : deal?.status === "walked" ? (
          <div className="text-center text-sm text-black/60">This seller stopped answering you.</div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Btn kind="ghost" onClick={() => setChat(item.repairCost > 0 ? "Yes, still available. It needs a little work, priced to match." : "Yes, still available! Works like it should.")}>Message</Btn>
            <Btn kind="dark" onClick={() => apply(makeOffer(state, item, item.askingPrice, now()))}>Meet up</Btn>
            <Btn onClick={offer}>Make offer</Btn>
          </div>
        )}
        {deal?.status === "countered" && (
          <Btn kind="ghost" className="w-full" onClick={() => apply(acceptCounter(state, deal.id, now()))}>Take their {$(deal.price)} counter</Btn>
        )}
        {isOwner && (
          <button type="button" onClick={() => window.confirm("Take this item off the Market for everyone?") && remove(item.id)} className="w-full pt-2 text-center text-xs text-red-600 underline">
            Owner: take off the Market
          </button>
        )}
      </div>
    </Overlay>
  );
}

function Line({ a, b }: { a: string; b: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-black/70">{a}</span>
      <span>{b}</span>
    </div>
  );
}

function OfferSheet({ item, close, send }: { item: FlipItem; close: () => void; send: (n: number) => void }) {
  const [amount, setAmount] = useState(Math.round((item.askingPrice * 0.85) / 5) * 5);
  const step = item.askingPrice >= 500 ? 25 : 5;
  const fb = offerFeedback(item.askingPrice, amount);
  return (
    <div className="absolute inset-0 z-40 flex items-end bg-black/40" onClick={close}>
      <div className="w-full rounded-t-3xl bg-white p-5 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <Photo item={item} className="h-14 w-14 rounded-xl" />
          <div className="flex-1">
            <div className="font-semibold">{item.title}</div>
            <div className="text-sm text-black/60">Asking {$(item.askingPrice)}</div>
          </div>
          <button type="button" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="mt-5 flex items-center justify-center gap-4">
          <button type="button" aria-label="Lower" onClick={() => setAmount((a) => Math.max(step, a - step))} className="rounded-full border border-black/15 p-2">
            <Minus size={18} />
          </button>
          <div className="flex items-center text-3xl font-bold">
            $
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, "")) || 0)} className="w-28 bg-transparent text-center outline-none" />
          </div>
          <button type="button" aria-label="Raise" onClick={() => setAmount((a) => a + step)} className="rounded-full border border-black/15 p-2">
            <Plus size={18} />
          </button>
        </div>
        <div className="mt-2 text-center text-sm">
          <span className="font-semibold">{fb.discount > 0 ? `${fb.discount}% off` : "Full price"}</span> · <span className="text-black/60">{fb.label}</span>
        </div>
        <Btn className="mt-5 w-full" onClick={() => send(amount)}>Send offer</Btn>
      </div>
    </div>
  );
}

/* ---------- Deals ---------- */

function Deals({ state, itemById, apply, goMarket, open, goGarage }: { state: FlipState; itemById: Map<string, FlipItem>; apply: (r: Result) => boolean; goMarket: () => void; open: (id: string) => void; goGarage: () => void }) {
  const pickups = state.owned.filter((o) => o.where === "seller");
  if (state.deals.length === 0 && pickups.length === 0) {
    return (
      <div>
        <Head title="Deals" />
        <Empty title="No deals yet" body="Open a listing to make your first offer." action={<Btn onClick={goMarket}>Browse listings</Btn>} />
      </div>
    );
  }
  return (
    <div>
      <Head title="Deals" />
      <div className="space-y-3 p-4">
        {pickups.map((o) => (
          <div key={o.uid} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
            <Photo item={o} className="h-16 w-16 shrink-0 rounded-xl" />
            <div className="flex-1">
              <div className="font-semibold">{o.title}</div>
              <div className="text-xs text-black/60">Paid {$(o.paid)} · waiting at the seller&apos;s</div>
              <Btn className="mt-2 !py-1.5" onClick={() => apply(haulHome(state, o.uid)) && goGarage()}>Load up and drive home ({$(o.size * vehicleOf(state).gasPerSize)} gas)</Btn>
            </div>
          </div>
        ))}
        {state.deals.map((d) => (
          <div key={d.id} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
            <button type="button" onClick={() => open(d.itemId)}>
              <Photo item={{ photos: d.photo ? [d.photo] : [], category: itemById.get(d.itemId)?.category ?? "Other", title: d.title }} className="h-16 w-16 shrink-0 rounded-xl" />
            </button>
            <div className="flex-1">
              <div className="flex justify-between">
                <span className="font-semibold">{d.title}</span>
                <span className={`text-xs font-bold ${d.status === "accepted" ? "text-lime-700" : d.status === "walked" ? "text-red-600" : "text-amber-700"}`}>
                  {d.status === "accepted" ? "Agreed" : d.status === "countered" ? "Counter" : d.status === "walked" ? "Seller left" : "Declined"}
                </span>
              </div>
              <div className="text-xs text-black/60">
                Asking {$(d.asking)} · you offered {$(d.offer)}
                {d.status === "countered" ? ` · they want ${$(d.price)}` : ""}
              </div>
              <div className="mt-1 text-xs italic">“{d.message}”</div>
              {d.status === "accepted" && <Btn className="mt-2 !py-1.5" onClick={() => apply(meetAndPay(state, d.id, itemById.get(d.itemId)))}>Meet seller and pay {$(d.price)}</Btn>}
              {d.status === "countered" && (
                <div className="mt-2 flex gap-2">
                  <Btn className="!py-1.5" onClick={() => apply(acceptCounter(state, d.id, now()))}>Accept {$(d.price)}</Btn>
                  <Btn kind="ghost" className="!py-1.5" onClick={() => open(d.itemId)}>Counter</Btn>
                </div>
              )}
              {d.status === "declined" && <Btn kind="ghost" className="mt-2 !py-1.5" onClick={() => open(d.itemId)}>Try again</Btn>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Sell ---------- */

function Sell({ state, stats, draft, listing, goGarage }: { state: FlipState; stats: ReturnType<typeof sellStats>; draft: (uid: string) => void; listing: (uid: string) => void; goGarage: () => void }) {
  const inGarage = state.owned.filter((o) => o.where === "garage");
  return (
    <div>
      <Head title="Sell" />
      <div className="grid grid-cols-3 gap-2 px-4 pt-3">
        <Stat label="Active" value={String(stats.active)} />
        <Stat label="Sold" value={String(stats.sold)} />
        <Stat label="Profit" value={`${stats.profit < 0 ? "−" : ""}${$(Math.abs(stats.profit))}`} />
      </div>
      {inGarage.length === 0 ? (
        <Empty title="Nothing to sell" body="Buy something on the Market and bring it to your garage. It shows up here ready to list." action={<Btn kind="ghost" onClick={goGarage}>Open garage</Btn>} />
      ) : (
        <div className="space-y-3 p-4">
          {inGarage.map((o) => {
            const worth = worthOf(o);
            const cost = o.paid + o.spent;
            const live = o.listing?.status === "live";
            return (
              <div key={o.uid} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <Photo item={o} className="h-20 w-20 shrink-0 rounded-xl" />
                <div className="flex-1">
                  <div className="font-semibold">{o.title}</div>
                  <div className="text-xs text-black/60">
                    Worth {$(worth)} · cost {$(cost)} · margin <span className={worth - cost >= 0 ? "text-lime-700" : "text-red-600"}>{$(worth - cost)}</span>
                  </div>
                  {live ? (
                    <Btn className="mt-2 !py-1.5" onClick={() => listing(o.uid)}>
                      Listed at {$(o.listing!.price)} · {o.listing!.offers.length} offer{o.listing!.offers.length === 1 ? "" : "s"}
                    </Btn>
                  ) : (
                    <Btn className="mt-2 !py-1.5" onClick={() => draft(o.uid)}>New listing</Btn>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {state.sold.length > 0 && (
        <div className="px-4 pb-6">
          <div className="mb-2 text-sm font-bold">Sold</div>
          {state.sold.slice(0, 20).map((r) => (
            <div key={r.uid} className="flex justify-between border-b border-black/5 py-1.5 text-sm">
              <span className="truncate">{r.title}</span>
              <span className={r.soldFor - r.cost >= 0 ? "text-lime-700" : "text-red-600"}>
                {$(r.soldFor)} ({r.soldFor - r.cost >= 0 ? "+" : "−"}{$(Math.abs(r.soldFor - r.cost))})
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 text-center shadow-sm">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-[11px] text-black/50">{label}</div>
    </div>
  );
}

function Draft({ owned, back, publish }: { owned?: Owned; back: () => void; publish: (input: { title: string; description: string; price: number }) => void }) {
  const worth = owned ? worthOf(owned) : 0;
  const [title, setTitle] = useState(owned?.title ?? "");
  const [description, setDescription] = useState(owned?.description ?? "");
  const [price, setPrice] = useState(worth);
  if (!owned) return null;
  const shortcuts = priceShortcuts(worth);
  const quality = listingQuality({ title, description, photos: owned.photos.length, repaired: owned.repaired || owned.repairCost <= 0 });
  const step = worth >= 500 ? 25 : 5;
  return (
    <Overlay>
      <Head title="New listing" back={back} />
      <div className="space-y-4 p-4">
        <div className="flex gap-2 overflow-x-auto">
          {(owned.photos.length ? owned.photos : [""]).slice(0, 4).map((p, i) => (
            <Photo key={i} item={{ ...owned, photos: p ? [p] : [] }} className="h-24 w-24 shrink-0 rounded-xl" />
          ))}
        </div>
        {!owned.repaired && owned.repairCost > 0 && <div className="rounded-xl bg-amber-100 p-3 text-xs text-amber-900">This still needs work. Fix it in the Garage first and it sells for {$(owned.resaleValue)}.</div>}
        <label className="block text-sm font-semibold">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">
          Description
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal" />
        </label>
        <div className="flex flex-wrap gap-2">
          {PHRASE_CHIPS.map((c) => (
            <button key={c} type="button" onClick={() => setDescription((d) => (d.trim() ? `${d.trim()} ${c}.` : `${c}.`))} className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs">
              + {c}
            </button>
          ))}
        </div>
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="flex justify-between text-sm">
            <span className="font-semibold">Listing quality</span>
            <span>
              {qualityLabel(quality)} · {quality}/100
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10">
            <div className="h-full bg-[#84cc16]" style={{ width: `${quality}%` }} />
          </div>
          <div className="mt-1 text-xs text-black/60">{quality >= 80 ? "Buyers will trust this one." : "A longer description and a clear title get more and better offers."}</div>
        </div>
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="text-sm font-semibold">Price</div>
          <div className="mt-2 flex items-center justify-center gap-4">
            <button type="button" aria-label="Lower" onClick={() => setPrice((p) => Math.max(step, p - step))} className="rounded-full border border-black/15 p-2">
              <Minus size={18} />
            </button>
            <div className="text-3xl font-bold">{$(price)}</div>
            <button type="button" aria-label="Raise" onClick={() => setPrice((p) => p + step)} className="rounded-full border border-black/15 p-2">
              <Plus size={18} />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.quick)}>Quick sale {$(shortcuts.quick)}</Btn>
            <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.resale)}>Resale {$(shortcuts.resale)}</Btn>
            <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.ambitious)}>Ambitious {$(shortcuts.ambitious)}</Btn>
          </div>
        </div>
        <Btn className="w-full" onClick={() => publish({ title, description, price })}>Publish</Btn>
        <p className="text-center text-[11px] text-black/50">This is the game: nothing is posted anywhere real.</p>
      </div>
    </Overlay>
  );
}

function ListingScreen({ owned, back, apply, state }: { owned?: Owned; back: () => void; apply: (r: Result) => boolean; state: FlipState }) {
  if (!owned?.listing) {
    return (
      <Overlay>
        <Head title="Listing" back={back} />
        <Empty title="Sold" body="This one is gone. Nice work." />
      </Overlay>
    );
  }
  const l = owned.listing;
  const cost = owned.paid + owned.spent + owned.size * vehicleOf(state).gasPerSize;
  return (
    <Overlay>
      <Head title={l.title} back={back} />
      <div className="space-y-3 p-4">
        <div className="flex gap-3">
          <Photo item={owned} className="h-20 w-20 rounded-xl" />
          <div className="text-sm">
            <div className="text-xl font-bold">{$(l.price)}</div>
            <div className="text-black/60">
              Quality {l.quality}/100 · worth {$(worthOf(owned))}
            </div>
            <div className="text-black/60">Break even at {$(cost)} (incl. delivery gas)</div>
          </div>
        </div>
        <div className="text-sm font-bold">Offers {l.offers.length > 0 ? `(${l.offers.length}, best first)` : ""}</div>
        {l.offers.length === 0 && <div className="rounded-2xl bg-white p-4 text-sm text-black/60 shadow-sm">No offers yet. Buyers write in every so often. If nobody bites, a lower price or a better description helps.</div>}
        {l.offers.map((o) => (
          <div key={o.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e7f3f1] font-bold text-[#0e7c74]">{o.buyer[0]}</div>
            <div className="flex-1">
              <div className="text-sm font-semibold">
                {o.buyer} · {$(o.amount)}
              </div>
              <div className="text-xs text-black/60">
                “{o.note}” · <span className={o.amount - cost >= 0 ? "text-lime-700" : "text-red-600"}>{o.amount - cost >= 0 ? "+" : "−"}{$(Math.abs(o.amount - cost))}</span>
              </div>
            </div>
            <Btn className="!px-3 !py-1.5" onClick={() => apply(acceptAndDeliver(state, owned.uid, o.id, now())) && back()}>Deliver</Btn>
          </div>
        ))}
        <Btn kind="ghost" className="w-full" onClick={() => apply(unlist(state, owned.uid)) && back()}>Take listing down</Btn>
      </div>
    </Overlay>
  );
}

/* ---------- Jobs ---------- */

function Jobs({ state, open, guide }: { state: FlipState; open: (id: string) => void; guide: () => void }) {
  const level = levelOf(state.xp);
  const steps = guideSteps(state);
  const done = steps.filter((s) => s.done).length;
  return (
    <div>
      <Head title="Choose your work" />
      <div className="space-y-4 p-4">
        <button type="button" onClick={guide} className="w-full rounded-2xl bg-[#0e3b37] p-4 text-left text-white">
          <div className="text-xs opacity-70">Flip guide</div>
          <div className="font-bold">How to make money flipping</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20">
            <div className="h-full bg-[#84cc16]" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
          <div className="mt-1 text-xs opacity-70">
            {done} of {steps.length} steps done
          </div>
        </button>
        {(["lawn", "haul"] as const).map((kind) => (
          <div key={kind}>
            <div className="mb-2 text-sm font-bold">{kind === "lawn" ? "🌱 Lawn Care" : "🚛 Hauling"}</div>
            <div className="space-y-2">
              {JOBS.filter((j) => j.kind === kind).map((j) => {
                const locked = level < j.level;
                const tooSmall = j.space > vehicleOf(state).capacity;
                return (
                  <button key={j.id} type="button" disabled={locked} onClick={() => open(j.id)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-sm disabled:opacity-50">
                    <div className="flex-1">
                      <div className="font-semibold">{j.title}</div>
                      <div className="text-xs text-black/60">{j.blurb}</div>
                      {tooSmall && !locked && <div className="text-xs text-amber-700">Needs {j.space} truck spaces</div>}
                    </div>
                    <div className="text-right text-sm">
                      <div className="font-bold text-lime-700">{$(j.pay)}</div>
                      <div className="text-[11px] text-black/50">{locked ? `🔒 Level ${j.level}` : `+${j.xp} XP`}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="text-center text-xs text-black/50">Jobs done: {state.jobsDone}</div>
      </div>
    </div>
  );
}

function JobScreen({ job, state, back, done }: { job: Job; state: FlipState; back: () => void; done: (id: string) => void }) {
  return (
    <Overlay>
      <Head title={job.title} back={back} />
      <div className="p-4">{job.kind === "lawn" ? <Mow job={job} done={done} /> : <Haul job={job} state={state} done={done} />}</div>
    </Overlay>
  );
}

function Mow({ job, done }: { job: Job; done: (id: string) => void }) {
  const rows = job.level >= 4 ? 8 : job.level >= 2 ? 6 : 5;
  const cols = 5;
  const [cut, setCut] = useState<boolean[]>(() => Array(rows * cols).fill(false));
  const left = cut.filter((c) => !c).length;
  return (
    <div>
      <p className="text-sm text-black/70">{job.blurb} Pay {$(job.pay)}.</p>
      <div className="mt-4 grid gap-1 rounded-2xl bg-[#3f6212] p-2" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {cut.map((c, i) => (
          <button
            key={i}
            type="button"
            aria-label={c ? "Mowed" : "Mow"}
            onClick={() => setCut((xs) => xs.map((x, j) => (j === i ? true : x)))}
            onPointerEnter={(e) => e.buttons === 1 && setCut((xs) => xs.map((x, j) => (j === i ? true : x)))}
            className={`aspect-square rounded-md transition-colors ${c ? "bg-[#a3e635] bg-[repeating-linear-gradient(90deg,#a3e635_0_6px,#bef264_6px_12px)]" : "bg-[#4d7c0f]"}`}
          >
            {c ? "" : "🌿"}
          </button>
        ))}
      </div>
      <div className="mt-3 text-center text-sm">{left > 0 ? `${left} strips left` : "All mowed!"}</div>
      <Btn className="mt-3 w-full" disabled={left > 0} onClick={() => done(job.id)}>Get paid {$(job.pay)}</Btn>
    </div>
  );
}

function Haul({ job, state, done }: { job: Job; state: FlipState; done: (id: string) => void }) {
  const [start, setStart] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (start === null) return;
    const t = setInterval(() => setClock(now()), 200);
    return () => clearInterval(t);
  }, [start]);
  const v = vehicleOf(state);
  const progress = start === null ? 0 : Math.min(1, (clock - start) / (job.seconds * 1000));
  const tooSmall = job.space > v.capacity;
  return (
    <div>
      <p className="text-sm text-black/70">{job.blurb}</p>
      <div className="mt-3 rounded-2xl bg-white p-4 text-sm shadow-sm">
        <Line a="Pay" b={$(job.pay)} />
        <Line a="XP" b={`+${job.xp}`} />
        <Line a="Truck space needed" b={`${job.space} (yours: ${v.capacity})`} />
      </div>
      <div className="mt-5 text-center text-5xl">{progress >= 1 ? "✅" : start ? "🚛💨" : "🚛"}</div>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-black/10">
        <div className="h-full bg-[#0e7c74] transition-[width]" style={{ width: `${progress * 100}%` }} />
      </div>
      {tooSmall ? (
        <div className="mt-4 text-center text-sm text-amber-700">Your {v.name} is too small. Upgrade in the Garage.</div>
      ) : progress >= 1 ? (
        <Btn className="mt-4 w-full" onClick={() => done(job.id)}>Get paid {$(job.pay)}</Btn>
      ) : (
        <Btn
          className="mt-4 w-full"
          disabled={start !== null}
          onClick={() => {
            const t = now();
            setStart(t);
            setClock(t);
          }}
        >
          {start ? "Loading and hauling…" : "Start the haul"}
        </Btn>
      )}
    </div>
  );
}

function Guide({ state, back }: { state: FlipState; back: () => void }) {
  return (
    <Overlay>
      <Head title="Flip guide" back={back} />
      <ol className="space-y-2 p-4">
        {guideSteps(state).map((s, i) => (
          <li key={i} className="flex gap-3 rounded-2xl bg-white p-3 text-sm shadow-sm">
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.done ? "bg-[#84cc16]" : "bg-black/10"}`}>{s.done ? "✓" : i + 1}</span>
            <span className={s.done ? "text-black/50 line-through" : ""}>{s.text}</span>
          </li>
        ))}
      </ol>
    </Overlay>
  );
}

/* ---------- Garage ---------- */

function Garage({ state, apply, draft, reset }: { state: FlipState; apply: (r: Result) => boolean; draft: (uid: string) => void; reset: () => void }) {
  const [view, setView] = useState<"items" | "rides">("items");
  const v = vehicleOf(state);
  const inGarage = state.owned.filter((o) => o.where === "garage");
  const level = levelOf(state.xp);
  return (
    <div>
      <Head title="Garage" />
      <div className="mx-4 mt-3 rounded-2xl bg-gradient-to-br from-[#0e3b37] to-[#0e7c74] p-4 text-white">
        <div className="text-6xl">{v.id === "box" ? "🚚" : v.id === "trailer" ? "🛻🔗" : "🛻"}</div>
        <div className="mt-2 font-bold">{v.name}</div>
        <div className="text-xs opacity-80">
          Carries {v.capacity} · ${v.gasPerSize} gas per space · garage {garageUsed(state)}/{garageCapacity(state)} used
        </div>
      </div>
      <div className="mx-4 mt-3 grid grid-cols-2 rounded-xl bg-black/5 p-1 text-sm font-semibold">
        {(["items", "rides"] as const).map((x) => (
          <button key={x} type="button" onClick={() => setView(x)} className={`rounded-lg py-1.5 ${view === x ? "bg-white shadow-sm" : "text-black/50"}`}>
            {x === "items" ? `Items (${inGarage.length})` : "Rides"}
          </button>
        ))}
      </div>
      {view === "items" ? (
        inGarage.length === 0 ? (
          <Empty title="Empty garage" body="What you buy and haul home lives here until it sells." />
        ) : (
          <div className="space-y-3 p-4">
            {inGarage.map((o) => (
              <div key={o.uid} className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <Photo item={o} className="h-16 w-16 shrink-0 rounded-xl" />
                <div className="flex-1">
                  <div className="font-semibold">{o.title}</div>
                  <div className="text-xs text-black/60">
                    {o.repaired || o.repairCost <= 0 ? "Ready to sell" : "Needs work"} · worth {$(worthOf(o))} · {o.size} space{o.size > 1 ? "s" : ""}
                  </div>
                  <div className="mt-2 flex gap-2">
                    {!o.repaired && o.repairCost > 0 && <Btn kind="dark" className="!py-1.5" onClick={() => apply(repair(state, o.uid))}>Fix ({$(o.repairCost)})</Btn>}
                    {o.listing?.status === "live" ? <span className="self-center text-xs text-lime-700">Listed at {$(o.listing.price)}</span> : <Btn className="!py-1.5" onClick={() => draft(o.uid)}>List it</Btn>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-2 p-4">
          <div className="text-sm font-bold">Upgrade shop</div>
          {VEHICLES.map((x) => {
            const owned = state.vehicles.includes(x.id);
            const driving = state.vehicle === x.id;
            return (
              <div key={x.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
                <div className="flex-1">
                  <div className="font-semibold">{x.name}</div>
                  <div className="text-xs text-black/60">
                    Carries {x.capacity} · ${x.gasPerSize}/space gas{!owned && level < x.level ? ` · 🔒 level ${x.level}` : ""}
                  </div>
                </div>
                {driving ? (
                  <span className="text-xs font-bold text-lime-700">Driving</span>
                ) : (
                  <Btn className="!px-3 !py-1.5" disabled={!owned && level < x.level} onClick={() => apply(buyVehicle(state, x.id))}>
                    {owned ? "Drive" : `Buy ${$(x.price)}`}
                  </Btn>
                )}
              </div>
            );
          })}
          <button type="button" onClick={reset} className="w-full pt-6 text-center text-xs text-black/40 underline">
            Start over
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Owner: add a real item ---------- */

function AddItem({ back, added }: { back: () => void; added: (item: FlipItem) => void }) {
  const [form, setForm] = useState({ title: "", category: "Equipment", description: "", askingPrice: "", resaleValue: "", repairCost: "0", condition: "Good", size: "1", location: "" });
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function upload(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    setError(null);
    for (const file of Array.from(files).slice(0, 8 - photos.length)) {
      const slot = await flipPhotoUpload(file.name);
      if (!slot.ok) {
        setError(slot.message);
        break;
      }
      const up = await createClient().storage.from("flip-photos").uploadToSignedUrl(slot.path, slot.token, file, { contentType: file.type || "image/jpeg" });
      if (up.error) {
        setError("A photo didn't upload. Try it again.");
        continue;
      }
      setPhotos((p) => [...p, slot.publicUrl]);
    }
    setBusy(false);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const r = await addFlipItem({ ...form, photos });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    added(r.item);
  }

  const field = "mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal";
  return (
    <Overlay>
      <Head title="Add a real item" back={back} />
      <div className="space-y-3 p-4 text-sm">
        <p className="text-xs text-black/60">This goes on every player&apos;s Market. Use a real item and real prices.</p>
        <label className="block font-semibold">
          Photos
          <input type="file" accept="image/*" multiple onChange={(e) => void upload(e.target.files)} className="mt-1 block w-full text-xs" />
        </label>
        {photos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {photos.map((p) => (
              <img key={p} src={p} alt="" className="h-16 w-16 rounded-lg object-cover" />
            ))}
          </div>
        )}
        <label className="block font-semibold">
          Title
          <input value={form.title} onChange={set("title")} className={field} placeholder="Craftsman 21in push mower" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block font-semibold">
            Category
            <select value={form.category} onChange={set("category")} className={field}>
              {FLIP_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block font-semibold">
            Condition
            <select value={form.condition} onChange={set("condition")} className={field}>
              {["Like new", "Good", "Fair", "Needs work"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block font-semibold">
          Description
          <textarea value={form.description} onChange={set("description")} rows={3} className={field} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block font-semibold">
            Asking $
            <input inputMode="numeric" value={form.askingPrice} onChange={set("askingPrice")} className={field} />
          </label>
          <label className="block font-semibold">
            Resells $
            <input inputMode="numeric" value={form.resaleValue} onChange={set("resaleValue")} className={field} />
          </label>
          <label className="block font-semibold">
            Repairs $
            <input inputMode="numeric" value={form.repairCost} onChange={set("repairCost")} className={field} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block font-semibold">
            Size
            <select value={form.size} onChange={set("size")} className={field}>
              <option value="1">Small (1 space)</option>
              <option value="2">Medium (2)</option>
              <option value="3">Large (3)</option>
            </select>
          </label>
          <label className="block font-semibold">
            Location
            <input value={form.location} onChange={set("location")} className={field} placeholder="Bel Air" />
          </label>
        </div>
        {error && <div className="rounded-xl bg-red-100 p-3 text-xs text-red-800">{error}</div>}
        <Btn className="w-full" disabled={busy} onClick={() => void save()}>{busy ? "Working…" : "Put it on the Market"}</Btn>
      </div>
    </Overlay>
  );
}
