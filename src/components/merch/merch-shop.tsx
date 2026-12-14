"use client";

import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { decideMerchDesign, quoteMerch, startMerchCheckout, type MerchQuote } from "@/lib/actions/merch-actions";
import type { DesignDecisions } from "@/lib/data/merch-approvals";
import type { IRON_ON, MerchDesign, MerchItem, MerchLine, VendorMerch } from "@/lib/merch";

/**
 * Pick, price, pay. The price shown is Printful's quote for this exact order,
 * shipping and tax included, plus a $1 order fee, and it is asked for again
 * on the server when the card form opens.
 */
export function MerchShop({
  designs,
  decisions: initialDecisions,
  canApprove,
  items: allItems,
  vendorItems,
  ironOn,
  ready,
  paid,
  focus,
}: {
  designs: MerchDesign[];
  decisions: DesignDecisions;
  canApprove: boolean;
  items: MerchItem[];
  vendorItems: VendorMerch[];
  ironOn: typeof IRON_ON;
  ready: boolean;
  paid: boolean;
  focus: string | null;
}) {
  const [decisions, setDecisions] = useState<DesignDecisions>(initialDecisions);
  // Only approved design ideas can be ordered; the hat has no design and always can.
  const items = allItems.filter((i) => !i.design || decisions[i.design]?.decision === "yes");
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(items.map((i) => [i.id, i.id === focus ? 1 : 0]))
  );
  const [size, setSize] = useState<Record<string, string>>(() =>
    Object.fromEntries(allItems.map((i) => [i.id, i.sizes.length === 1 ? i.sizes[0] : i.sizes.includes("L") ? "L" : i.sizes[0]]))
  );
  const [recipient, setRecipient] = useState({
    name: "",
    address1: "",
    address2: "",
    city: "",
    state_code: "MD",
    zip: "",
    email: "",
  });
  const [quote, setQuote] = useState<MerchQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (focus) document.getElementById(`item-${focus}`)?.scrollIntoView({ block: "start" });
  }, [focus]);

  const lines: MerchLine[] = items
    .filter((i) => (qty[i.id] ?? 0) > 0)
    .map((i) => ({ item: i.id, size: size[i.id], quantity: qty[i.id] }));

  const input = { lines, recipient };
  const changed = () => setQuote(null);

  if (paid) {
    return (
      <Shell>
        <h1 className="text-xl font-semibold">Order paid.</h1>
        <p className="text-sm text-muted-foreground">
          Your receipt is on its way by email. The order goes straight to the print shop, and they ship it to the
          address you entered, usually within a week.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">JS Landscaping merch</h1>
        <p className="text-sm text-muted-foreground">
          The all-over designs below are the ones we can&apos;t make ourselves, so Printful prints and ships them. You
          pay exactly what Printful charges, shipping and tax included, plus a $1 order fee. The simple logo shirts are
          made in-house: their iron-on sheets are at the bottom.
        </p>
      </header>

      {!ready && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          Ordering isn&apos;t switched on yet. It turns on once the Printful account is connected.
        </p>
      )}

      <section className="space-y-3">
        <header className="space-y-1">
          <h2 className="text-xl font-semibold">Design ideas</h2>
          <p className="text-sm text-muted-foreground">
            Ten all-over designs, each with Printful&apos;s photo of the front and back of the tee. Yes puts it in the
            shop below as a tee and a hoodie. Photos load one at a time the first time (Printful is slow), then stay.
          </p>
        </header>
        {designs.map((d) => (
          <DesignCard
            key={d.key}
            design={d}
            decision={decisions[d.key]}
            canApprove={canApprove}
            onDecided={setDecisions}
          />
        ))}
      </section>

      <h2 className="pt-2 text-xl font-semibold">Order</h2>
      {!items.some((i) => i.design) && (
        <p className="text-sm text-muted-foreground">No design approved yet. Approve one above and it shows up here.</p>
      )}
      <div className="space-y-4">
        {items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            quantity={qty[item.id] ?? 0}
            size={size[item.id]}
            onQuantity={(n) => {
              setQty((q) => ({ ...q, [item.id]: Math.max(0, Math.min(50, n)) }));
              changed();
            }}
            onSize={(s) => {
              setSize((z) => ({ ...z, [item.id]: s }));
              changed();
            }}
          />
        ))}
      </div>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-semibold">Ship to</h2>
        <Field label="Name" value={recipient.name} onChange={(v) => (setRecipient({ ...recipient, name: v }), changed())} />
        <Field label="Street" value={recipient.address1} onChange={(v) => (setRecipient({ ...recipient, address1: v }), changed())} />
        <Field label="Apt or unit (optional)" value={recipient.address2} onChange={(v) => (setRecipient({ ...recipient, address2: v }), changed())} />
        <div className="grid grid-cols-[1fr_5rem_7rem] gap-2">
          <Field label="City" value={recipient.city} onChange={(v) => (setRecipient({ ...recipient, city: v }), changed())} />
          <Field label="State" value={recipient.state_code} onChange={(v) => (setRecipient({ ...recipient, state_code: v }), changed())} />
          <Field label="ZIP" value={recipient.zip} onChange={(v) => (setRecipient({ ...recipient, zip: v }), changed())} />
        </div>
        <Field label="Email for the receipt" type="email" value={recipient.email} onChange={(v) => (setRecipient({ ...recipient, email: v }), changed())} />
      </section>

      {quote?.ok && (
        <section className="space-y-1 rounded-lg border bg-muted/40 p-4 text-sm">
          <Row label="Printful (items, printing, shipping, tax)" value={`$${(quote.printfulCents / 100).toFixed(2)}`} />
          <Row label="Order fee" value={`$${(quote.feeCents / 100).toFixed(2)}`} />
          <Row label="Total" value={quote.label} strong />
        </section>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-2">
        {!quote?.ok ? (
          <Button
            size="lg"
            className="flex-1"
            disabled={!ready || pending || lines.length === 0}
            onClick={() =>
              start(async () => {
                setError(null);
                const q = await quoteMerch(input);
                if (!q.ok) setError(q.message);
                setQuote(q);
              })
            }
          >
            {pending ? "Getting the price..." : "Get my price"}
          </Button>
        ) : (
          <Button
            size="lg"
            className="flex-1"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const started = await startMerchCheckout(input);
                if (started.ok) window.location.href = started.url;
                else setError(started.message);
              })
            }
          >
            {pending ? "Opening the card form..." : `Pay ${quote.label} by card`}
          </Button>
        )}
      </div>

      <section className="space-y-3 pt-4">
        <header className="space-y-1">
          <h2 className="text-xl font-semibold">Make in-house: logo shirts</h2>
          <p className="text-sm text-muted-foreground">
            Black hoodie or tee, white chest logo, logo, name and phone on the back. Print these sheets on iron-on
            transfer paper. For dark-fabric paper (black shirts) print the plain sheet as is and trim close to the
            edge. For light-fabric paper use the mirrored sheet, because it is ironed face down.
          </p>
        </header>
        <div className="grid grid-cols-2 gap-2">
          {ironOn.mockups.map((src) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt="In-house logo shirt" className="w-full rounded-md bg-muted object-contain" />
          ))}
        </div>
        {ironOn.sheets.map((sheet) => (
          <div key={sheet.file} className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{sheet.label}</span>
            <Button asChild size="sm">
              <a href={sheet.file} target="_blank" rel="noopener noreferrer" download>
                Sheet (dark-fabric paper)
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={sheet.mirrored} target="_blank" rel="noopener noreferrer" download>
                Mirrored (light-fabric paper)
              </a>
            </Button>
          </div>
        ))}
      </section>

      <section className="space-y-4 pt-4">
        <header className="space-y-1">
          <h2 className="text-xl font-semibold">More designs</h2>
          <p className="text-sm text-muted-foreground">
            Staples and 4imprint don&apos;t take orders from other apps. Open the print file, save it, then upload it on
            their page when you order.
          </p>
        </header>
        {vendorItems.map((v) => (
          <article key={v.id} id={`item-${v.id}`} className="space-y-3 rounded-lg border p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={v.mockup} alt={`${v.name} mockup`} className="w-full rounded-md bg-muted object-contain" />
            <div>
              <h3 className="font-semibold">{v.name}</h3>
              <p className="text-sm text-muted-foreground">{v.detail}</p>
              <p className="text-xs text-muted-foreground">Starter order: {v.starter}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <a href={v.url} target="_blank" rel="noopener noreferrer">
                  Order at {v.vendor}
                </a>
              </Button>
              {v.files.map((f) => (
                <Button key={f.file} asChild size="sm" variant="outline">
                  <a href={f.file} target="_blank" rel="noopener noreferrer" download>
                    Print file: {f.label}
                  </a>
                </Button>
              ))}
            </div>
          </article>
        ))}
      </section>
    </Shell>
  );
}

/**
 * Printful renders only a few mockups a minute, so the cards ask one at a time
 * instead of all at once. Once rendered they are saved and come back instantly.
 */
let queue: Promise<unknown> = Promise.resolve();
function mockupQueue(id: string): Promise<string[]> {
  const next = queue.then(() =>
    fetch(`/merch/mockup?item=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((j: { urls?: string[] }) => j.urls ?? [])
      .catch(() => [] as string[])
  );
  queue = next;
  return next;
}

function DesignCard({
  design,
  decision,
  canApprove,
  onDecided,
}: {
  design: MerchDesign;
  decision?: DesignDecisions[string];
  canApprove: boolean;
  onDecided: (d: DesignDecisions) => void;
}) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [why, setWhy] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    let live = true;
    mockupQueue(`aop-tee-${design.key}`).then((urls) => live && setPhotos(urls));
    return () => {
      live = false;
    };
  }, [design.key]);

  const shown = photos.length >= 2 ? photos.slice(0, 2) : [`/merch/aop/${design.file}-front.jpg`, `/merch/aop/${design.file}-back.jpg`];
  const decide = (d: "yes" | "no") =>
    start(async () => {
      setError(null);
      const r = await decideMerchDesign(design.key, d, why);
      if (r.ok) {
        onDecided(r.decisions);
        setAsking(false);
      } else setError(r.message);
    });

  return (
    <article id={`design-${design.key}`} className="space-y-3 rounded-lg border p-4">
      <div className="grid grid-cols-2 gap-2">
        {shown.map((src, i) => (
          <figure key={src} className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${design.name} ${i ? "back" : "front"}`} className="aspect-square w-full rounded-md bg-muted object-contain" />
            <figcaption className="text-center text-xs text-muted-foreground">{i ? "Back" : "Front"}</figcaption>
          </figure>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {photos.length >= 2 ? "Printful's photo of this exact print on the tee." : "Print file. Printful's photo loads here."}
      </p>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{design.name}</h3>
          <p className="text-sm text-muted-foreground">{design.blurb}</p>
          <p className="pt-1 text-sm">
            <span className="font-medium">Why: </span>
            {design.why}
          </p>
        </div>
        {decision && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
              decision.decision === "yes" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
            }`}
          >
            {decision.decision === "yes" ? "Approved" : "No"}
          </span>
        )}
      </div>
      {decision?.why && <p className="text-xs text-muted-foreground">Why not: {decision.why}</p>}
      {canApprove ? (
        <div className="space-y-2">
          {asking && (
            <Input placeholder="Why not? (optional, helps the next round)" value={why} onChange={(e) => setWhy(e.target.value)} />
          )}
          <div className="flex gap-2">
            <Button className="flex-1" disabled={pending} onClick={() => decide("yes")}>
              Yes, approve
            </Button>
            <Button
              className="flex-1"
              variant="outline"
              disabled={pending}
              onClick={() => (asking ? decide("no") : setAsking(true))}
            >
              {asking ? "Save No" : "No"}
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      ) : (
        !decision && <p className="text-xs text-muted-foreground">Waiting on the owner&apos;s approval.</p>
      )}
    </article>
  );
}

function ItemCard({
  item,
  quantity,
  size,
  onQuantity,
  onSize,
}: {
  item: MerchItem;
  quantity: number;
  size: string;
  onQuantity: (n: number) => void;
  onSize: (s: string) => void;
}) {
  const [photos, setPhotos] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    mockupQueue(item.id).then((urls) => live && setPhotos(urls));
    return () => {
      live = false;
    };
  }, [item.id]);

  const shown = photos.length ? photos.slice(0, 2) : [item.mockup];
  return (
    <article id={`item-${item.id}`} className="space-y-3 rounded-lg border p-4">
      <div className={`grid gap-2 ${shown.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {shown.map((src) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={src} src={src} alt={`${item.name} mockup`} className="aspect-square w-full rounded-md bg-muted object-contain" />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {photos.length ? "Printful's photo mockup of this exact print." : "Drawing of the design. Printful's photo mockup loads here."}
      </p>
      <div>
        <h2 className="font-semibold">{item.name}</h2>
        <p className="text-sm text-muted-foreground">{item.blurb}</p>
        <p className="text-xs text-muted-foreground">{item.productName}</p>
        <p className="flex flex-wrap gap-3 pt-1 text-xs">
          {(item.allOver
            ? [
                { label: "front", file: item.allOver.front },
                { label: "back", file: item.allOver.back },
                { label: "sleeves & hood pattern", file: item.allOver.pattern },
              ]
            : item.prints.map((p) => ({ label: p.placement.replace("embroidery_", ""), file: p.file }))
          ).map((p) => (
            <a key={p.file} href={p.file} target="_blank" rel="noopener noreferrer" download className="underline">
              Print file: {p.label}
            </a>
          ))}
        </p>
      </div>
      <div className="flex items-end gap-3">
        {item.sizes.length > 1 && (
          <div className="space-y-1">
            <Label htmlFor={`size-${item.id}`}>Size</Label>
            <select
              id={`size-${item.id}`}
              className="h-10 rounded-md border bg-background px-2 text-sm"
              value={size}
              onChange={(e) => onSize(e.target.value)}
            >
              {item.sizes.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor={`qty-${item.id}`}>How many</Label>
          <Input
            id={`qty-${item.id}`}
            type="number"
            min={0}
            max={50}
            className="w-24"
            value={quantity}
            onChange={(e) => onQuantity(Number(e.target.value) || 0)}
          />
        </div>
      </div>
    </article>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-xl space-y-5 px-4 py-8">{children}</main>;
}
