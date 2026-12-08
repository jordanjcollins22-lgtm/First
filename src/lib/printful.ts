import { env } from "@/lib/env";
import { merchItem, type MerchLine, type MerchRecipient } from "@/lib/merch";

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
  const variants = await variantsFor(item.productId);
  const sameColor = variants.filter((v) => v.color.toLowerCase() === item.color.toLowerCase());
  const match =
    item.sizes.length === 1 ? sameColor[0] : sameColor.find((v) => v.size.toUpperCase() === line.size.toUpperCase());
  if (!match) throw new PrintfulError(`${item.name} in ${item.color} ${line.size} isn't available`, 400);
  return match.id;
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
    lines.map(async (l) => ({
      variant_id: await variantId(l),
      quantity: l.quantity,
      files: printFiles(l.item, baseUrl),
    }))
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
  const task = await call<{ task_key: string }>(`/mockup-generator/create-task/${item.productId}`, {
    method: "POST",
    body: {
      variant_ids: [id],
      format: "jpg",
      files: item.prints.map((p) => ({
        placement: p.placement,
        image_url: new URL(p.file, baseUrl).toString(),
        ...(p.position ? { position: p.position } : {}),
      })),
    },
  });
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const done = await call<{ status: string; mockups?: Array<{ mockup_url: string }>; error?: string }>(
      `/mockup-generator/task?task_key=${encodeURIComponent(task.task_key)}`
    );
    if (done.status === "completed") return (done.mockups ?? []).map((m) => m.mockup_url);
    if (done.status === "failed") throw new PrintfulError(done.error ?? "mockup failed", 502);
  }
  throw new PrintfulError("mockup timed out", 504);
}
