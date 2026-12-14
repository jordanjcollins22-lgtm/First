import { env } from "@/lib/env";
import { merchItem, type MerchItem, type MerchLine, type MerchRecipient } from "@/lib/merch";

/**
 * Printful's API (v1): price an order, place it, and draw its mockups.
 *
 * Printful charges the card on file in our Printful account when it places an
 * order, so placing one is spending real money. Only the Stripe webhook does
 * it, after the customer's card has been charged, and each order carries the
 * payment's id as its external_id so a retried webhook can't buy it twice.
 */

const BASE = "https://api.printful.com";

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.printfulApiToken}`,
    "Content-Type": "application/json",
  };
  if (env.printfulStoreId) headers["X-PF-Store-Id"] = env.printfulStoreId;
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as { code?: number; result?: unknown; error?: { message?: string } } | null;
  if (!res.ok || !json || (json.code && json.code >= 400)) {
    const message = json?.error?.message ?? (typeof json?.result === "string" ? json.result : `HTTP ${res.status}`);
    throw new PrintfulError(message, res.status);
  }
  return json.result as T;
}

export class PrintfulError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "PrintfulError";
  }
}

interface CatalogVariant {
  id: number;
  size: string;
  color: string;
  in_stock?: boolean;
}

const variantCache = new Map<number, CatalogVariant[]>();
const productIdCache = new Map<string, number>();

/** The catalog id of an item, looked up by title when we don't hard-code it. */
export async function productIdFor(item: MerchItem): Promise<number> {
  if (item.productId) return item.productId;
  const search = (item.productSearch ?? "").toLowerCase();
  const hit = productIdCache.get(search);
  if (hit) return hit;
  const products = await call<Array<{ id: number; title?: string; model?: string; is_discontinued?: boolean }>>("/products");
  const norm = (t: string) => t.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const match = products.find(
    (p) => !p.is_discontinued && (norm(p.title ?? "").startsWith(search) || norm(p.model ?? "").startsWith(search))
  );
  if (!match) throw new PrintfulError(`Printful has no product called ${item.productSearch}`, 404);
  productIdCache.set(search, match.id);
  return match.id;
}

async function variantsFor(productId: number): Promise<CatalogVariant[]> {
  const hit = variantCache.get(productId);
  if (hit) return hit;
  const result = await call<{ variants: CatalogVariant[] }>(`/products/${productId}`);
  variantCache.set(productId, result.variants);
  return result.variants;
}

/** Printful's variant id for one of our items in a size, found by name so we never hard-code ids. */
export async function variantId(line: Pick<MerchLine, "item" | "size">): Promise<number> {
  const item = merchItem(line.item);
  if (!item) throw new PrintfulError(`unknown item ${line.item}`, 400);
  const variants = await variantsFor(await productIdFor(item));
  const sameColor = item.color
    ? variants.filter((v) => v.color.toLowerCase() === item.color.toLowerCase())
    : variants;
  const match =
    item.sizes.length === 1 ? sameColor[0] : sameColor.find((v) => v.size.toUpperCase() === line.size.toUpperCase());
  if (!match) throw new PrintfulError(`${item.name} in ${item.color} ${line.size} isn't available`, 400);
  return match.id;
}

interface PrintfileInfo {
  available_placements: Record<string, string>;
  printfiles: Array<{ printfile_id: number; width: number; height: number }>;
  variant_printfiles: Array<{ variant_id: number; placements: Record<string, number> }>;
}

const printfileCache = new Map<number, PrintfileInfo>();

async function printfilesFor(productId: number): Promise<PrintfileInfo> {
  const hit = printfileCache.get(productId);
  if (hit) return hit;
  const info = await call<PrintfileInfo>(`/mockup-generator/printfiles/${productId}`);
  printfileCache.set(productId, info);
  return info;
}

/** Scale an image to cover an area, centred, cropped by the print area. */
export function coverPosition(img: { width: number; height: number }, area: { width: number; height: number }) {
  const scale = Math.max(area.width / img.width, area.height / img.height);
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);
  return {
    area_width: area.width,
    area_height: area.height,
    width,
    height,
    top: Math.round((area.height - height) / 2),
    left: Math.round((area.width - width) / 2),
  };
}

/** Scale an image to fit inside an area, centred, nothing cropped. */
export function containPosition(img: { width: number; height: number }, area: { width: number; height: number }) {
  const scale = Math.min(area.width / img.width, area.height / img.height);
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);
  return {
    area_width: area.width,
    area_height: area.height,
    width,
    height,
    top: Math.round((area.height - height) / 2),
    left: Math.round((area.width - width) / 2),
  };
}

/**
 * Every panel of an all-over print gets a file: the composed front and back
 * art where the placement is the front or back, the pattern everywhere else
 * (sleeves, hood, pocket, cuffs). Placements and their sizes come from
 * Printful, so a product that adds a panel is still fully covered.
 */
/** The body panels that carry the chest logo and the back text; sleeves, hood, cuffs and pockets get the pattern. */
export const isFrontPanel = (placement: string) => (/front/i.test(placement) || /^default$/i.test(placement)) && !/sleeve|hood|pocket|cuff|waist|collar|neck/i.test(placement);
export const isBackPanel = (placement: string) => /back/i.test(placement) && !/sleeve|hood|pocket|cuff|waist|collar|neck/i.test(placement);

/** Placement names Printful offers for an item (for checking which panel is which). */
export async function placementsFor(itemId: string): Promise<string[]> {
  const item = merchItem(itemId);
  if (!item) return [];
  return Object.keys((await printfilesFor(await productIdFor(item))).available_placements);
}

async function allOverFiles(item: MerchItem, variantIdValue: number, baseUrl: string) {
  const aop = item.allOver!;
  const info = await printfilesFor(await productIdFor(item));
  const forVariant = info.variant_printfiles.find((v) => v.variant_id === variantIdValue) ?? info.variant_printfiles[0];
  const sizes = new Map(info.printfiles.map((f) => [f.printfile_id, f]));
  return Object.keys(info.available_placements)
    .filter((placement) => !/label|mockup/i.test(placement))
    .map((placement) => {
      const file = isFrontPanel(placement) ? aop.front : isBackPanel(placement) ? aop.back : aop.pattern;
      const pf =
        sizes.get(forVariant?.placements?.[placement] ?? -1) ??
        sizes.get(info.variant_printfiles.map((v) => v.placements?.[placement]).find((x) => x !== undefined) ?? -1) ??
        info.printfiles[0];
      return {
        type: placement,
        url: new URL(file, baseUrl).toString(),
        position: { ...coverPosition(aop, pf), limit_to_print_area: true },
      };
    });
}

function printFiles(itemId: MerchLine["item"], baseUrl: string) {
  const item = merchItem(itemId)!;
  return item.prints.map((p) => ({
    type: p.placement,
    url: new URL(p.file, baseUrl).toString(),
    ...(p.position ? { position: { ...p.position, limit_to_print_area: true } } : {}),
  }));
}

async function orderItems(lines: MerchLine[], baseUrl: string) {
  return Promise.all(
    lines.map(async (l) => {
      const item = merchItem(l.item)!;
      const id = await variantId(l);
      return {
        variant_id: id,
        quantity: l.quantity,
        files: item.allOver ? await allOverFiles(item, id, baseUrl) : printFiles(l.item, baseUrl),
      };
    })
  );
}

function toRecipient(r: MerchRecipient) {
  return {
    name: r.name,
    address1: r.address1,
    address2: r.address2,
    city: r.city,
    state_code: r.state_code,
    country_code: "US",
    zip: r.zip,
    email: r.email,
    phone: r.phone,
  };
}

export interface PrintfulCosts {
  subtotal: string;
  shipping: string;
  tax: string;
  digitization?: string;
  total: string;
}

/** What Printful will charge us for exactly this order, shipping and tax included. */
export async function estimateCosts(lines: MerchLine[], recipient: MerchRecipient, baseUrl: string): Promise<PrintfulCosts> {
  const result = await call<{ costs: PrintfulCosts }>("/orders/estimate-costs", {
    method: "POST",
    body: { recipient: toRecipient(recipient), items: await orderItems(lines, baseUrl) },
  });
  return result.costs;
}

/**
 * Place and confirm the order, which makes Printful charge our card and start
 * printing. A second call with the same externalId is refused by Printful,
 * which is what makes a retried webhook safe.
 */
export async function placeOrder(input: {
  externalId: string;
  lines: MerchLine[];
  recipient: MerchRecipient;
  baseUrl: string;
}): Promise<{ id: number; status: string }> {
  return call<{ id: number; status: string }>("/orders?confirm=true", {
    method: "POST",
    body: {
      external_id: input.externalId,
      recipient: toRecipient(input.recipient),
      items: await orderItems(input.lines, input.baseUrl),
    },
  });
}

/** Printful's own photo-real mockup of one item, front and back. Takes a few seconds. */
export async function generateMockups(itemId: MerchLine["item"], baseUrl: string): Promise<string[]> {
  const item = merchItem(itemId);
  if (!item) return [];
  const id = await variantId({ item: item.id, size: item.sizes[item.sizes.length > 1 ? 2 : 0] });
  const files = item.allOver
    ? (await allOverFiles(item, id, baseUrl)).map((f) => ({
        placement: f.type,
        image_url: f.url,
        ...("position" in f && f.position ? { position: f.position } : {}),
      }))
    : await (async () => {
        const info = await printfilesFor(await productIdFor(item));
        const forVariant = info.variant_printfiles.find((v) => v.variant_id === id) ?? info.variant_printfiles[0];
        const sizes = new Map(info.printfiles.map((f) => [f.printfile_id, f]));
        return item.prints.map((p) => {
          const pf = sizes.get(forVariant?.placements?.[p.placement] ?? -1) ?? info.printfiles[0];
          return {
            placement: p.placement,
            image_url: new URL(p.file, baseUrl).toString(),
            // The mockup generator always wants a position; a square file
            // fits the area when we gave it none.
            position: p.position ?? containPosition({ width: 1000, height: 1000 }, pf),
          };
        });
      })();
  const task = await call<{ task_key: string }>(`/mockup-generator/create-task/${await productIdFor(item)}`, {
    method: "POST",
    body: { variant_ids: [id], format: "jpg", files },
  });
  for (let i = 0; i < 22; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const done = await call<{ status: string; mockups?: Array<{ mockup_url: string }>; error?: string }>(
      `/mockup-generator/task?task_key=${encodeURIComponent(task.task_key)}`
    );
    if (done.status === "completed") return (done.mockups ?? []).map((m) => m.mockup_url);
    if (done.status === "failed") throw new PrintfulError(done.error ?? "mockup failed", 502);
  }
  throw new PrintfulError("mockup timed out", 504);
}
