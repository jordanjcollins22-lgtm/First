"use client";

/* eslint-disable @next/next/no-img-element -- item photos are public storage URLs of any size */

import Link from "next/link";
import { useMemo, useState } from "react";
import { Briefcase, Car, ChevronLeft, ExternalLink, Handshake, Minus, Plus, Store, Tag, X } from "lucide-react";

import { createFlipItem, flipPhotoUpload, updateFlipItem } from "@/lib/actions/flip-actions";
import type { Rig } from "@/lib/data/flip-data";
import {
  FLIP_CATEGORIES,
  GUIDE,
  PHRASE_CHIPS,
  PLATFORMS,
  costIn,
  listingCopy,
  listingQuality,
  marginFor,
  offerFeedback,
  offerMessage,
  priceShortcuts,
  profitOf,
  qualityLabel,
  sellStats,
  type FlipItem,
} from "@/lib/flip";
import type { BoardJob } from "@/lib/job-board";
import { createClient } from "@/lib/supabase/client";

type Tab = "market" | "deals" | "sell" | "jobs" | "garage";
type Screen = { kind: "item"; id: string } | { kind: "edit"; id: string | null } | { kind: "draft"; id: string } | { kind: "listing"; id: string } | { kind: "guide" } | null;
type Field = { key: string; label: string; type?: "money" | "text" | "datetime" | "textarea"; value?: string };
type Ask = { title: string; fields: Field[]; button: string; note?: string; run: (values: Record<string, string>) => Promise<void> };
type Save = (id: string | null, patch: Record<string, unknown>, status?: string) => Promise<boolean>;

const $ = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `$${Math.round(n).toLocaleString()}`);
const ICON: Record<string, string> = { Tools: "🔧", Equipment: "🚜", Furniture: "🛋️", Outdoor: "🌳", Vehicles: "🚗", Electronics: "📺", Other: "📦" };
const nowIso = () => new Date().toISOString();
const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const day = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "No date yet");

export function FlipGame(props: { profileId: string; name: string; ready: boolean; items: FlipItem[]; jobs: BoardJob[]; rigs: Rig[]; today: string }) {
  const [items, setItems] = useState(props.items);
  const [tab, setTab] = useState<Tab>("market");
  const [screen, setScreen] = useState<Screen>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const stats = sellStats(items);

  function say(message: string) {
    setToast(message);
    setTimeout(() => setToast((t) => (t === message ? null : t)), 3200);
  }

  const save: Save = async (id, patch, status) => {
    const r = id ? await updateFlipItem(id, patch, status) : await createFlipItem(patch);
    if (!r.ok) {
      say(r.message);
      return false;
    }
    setItems((xs) => [r.item, ...xs.filter((x) => x.id !== r.item.id)]);
    return true;
  };

  const go = (t: Tab) => {
    setTab(t);
    setScreen(null);
  };

  return (
    <div className="flex min-h-[calc(100dvh-56px)] items-start justify-center bg-[#0b2a27] sm:py-8">
      <div className="relative flex h-[calc(100dvh-56px)] w-full max-w-[420px] flex-col overflow-hidden bg-[#f4f6f4] text-[#14201e] shadow-2xl sm:h-[min(860px,calc(100dvh-120px))] sm:rounded-[36px] sm:border-[10px] sm:border-[#111]">
        <div className="bg-[#0e3b37] px-5 pb-3 pt-2 text-white">
          <div className="flex justify-between text-[11px] opacity-70">
            <span>JS Flip</span>
            <span>{props.name}</span>
          </div>
          <div className="mt-1 flex items-end justify-between">
            <div>
              <div className="text-xs opacity-70">Flip profit</div>
              <div className="text-2xl font-bold tracking-tight">
                {stats.profit < 0 ? "−" : ""}
                {$(Math.abs(stats.profit))}
              </div>
            </div>
            <div className="text-right text-xs leading-5 opacity-80">
              <div>
                {stats.holding} held · {$(stats.holdingCost)} in
              </div>
              <div>
                {stats.sold} sold · {$(stats.revenue)} in sales
              </div>
            </div>
          </div>
        </div>

        <div className="relative flex-1 overflow-y-auto">
          {!props.ready && <div className="m-4 rounded-xl bg-amber-100 p-3 text-xs text-amber-900">Flip can&apos;t save items until the 0412 SQL is run in Supabase. Jobs and trucks are live.</div>}
          {tab === "market" && <Market items={items} open={(id) => setScreen({ kind: "item", id })} add={() => setScreen({ kind: "edit", id: null })} />}
          {tab === "deals" && <Deals items={items} open={(id) => setScreen({ kind: "item", id })} goMarket={() => go("market")} save={save} setAsk={setAsk} say={say} />}
          {tab === "sell" && <Sell items={items} draft={(id) => setScreen({ kind: "draft", id })} listing={(id) => setScreen({ kind: "listing", id })} goGarage={() => go("garage")} />}
          {tab === "jobs" && <Jobs jobs={props.jobs} profileId={props.profileId} today={props.today} guide={() => setScreen({ kind: "guide" })} />}
          {tab === "garage" && <Garage items={items} rigs={props.rigs} save={save} setAsk={setAsk} say={say} draft={(id) => setScreen({ kind: "draft", id })} open={(id) => setScreen({ kind: "listing", id })} />}

          {screen?.kind === "item" && (
            <ItemScreen
              item={byId.get(screen.id)}
              back={() => setScreen(null)}
              save={save}
              setAsk={setAsk}
              say={say}
              edit={() => setScreen({ kind: "edit", id: screen.id })}
              toDeals={() => go("deals")}
              toGarage={() => go("garage")}
            />
          )}
          {screen?.kind === "edit" && (
            <EditItem
              item={screen.id ? byId.get(screen.id) : undefined}
              back={() => setScreen(screen.id ? { kind: "item", id: screen.id } : null)}
              save={async (patch) => {
                const ok = await save(screen.id, patch);
                if (ok) {
                  say(screen.id ? "Saved." : "Added to the Market.");
                  setScreen(screen.id ? { kind: "item", id: screen.id } : null);
                }
              }}
            />
          )}
          {screen?.kind === "draft" && (
            <Draft
              item={byId.get(screen.id)}
              back={() => setScreen(null)}
              save={async (patch, list) => {
                const ok = await save(screen.id, patch, list ? "listed" : undefined);
                if (ok) {
                  say(list ? "Listed. Copy the text into Marketplace, then add the link." : "Saved.");
                  setScreen({ kind: "listing", id: screen.id });
                  if (list) setTab("sell");
                }
              }}
              say={say}
            />
          )}
          {screen?.kind === "listing" && <ListingScreen item={byId.get(screen.id)} back={() => setScreen(null)} save={save} setAsk={setAsk} say={say} draft={() => setScreen({ kind: "draft", id: screen.id })} />}
          {screen?.kind === "guide" && <Guide back={() => setScreen(null)} />}
        </div>

        {ask && <AskSheet ask={ask} close={() => setAsk(null)} />}
        {toast && <div className="pointer-events-none absolute inset-x-4 bottom-20 z-50 rounded-xl bg-[#14201e] px-4 py-3 text-center text-sm text-white shadow-lg">{toast}</div>}

        <nav className="grid grid-cols-5 border-t border-black/10 bg-white pb-[env(safe-area-inset-bottom)]">
          {(
            [
              ["market", "Market", Store, items.filter((i) => i.status === "found").length],
              ["deals", "Deals", Handshake, items.filter((i) => i.status === "negotiating").length],
              ["sell", "Sell", Tag, items.filter((i) => i.status === "listed").reduce((n, i) => n + i.offers.length, 0)],
              ["jobs", "Jobs", Briefcase, 0],
              ["garage", "Garage", Car, items.filter((i) => i.status === "bought").length],
            ] as const
          ).map(([id, label, Icon, badge]) => {
            const on = tab === id;
            return (
              <button key={id} type="button" onClick={() => go(id)} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-[#0e7c74]" : "text-black/50"}`}>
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
      <h2 className="flex-1 truncate text-lg font-bold">{title}</h2>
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
    <div className="flex flex-col items-center px-8 py-14 text-center">
      <div className="text-lg font-bold">{title}</div>
      <p className="mt-1 text-sm text-black/60">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-20 overflow-y-auto bg-[#f4f6f4]">{children}</div>;
}

function Line({ a, b, strong }: { a: string; b: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "border-t border-black/10 pt-1 font-bold" : ""}`}>
      <span className={strong ? "" : "text-black/70"}>{a}</span>
      <span>{b}</span>
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-3 shadow-sm ${className ?? ""}`}>{children}</div>;
}

async function copy(text: string, say: (m: string) => void, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    say(`${what} copied.`);
  } catch {
    say("Couldn't copy on this device.");
  }
}

/** A bottom sheet that asks for a few values, then runs. */
function AskSheet({ ask, close }: { ask: Ask; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(ask.fields.map((f) => [f.key, f.value ?? ""])));
  const [busy, setBusy] = useState(false);
  const field = "mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal";
  return (
    <div className="absolute inset-0 z-40 flex items-end bg-black/40" onClick={close}>
      <div className="w-full rounded-t-3xl bg-white p-5 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="text-lg font-bold">{ask.title}</div>
          <button type="button" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {ask.note && <p className="mt-1 text-xs text-black/60">{ask.note}</p>}
        <div className="mt-3 space-y-3 text-sm">
          {ask.fields.map((f) => (
            <label key={f.key} className="block font-semibold">
              {f.label}
              {f.type === "textarea" ? (
                <textarea rows={3} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} className={field} />
              ) : (
                <input
                  type={f.type === "datetime" ? "datetime-local" : "text"}
                  inputMode={f.type === "money" ? "numeric" : undefined}
                  value={values[f.key]}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={f.type === "money" ? "$" : undefined}
                  className={field}
                />
              )}
            </label>
          ))}
        </div>
        <Btn
          className="mt-4 w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await ask.run(values);
            setBusy(false);
            close();
          }}
        >
          {busy ? "Saving…" : ask.button}
        </Btn>
      </div>
    </div>
  );
}

function localInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function boughtAsk(item: FlipItem, save: Save, say: (m: string) => void, after?: () => void): Ask {
  return {
    title: "Bought it",
    note: "Log what you really paid. It moves to the Garage.",
    fields: [
      { key: "boughtPrice", label: "Paid", type: "money", value: String(item.sellerCounter ?? item.offerAmount ?? item.askingPrice ?? "") },
      { key: "otherCosts", label: "Gas and other costs so far", type: "money", value: String(item.otherCosts || "") },
    ],
    button: "Move to Garage",
    run: async (v) => {
      if (await save(item.id, v, "bought")) {
        say("Bought. It's in the Garage.");
        after?.();
      }
    },
  };
}

/* ---------- Market ---------- */

function Market({ items, open, add }: { items: FlipItem[]; open: (id: string) => void; add: () => void }) {
  const [cat, setCat] = useState("All");
  const found = items.filter((i) => i.status === "found");
  const shown = cat === "All" ? found : found.filter((i) => i.category === cat);
  return (
    <div>
      <Head title="Market" right={<Btn onClick={add} className="!px-3 !py-1.5">+ Add a deal</Btn>} />
      <div className="flex gap-2 overflow-x-auto px-4 pb-2 pt-3">
        {["All", ...FLIP_CATEGORIES].map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${cat === c ? "bg-[#0e7c74] text-white" : "border border-black/10 bg-white text-black/70"}`}>
            {c}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty title="No deals yet" body="When you spot something for sale that's worth flipping (Marketplace, a yard sale, a client getting rid of it), add it here with the link and photos." action={<Btn onClick={add}>Add the first deal</Btn>} />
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
                  {m.verdict !== "unknown" && (
                    <div className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${m.profit > 0 ? "bg-lime-100 text-lime-800" : "bg-red-100 text-red-700"}`}>
                      Resale {$(i.resaleEstimate)} · {m.profit >= 0 ? "+" : "−"}
                      {$(Math.abs(m.profit))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ItemScreen({ item, back, save, setAsk, say, edit, toDeals, toGarage }: { item?: FlipItem; back: () => void; save: Save; setAsk: (a: Ask) => void; say: (m: string) => void; edit: () => void; toDeals: () => void; toGarage: () => void }) {
  const [shot, setShot] = useState(0);
  const [offering, setOffering] = useState(false);
  if (!item) {
    return (
      <Overlay>
        <Head title="Deal" back={back} />
        <Empty title="Gone" body="This item isn't here anymore." />
      </Overlay>
    );
  }
  const price = item.boughtPrice ?? item.sellerCounter ?? item.offerAmount ?? item.askingPrice;
  const m = marginFor(item, price);
  const open = item.status === "found" || item.status === "negotiating";
  return (
    <Overlay>
      <Head title={item.title} back={back} right={<Btn kind="ghost" className="!px-3 !py-1.5" onClick={edit}>Edit</Btn>} />
      <div className="relative">
        {item.photos.length > 0 ? <img src={item.photos[Math.min(shot, item.photos.length - 1)]} alt={item.title} className="aspect-[4/3] w-full object-cover" /> : <Photo item={item} className="aspect-[4/3] w-full" />}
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
          <div className="text-2xl font-bold">
            {$(item.askingPrice)} <span className="text-sm font-normal text-black/50">asking</span>
          </div>
          <div className="text-sm text-black/60">{[item.category, item.location, item.sellerName && `Seller: ${item.sellerName}`].filter(Boolean).join(" · ")}</div>
          {item.addedByName && <div className="text-xs text-black/40">Added by {item.addedByName}</div>}
        </div>
        {item.description && <p className="whitespace-pre-line text-sm">{item.description}</p>}
        {item.sourceUrl && (
          <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-sm font-semibold text-[#0e7c74]">
            Open the seller&apos;s listing <ExternalLink size={14} />
          </a>
        )}

        <Card>
          <div className="font-bold">Price check</div>
          {m.verdict === "unknown" ? (
            <div className="mt-1 text-sm text-black/60">Add the asking price and what it resells for (Edit) to see the margin.</div>
          ) : (
            <div className="mt-2 space-y-1 text-sm">
              <Line a="Resells for (estimate)" b={$(m.resale)} />
              <Line a={item.boughtPrice !== null ? "Paid" : item.sellerCounter !== null ? "Their counter" : item.offerAmount !== null ? "Your offer" : "Asking"} b={`− ${$(m.buy)}`} />
              <Line a="Repairs" b={`− ${$(m.repairs)}`} />
              <Line a="Gas and other" b={`− ${$(m.other)}`} />
              <Line
                strong
                a="Profit"
                b={
                  <span className={m.profit >= 0 ? "text-lime-700" : "text-red-600"}>
                    {m.profit < 0 ? "−" : ""}
                    {$(Math.abs(m.profit))} ({m.percent}%)
                  </span>
                }
              />
              <div className="text-xs text-black/60">{m.verdict === "great" ? "Great flip." : m.verdict === "ok" ? "Decent. Try for a lower price." : m.verdict === "thin" ? "Thin. Only worth it at a lower price." : "You'd lose money at this price."}</div>
            </div>
          )}
        </Card>

        {item.status === "negotiating" && (
          <Card className="space-y-1 text-sm">
            <Line a="Your offer" b={$(item.offerAmount)} />
            {item.sellerCounter !== null && <Line a="Their counter" b={$(item.sellerCounter)} />}
            {item.meetupAt && <Line a="Meetup" b={`${shortDate(item.meetupAt)}${item.meetupPlace ? `, ${item.meetupPlace}` : ""}`} />}
          </Card>
        )}

        {open && (
          <div className="grid grid-cols-3 gap-2">
            <Btn kind="ghost" onClick={() => copy(offerMessage(item, item.offerAmount ?? item.askingPrice ?? 0), say, "Message")}>Copy message</Btn>
            <Btn onClick={() => setOffering(true)}>{item.status === "negotiating" ? "New offer" : "Make offer"}</Btn>
            <Btn kind="dark" onClick={() => setAsk(boughtAsk(item, save, say, toGarage))}>Bought it</Btn>
          </div>
        )}
        {open && (
          <button
            type="button"
            onClick={async () => {
              if (await save(item.id, {}, "passed")) {
                say("Passed on it.");
                back();
              }
            }}
            className="w-full text-center text-xs text-black/50 underline"
          >
            Pass on this deal
          </button>
        )}
        {item.status === "passed" && (
          <Btn kind="ghost" className="w-full" onClick={async () => void ((await save(item.id, {}, "found")) && say("Back on the Market."))}>
            Put back on the Market
          </Btn>
        )}
        {item.notes && <p className="whitespace-pre-line rounded-xl bg-black/5 p-3 text-xs">{item.notes}</p>}
      </div>
      {offering && (
        <OfferSheet
          item={item}
          close={() => setOffering(false)}
          send={async (amount) => {
            if (await save(item.id, { offerAmount: amount, sellerCounter: null }, "negotiating")) {
              setOffering(false);
              await copy(offerMessage(item, amount), say, "Offer logged. Message");
              toDeals();
            }
          }}
        />
      )}
    </Overlay>
  );
}

function OfferSheet({ item, close, send }: { item: FlipItem; close: () => void; send: (n: number) => void }) {
  const asking = item.askingPrice ?? 0;
  const [amount, setAmount] = useState(Math.round((asking * 0.85) / 5) * 5 || 0);
  const step = asking >= 500 ? 25 : 5;
  const fb = offerFeedback(asking, amount);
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
          <button type="button" aria-label="Lower" onClick={() => setAmount((a) => Math.max(0, a - step))} className="rounded-full border border-black/15 p-2">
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
        {asking > 0 && (
          <div className="mt-2 text-center text-sm">
            <span className="font-semibold">{fb.discount > 0 ? `${fb.discount}% off` : "Full price"}</span> · <span className="text-black/60">{fb.label}</span>
          </div>
        )}
        <Btn className="mt-5 w-full" disabled={amount <= 0} onClick={() => send(amount)}>
          Log offer and copy message
        </Btn>
        <p className="mt-2 text-center text-[11px] text-black/50">You send it to the seller (Marketplace, text). This logs it so the team can see it.</p>
      </div>
    </div>
  );
}

/* ---------- Deals ---------- */

function Deals({ items, open, goMarket, save, setAsk, say }: { items: FlipItem[]; open: (id: string) => void; goMarket: () => void; save: Save; setAsk: (a: Ask) => void; say: (m: string) => void }) {
  const deals = items.filter((i) => i.status === "negotiating").sort((a, b) => (a.meetupAt ?? "9").localeCompare(b.meetupAt ?? "9"));
  if (deals.length === 0) {
    return (
      <div>
        <Head title="Deals" />
        <Empty title="No deals yet" body="Open something on the Market and make an offer. It shows up here until you buy it." action={<Btn onClick={goMarket}>Browse the Market</Btn>} />
      </div>
    );
  }
  return (
    <div>
      <Head title="Deals" />
      <div className="space-y-3 p-4">
        {deals.map((d) => (
          <Card key={d.id} className="flex gap-3">
            <button type="button" onClick={() => open(d.id)} className="shrink-0">
              <Photo item={d} className="h-16 w-16 rounded-xl" />
            </button>
            <div className="min-w-0 flex-1">
              <button type="button" onClick={() => open(d.id)} className="block truncate text-left font-semibold">
                {d.title}
              </button>
              <div className="text-xs text-black/60">
                Asking {$(d.askingPrice)} · offered {$(d.offerAmount)}
                {d.sellerCounter !== null ? ` · counter ${$(d.sellerCounter)}` : ""}
              </div>
              {d.meetupAt && (
                <div className="text-xs font-semibold text-[#0e7c74]">
                  Meet {shortDate(d.meetupAt)}
                  {d.meetupPlace ? `, ${d.meetupPlace}` : ""}
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn
                  kind="ghost"
                  className="!px-3 !py-1.5"
                  onClick={() =>
                    setAsk({
                      title: "Seller answered",
                      fields: [{ key: "sellerCounter", label: "Their counter (blank if none)", type: "money", value: d.sellerCounter === null ? "" : String(d.sellerCounter) }],
                      button: "Save",
                      run: async (v) => void ((await save(d.id, v)) && say("Saved.")),
                    })
                  }
                >
                  Counter
                </Btn>
                <Btn
                  kind="ghost"
                  className="!px-3 !py-1.5"
                  onClick={() =>
                    setAsk({
                      title: "Set the meetup",
                      fields: [
                        { key: "meetupAt", label: "When", type: "datetime", value: localInput(d.meetupAt) },
                        { key: "meetupPlace", label: "Where", value: d.meetupPlace },
                      ],
                      button: "Save meetup",
                      run: async (v) => void ((await save(d.id, { meetupPlace: v.meetupPlace, meetupAt: v.meetupAt ? new Date(v.meetupAt).toISOString() : null })) && say("Meetup saved.")),
                    })
                  }
                >
                  Meetup
                </Btn>
                <Btn className="!px-3 !py-1.5" onClick={() => setAsk(boughtAsk(d, save, say))}>
                  Bought it
                </Btn>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ---------- Sell ---------- */

function Sell({ items, draft, listing, goGarage }: { items: FlipItem[]; draft: (id: string) => void; listing: (id: string) => void; goGarage: () => void }) {
  const stats = sellStats(items);
  const ready = items.filter((i) => i.status === "bought");
  const listed = items.filter((i) => i.status === "listed");
  const sold = items.filter((i) => i.status === "sold");
  return (
    <div>
      <Head title="Sell" />
      <div className="grid grid-cols-3 gap-2 px-4 pt-3">
        <Stat label="Listed" value={String(stats.listed)} />
        <Stat label="Sold" value={String(stats.sold)} />
        <Stat label="Profit" value={`${stats.profit < 0 ? "−" : ""}${$(Math.abs(stats.profit))}`} />
      </div>
      {listed.length === 0 && ready.length === 0 && sold.length === 0 && (
        <Empty title="Nothing to sell yet" body="Once you buy something it waits in the Garage. List it from here or there." action={<Btn kind="ghost" onClick={goGarage}>Open the Garage</Btn>} />
      )}
      <div className="space-y-3 p-4">
        {listed.map((i) => (
          <Card key={i.id} className="flex gap-3">
            <Photo item={i} className="h-20 w-20 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{i.listingTitle || i.title}</div>
              <div className="text-xs text-black/60">
                Listed {$(i.listPrice)} · cost {$(costIn(i))} · {i.listings.length ? i.listings.map((l) => l.platform).join(", ") : "not posted yet"}
              </div>
              <Btn className="mt-2 !py-1.5" onClick={() => listing(i.id)}>
                {i.offers.length} offer{i.offers.length === 1 ? "" : "s"} · open
              </Btn>
            </div>
          </Card>
        ))}
        {ready.map((i) => (
          <Card key={i.id} className="flex gap-3">
            <Photo item={i} className="h-20 w-20 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{i.title}</div>
              <div className="text-xs text-black/60">
                In the garage · cost {$(costIn(i))} · resale {$(i.resaleEstimate)}
              </div>
              <Btn className="mt-2 !py-1.5" onClick={() => draft(i.id)}>
                New listing
              </Btn>
            </div>
          </Card>
        ))}
      </div>
      {sold.length > 0 && (
        <div className="px-4 pb-6">
          <div className="mb-2 text-sm font-bold">Sold</div>
          {sold.map((r) => {
            const p = profitOf(r) ?? 0;
            return (
              <button key={r.id} type="button" onClick={() => listing(r.id)} className="flex w-full justify-between border-b border-black/5 py-1.5 text-left text-sm">
                <span className="truncate">{r.title}</span>
                <span className={p >= 0 ? "text-lime-700" : "text-red-600"}>
                  {$(r.soldPrice)} ({p >= 0 ? "+" : "−"}
                  {$(Math.abs(p))})
                </span>
              </button>
            );
          })}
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

function Draft({ item, back, save, say }: { item?: FlipItem; back: () => void; save: (patch: Record<string, unknown>, list: boolean) => void; say: (m: string) => void }) {
  const worth = item?.resaleEstimate ?? item?.listPrice ?? 0;
  const [title, setTitle] = useState(item?.listingTitle || item?.title || "");
  const [description, setDescription] = useState(item?.listingText || item?.description || "");
  const [price, setPrice] = useState(item?.listPrice ?? worth);
  if (!item) return null;
  const shortcuts = priceShortcuts(worth);
  const quality = listingQuality({ title, description, photos: item.photos.length });
  const step = worth >= 500 ? 25 : 5;
  const cost = costIn(item);
  return (
    <Overlay>
      <Head title="Listing" back={back} />
      <div className="space-y-4 p-4">
        <div className="flex gap-2 overflow-x-auto">{item.photos.length ? item.photos.map((p) => <img key={p} src={p} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" />) : <Photo item={item} className="h-24 w-24 rounded-xl" />}</div>
        <label className="block text-sm font-semibold">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal" />
        </label>
        <label className="block text-sm font-semibold">
          Description
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} className="mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal" />
        </label>
        <div className="flex flex-wrap gap-2">
          {PHRASE_CHIPS.map((c) => (
            <button key={c} type="button" onClick={() => setDescription((d) => (d.trim() ? `${d.trim()} ${c}.` : `${c}.`))} className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs">
              + {c}
            </button>
          ))}
        </div>
        <Card>
          <div className="flex justify-between text-sm">
            <span className="font-semibold">Listing quality</span>
            <span>
              {qualityLabel(quality)} · {quality}/100
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10">
            <div className="h-full bg-[#84cc16]" style={{ width: `${quality}%` }} />
          </div>
          <div className="mt-1 text-xs text-black/60">{quality >= 80 ? "Buyers will trust this one." : "A clear title, a real description and more photos get more offers."}</div>
        </Card>
        <Card>
          <div className="text-sm font-semibold">Price</div>
          <div className="mt-2 flex items-center justify-center gap-4">
            <button type="button" aria-label="Lower" onClick={() => setPrice((p) => Math.max(step, p - step))} className="rounded-full border border-black/15 p-2">
              <Minus size={18} />
            </button>
            <div className="flex items-center text-3xl font-bold">
              $
              <input inputMode="numeric" value={price} onChange={(e) => setPrice(Number(e.target.value.replace(/\D/g, "")) || 0)} className="w-28 bg-transparent text-center outline-none" />
            </div>
            <button type="button" aria-label="Raise" onClick={() => setPrice((p) => p + step)} className="rounded-full border border-black/15 p-2">
              <Plus size={18} />
            </button>
          </div>
          <div className="mt-1 text-center text-xs text-black/60">
            Cost so far {$(cost)} · profit at this price{" "}
            <span className={price - cost >= 0 ? "text-lime-700" : "text-red-600"}>
              {price - cost < 0 ? "−" : ""}
              {$(Math.abs(price - cost))}
            </span>
          </div>
          {worth > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.quick)}>
                Quick sale {$(shortcuts.quick)}
              </Btn>
              <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.resale)}>
                Resale {$(shortcuts.resale)}
              </Btn>
              <Btn kind="ghost" className="!px-1" onClick={() => setPrice(shortcuts.ambitious)}>
                Ambitious {$(shortcuts.ambitious)}
              </Btn>
            </div>
          )}
        </Card>
        <Btn kind="ghost" className="w-full" onClick={() => copy(listingCopy({ listingTitle: title, title: item.title, listingText: description, listPrice: price, location: item.location }), say, "Listing text")}>
          Copy listing text
        </Btn>
        {item.status === "listed" ? (
          <Btn className="w-full" onClick={() => save({ listingTitle: title, listingText: description, listPrice: price }, false)}>
            Save changes
          </Btn>
        ) : (
          <Btn className="w-full" disabled={price <= 0} onClick={() => save({ listingTitle: title, listingText: description, listPrice: price }, true)}>
            Mark as listed
          </Btn>
        )}
        <p className="text-center text-[11px] text-black/50">Post it on Marketplace yourself with the copied text and photos, then add the link on the listing.</p>
      </div>
    </Overlay>
  );
}

function ListingScreen({ item, back, save, setAsk, say, draft }: { item?: FlipItem; back: () => void; save: Save; setAsk: (a: Ask) => void; say: (m: string) => void; draft: () => void }) {
  if (!item) {
    return (
      <Overlay>
        <Head title="Listing" back={back} />
        <Empty title="Gone" body="This item isn't here anymore." />
      </Overlay>
    );
  }
  const cost = costIn(item);
  const sold = item.status === "sold";
  const offers = [...item.offers].sort((a, b) => b.amount - a.amount);
  const markSold = (amount: number | null, buyer: string) =>
    setAsk({
      title: "Sold",
      note: "Log what you really got once it's delivered and paid.",
      fields: [
        { key: "soldPrice", label: "Sold for", type: "money", value: amount === null ? String(item.listPrice ?? "") : String(amount) },
        { key: "soldTo", label: "Buyer", value: buyer },
        { key: "otherCosts", label: "Gas and other costs (total)", type: "money", value: String(item.otherCosts || "") },
      ],
      button: "Mark sold",
      run: async (v) => void ((await save(item.id, v, "sold")) && say("Sold. Nice work.")),
    });
  return (
    <Overlay>
      <Head
        title={item.listingTitle || item.title}
        back={back}
        right={
          !sold ? (
            <Btn kind="ghost" className="!px-3 !py-1.5" onClick={draft}>
              Edit
            </Btn>
          ) : undefined
        }
      />
      <div className="space-y-3 p-4">
        <div className="flex gap-3">
          <Photo item={item} className="h-20 w-20 rounded-xl" />
          <div className="text-sm">
            <div className="text-xl font-bold">{sold ? `Sold ${$(item.soldPrice)}` : item.status === "listed" ? $(item.listPrice) : "Not listed"}</div>
            <div className="text-black/60">
              Cost {$(cost)} (paid {$(item.boughtPrice)}, repairs {$(item.repairSpent)}, other {$(item.otherCosts)})
            </div>
            {sold && (
              <div className="font-semibold text-lime-700">
                Profit {$(profitOf(item))}
                {item.soldTo ? ` · ${item.soldTo}` : ""}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 text-sm font-bold">
          <span>Posted on</span>
          {!sold && (
            <button
              type="button"
              className="text-xs font-semibold text-[#0e7c74]"
              onClick={() =>
                setAsk({
                  title: "Add a listing link",
                  note: `Sites: ${PLATFORMS.join(", ")}.`,
                  fields: [
                    { key: "platform", label: "Site", value: "Facebook Marketplace" },
                    { key: "url", label: "Link (https://…)" },
                  ],
                  button: "Add link",
                  run: async (v) => void ((await save(item.id, { listings: [...item.listings, { platform: v.platform, url: v.url }] })) && say("Link added.")),
                })
              }
            >
              + Add link
            </button>
          )}
        </div>
        {item.listings.length === 0 && <div className="text-xs text-black/50">Not posted anywhere yet.</div>}
        {item.listings.map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-sm shadow-sm">
            {l.platform} <ExternalLink size={14} />
          </a>
        ))}

        <div className="flex items-center justify-between pt-2 text-sm font-bold">
          <span>Buyer offers {offers.length ? "(best first)" : ""}</span>
          {!sold && (
            <button
              type="button"
              className="text-xs font-semibold text-[#0e7c74]"
              onClick={() =>
                setAsk({
                  title: "Log a buyer offer",
                  fields: [
                    { key: "buyer", label: "Buyer" },
                    { key: "amount", label: "Offer", type: "money" },
                    { key: "note", label: "Note (pickup time, etc.)" },
                  ],
                  button: "Log offer",
                  run: async (v) => void ((await save(item.id, { offers: [...item.offers, { id: "", buyer: v.buyer, amount: Number(v.amount.replace(/\D/g, "")), note: v.note, at: nowIso() }] })) && say("Offer logged.")),
                })
              }
            >
              + Log offer
            </button>
          )}
        </div>
        {offers.length === 0 && <Card className="text-sm text-black/60">No offers logged. When a buyer messages a price, log it here so you can compare.</Card>}
        {offers.map((o) => (
          <Card key={o.id} className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e7f3f1] font-bold text-[#0e7c74]">{(o.buyer || "?")[0]}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">
                {o.buyer || "Buyer"} · {$(o.amount)}
              </div>
              <div className="truncate text-xs text-black/60">
                {o.note ? `${o.note} · ` : ""}
                <span className={o.amount - cost >= 0 ? "text-lime-700" : "text-red-600"}>
                  {o.amount - cost >= 0 ? "+" : "−"}
                  {$(Math.abs(o.amount - cost))}
                </span>
              </div>
            </div>
            {!sold && (
              <Btn className="!px-3 !py-1.5" onClick={() => markSold(o.amount, o.buyer)}>
                Accept
              </Btn>
            )}
          </Card>
        ))}
        {!sold && (
          <Btn kind="dark" className="w-full" onClick={() => markSold(null, "")}>
            Sold it (delivered and paid)
          </Btn>
        )}
        {item.status === "listed" && (
          <Btn
            kind="ghost"
            className="w-full"
            onClick={async () => {
              if (await save(item.id, {}, "bought")) {
                say("Taken down. Back in the Garage.");
                back();
              }
            }}
          >
            Take listing down
          </Btn>
        )}
        {sold && (
          <Btn kind="ghost" className="w-full" onClick={async () => void ((await save(item.id, {}, "listed")) && say("Back on sale."))}>
            Sale fell through: relist
          </Btn>
        )}
      </div>
    </Overlay>
  );
}

/* ---------- Jobs: the company's real work ---------- */

function Jobs({ jobs, profileId, today, guide }: { jobs: BoardJob[]; profileId: string; today: string; guide: () => void }) {
  const [who, setWho] = useState<"mine" | "all">("mine");
  const live = jobs.filter((j) => !j.declined && j.status !== "completed");
  const isMine = (j: BoardJob) => j.assignedToId === profileId || j.accountManagerId === profileId;
  const mine = live.filter(isMine);
  const list = who === "mine" ? mine : live;
  const todayJobs = list.filter((j) => j.workStartsOn === today || (j.status === "in_progress" && (!j.workStartsOn || j.workStartsOn <= today)));
  const upcoming = list.filter((j) => !todayJobs.includes(j) && j.workStartsOn && j.workStartsOn > today).sort((a, b) => (a.workStartsOn ?? "").localeCompare(b.workStartsOn ?? ""));
  const unscheduled = list.filter((j) => !todayJobs.includes(j) && !upcoming.includes(j));
  const done = jobs.filter((j) => j.completedAt && (who === "all" || isMine(j))).length;
  return (
    <div>
      <Head title="Jobs" />
      <div className="space-y-4 p-4">
        <button type="button" onClick={guide} className="w-full rounded-2xl bg-[#0e3b37] p-4 text-left text-white">
          <div className="text-xs opacity-70">Flip guide</div>
          <div className="font-bold">How we make money flipping, step by step</div>
        </button>
        <div className="grid grid-cols-2 rounded-xl bg-black/5 p-1 text-sm font-semibold">
          {(["mine", "all"] as const).map((x) => (
            <button key={x} type="button" onClick={() => setWho(x)} className={`rounded-lg py-1.5 ${who === x ? "bg-white shadow-sm" : "text-black/50"}`}>
              {x === "mine" ? `My jobs (${mine.length})` : `All jobs (${live.length})`}
            </button>
          ))}
        </div>
        <JobGroup title="Today" jobs={todayJobs} empty="Nothing scheduled today." />
        <JobGroup title="Coming up" jobs={upcoming} empty="Nothing booked ahead." />
        {unscheduled.length > 0 && <JobGroup title="Sold, no work day yet" jobs={unscheduled} empty="" />}
        <div className="text-center text-xs text-black/50">
          {done} jobs finished{who === "mine" ? " (yours)" : ""}
        </div>
      </div>
    </div>
  );
}

function JobGroup({ title, jobs, empty }: { title: string; jobs: BoardJob[]; empty: string }) {
  return (
    <div>
      <div className="mb-2 text-sm font-bold">{title}</div>
      {jobs.length === 0 ? (
        <div className="text-xs text-black/50">{empty}</div>
      ) : (
        <div className="space-y-2">
          {jobs.slice(0, 40).map((j) => (
            <Link key={j.id} href={`/jobs/${j.id}`} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
              <div className="text-2xl">🌱</div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{j.customerName || j.name}</div>
                <div className="truncate text-xs text-black/60">
                  {j.jobNumber ? `#${j.jobNumber} · ` : ""}
                  {j.name}
                </div>
                <div className="truncate text-xs text-black/50">{j.address}</div>
              </div>
              <div className="shrink-0 text-right text-[11px] text-black/60">
                <div>{day(j.workStartsOn)}</div>
                <div>{j.status === "in_progress" ? "In progress" : j.assignedToName || "Unassigned"}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Guide({ back }: { back: () => void }) {
  return (
    <Overlay>
      <Head title="Flip guide" back={back} />
      <ol className="space-y-2 p-4">
        {GUIDE.map((s, i) => (
          <li key={i} className="flex gap-3 rounded-2xl bg-white p-3 text-sm shadow-sm">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#84cc16] text-xs font-bold">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
        <li className="p-2 text-xs text-black/60">Slow week for flips? The Jobs tab has the lawn and landscaping work.</li>
      </ol>
    </Overlay>
  );
}

/* ---------- Garage: what we hold, and the trucks ---------- */

function Garage({ items, rigs, save, setAsk, say, draft, open }: { items: FlipItem[]; rigs: Rig[]; save: Save; setAsk: (a: Ask) => void; say: (m: string) => void; draft: (id: string) => void; open: (id: string) => void }) {
  const [view, setView] = useState<"items" | "rides">("items");
  const held = items.filter((i) => i.status === "bought" || i.status === "listed");
  return (
    <div>
      <Head title="Garage" />
      <div className="mx-4 mt-3 grid grid-cols-2 rounded-xl bg-black/5 p-1 text-sm font-semibold">
        {(["items", "rides"] as const).map((x) => (
          <button key={x} type="button" onClick={() => setView(x)} className={`rounded-lg py-1.5 ${view === x ? "bg-white shadow-sm" : "text-black/50"}`}>
            {x === "items" ? `Inventory (${held.length})` : `Trucks (${rigs.length})`}
          </button>
        ))}
      </div>
      {view === "items" ? (
        held.length === 0 ? (
          <Empty title="Nothing in the garage" body="What we buy lives here until it sells: cost, repairs, and where it's listed." />
        ) : (
          <div className="space-y-3 p-4">
            {held.map((i) => (
              <Card key={i.id} className="flex gap-3">
                <Photo item={i} className="h-16 w-16 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{i.title}</div>
                  <div className="text-xs text-black/60">
                    Paid {$(i.boughtPrice)} · repairs {$(i.repairSpent)} · other {$(i.otherCosts)} · resale {$(i.resaleEstimate)}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Btn
                      kind="dark"
                      className="!px-3 !py-1.5"
                      onClick={() =>
                        setAsk({
                          title: "Log money spent",
                          note: "Totals so far, not just today's.",
                          fields: [
                            { key: "repairSpent", label: "Parts and repairs (total)", type: "money", value: String(i.repairSpent || "") },
                            { key: "otherCosts", label: "Gas, fees, other (total)", type: "money", value: String(i.otherCosts || "") },
                            { key: "notes", label: "Notes", type: "textarea", value: i.notes },
                          ],
                          button: "Save",
                          run: async (v) => void ((await save(i.id, v)) && say("Saved.")),
                        })
                      }
                    >
                      Log spend
                    </Btn>
                    {i.status === "listed" ? (
                      <Btn className="!px-3 !py-1.5" onClick={() => open(i.id)}>
                        Listed {$(i.listPrice)}
                      </Btn>
                    ) : (
                      <Btn className="!px-3 !py-1.5" onClick={() => draft(i.id)}>
                        List it
                      </Btn>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : rigs.length === 0 ? (
        <Empty title="No trucks on file" body="Company trucks and trailers from the fleet list show up here." />
      ) : (
        <div className="space-y-2 p-4">
          {rigs.map((r) => (
            <Card key={r.id} className="flex items-center gap-3">
              <div className="text-3xl">{/trailer/i.test(r.kind + r.name) ? "🔗" : /mower/i.test(r.kind + r.name) ? "🚜" : "🛻"}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{r.name}</div>
                <div className="truncate text-xs text-black/60">{[r.detail, r.kind].filter(Boolean).join(" · ")}</div>
              </div>
              <div className="text-xs text-black/60">{r.condition}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Add or edit a deal ---------- */

function EditItem({ item, back, save }: { item?: FlipItem; back: () => void; save: (patch: Record<string, unknown>) => Promise<void> }) {
  const [form, setForm] = useState({
    title: item?.title ?? "",
    category: item?.category ?? "Equipment",
    description: item?.description ?? "",
    sourceUrl: item?.sourceUrl ?? "",
    sellerName: item?.sellerName ?? "",
    location: item?.location ?? "",
    askingPrice: item?.askingPrice?.toString() ?? "",
    resaleEstimate: item?.resaleEstimate?.toString() ?? "",
    repairEstimate: item?.repairEstimate ? String(item.repairEstimate) : "",
    notes: item?.notes ?? "",
  });
  const [photos, setPhotos] = useState<string[]>(item?.photos ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function upload(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    setError(null);
    for (const file of Array.from(files).slice(0, 10 - photos.length)) {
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

  const field = "mt-1 w-full rounded-xl border border-black/10 bg-white px-3 py-2 font-normal";
  return (
    <Overlay>
      <Head title={item ? "Edit deal" : "Add a deal"} back={back} />
      <div className="space-y-3 p-4 text-sm">
        <label className="block font-semibold">
          Photos
          <input type="file" accept="image/*" multiple onChange={(e) => void upload(e.target.files)} className="mt-1 block w-full text-xs" />
        </label>
        {photos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {photos.map((p) => (
              <button key={p} type="button" title="Remove" onClick={() => setPhotos((xs) => xs.filter((x) => x !== p))} className="relative shrink-0">
                <img src={p} alt="" className="h-16 w-16 rounded-lg object-cover" />
                <span className="absolute -right-1 -top-1 rounded-full bg-black px-1 text-[10px] text-white">×</span>
              </button>
            ))}
          </div>
        )}
        <label className="block font-semibold">
          What is it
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
            Where
            <input value={form.location} onChange={set("location")} className={field} placeholder="Bel Air" />
          </label>
        </div>
        <label className="block font-semibold">
          Seller&apos;s listing link
          <input value={form.sourceUrl} onChange={set("sourceUrl")} className={field} placeholder="https://www.facebook.com/marketplace/item/…" />
        </label>
        <label className="block font-semibold">
          Seller
          <input value={form.sellerName} onChange={set("sellerName")} className={field} />
        </label>
        <label className="block font-semibold">
          Description and condition
          <textarea value={form.description} onChange={set("description")} rows={3} className={field} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block font-semibold">
            Asking $
            <input inputMode="numeric" value={form.askingPrice} onChange={set("askingPrice")} className={field} />
          </label>
          <label className="block font-semibold">
            Resells $
            <input inputMode="numeric" value={form.resaleEstimate} onChange={set("resaleEstimate")} className={field} />
          </label>
          <label className="block font-semibold">
            Repairs $
            <input inputMode="numeric" value={form.repairEstimate} onChange={set("repairEstimate")} className={field} />
          </label>
        </div>
        <p className="text-[11px] text-black/50">Resells = what similar ones sold for nearby (check sold listings). Repairs = your best guess to make it sellable.</p>
        <label className="block font-semibold">
          Notes
          <textarea value={form.notes} onChange={set("notes")} rows={2} className={field} />
        </label>
        {error && <div className="rounded-xl bg-red-100 p-3 text-xs text-red-800">{error}</div>}
        <Btn
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await save({ ...form, photos });
            setBusy(false);
          }}
        >
          {busy ? "Working…" : item ? "Save" : "Add to the Market"}
        </Btn>
      </div>
    </Overlay>
  );
}
