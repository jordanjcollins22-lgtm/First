import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { refuseInDemo } from "@/lib/demo-mode";

/**
 * The GoHighLevel API, the little of it we use.
 *
 * A private integration token from the sub-account's settings, the
 * sub-account (location) id, and the calendar evaluations go on. Every
 * call is one request with the version header the v2 API insists on.
 */
const BASE = "https://services.leadconnectorhq.com";
const VERSION = "2021-04-15";

export const isGhlConfigured = Boolean(env.ghlApiKey && env.ghlLocationId && env.ghlCalendarId);

async function call<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, version: string = VERSION): Promise<T> {
  // A demo reads HighLevel and changes nothing there (lib/demo-guard.ts).
  if (method !== "GET") await refuseInDemo();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.ghlApiKey}`,
      Version: version,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    log.warn("ghl.api.failed", { method, path, status: response.status, body: text.slice(0, 300) });
    throw new Error(`GoHighLevel ${method} ${path} returned ${response.status}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export interface GhlContactInput {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  address: string | null;
}

/** Finds or creates the contact by email or phone, and returns its id. */
export async function upsertContact(input: GhlContactInput): Promise<string> {
  const result = await call<{ contact?: { id?: string } }>("POST", "/contacts/upsert", {
    locationId: env.ghlLocationId,
    firstName: input.firstName,
    lastName: input.lastName || undefined,
    email: input.email || undefined,
    phone: input.phone || undefined,
    address1: input.address || undefined,
    source: "JS Landscaping app",
  });
  const id = result.contact?.id;
  if (!id) throw new Error("GoHighLevel did not return a contact id.");
  return id;
}

export interface GhlAppointmentInput {
  contactId: string;
  title: string;
  startTime: string;
  endTime: string;
  address: string | null;
  /** The GoHighLevel user the appointment is under. Its calendar refuses one without. */
  assignedUserId?: string | null;
}

export async function createAppointment(input: GhlAppointmentInput): Promise<string> {
  const result = await call<{ id?: string }>("POST", "/calendars/events/appointments", {
    calendarId: env.ghlCalendarId,
    locationId: env.ghlLocationId,
    contactId: input.contactId,
    title: input.title,
    startTime: input.startTime,
    endTime: input.endTime,
    address: input.address || undefined,
    assignedUserId: input.assignedUserId || undefined,
    appointmentStatus: "confirmed",
    // The app has already checked the evaluator is free; the GoHighLevel
    // calendar's own availability rules must not refuse what we booked.
    ignoreFreeSlotValidation: true,
    ignoreDateRange: true,
  });
  if (!result.id) throw new Error("GoHighLevel did not return an appointment id.");
  return result.id;
}

export async function updateAppointment(
  id: string,
  patch: {
    title?: string;
    startTime?: string;
    endTime?: string;
    appointmentStatus?: "confirmed" | "cancelled";
    /** Hands the appointment to another GoHighLevel user. */
    assignedUserId?: string;
  }
): Promise<void> {
  await call("PUT", `/calendars/events/appointments/${encodeURIComponent(id)}`, {
    ...patch,
    ...(patch.startTime ? { ignoreFreeSlotValidation: true, ignoreDateRange: true } : {}),
  });
}

export interface GhlCalendarEvent {
  id: string;
  contactId: string | null;
  startTime: string;
  endTime: string | null;
  appointmentStatus: string;
  title: string | null;
  address: string | null;
}

/** Every appointment on the evaluation calendar between two instants. */
export async function listAppointments(startsAfter: Date, endsBefore: Date): Promise<GhlCalendarEvent[]> {
  const query = new URLSearchParams({
    locationId: env.ghlLocationId,
    calendarId: env.ghlCalendarId,
    startTime: String(startsAfter.getTime()),
    endTime: String(endsBefore.getTime()),
  });
  const result = await call<{ events?: Record<string, unknown>[] }>("GET", `/calendars/events?${query.toString()}`);
  return (result.events ?? []).map((e) => ({
    id: String(e.id ?? ""),
    contactId: (e.contactId as string) ?? null,
    startTime: String(e.startTime ?? ""),
    endTime: (e.endTime as string) ?? null,
    appointmentStatus: String(e.appointmentStatus ?? e.status ?? ""),
    title: (e.title as string) ?? null,
    address: (e.address as string) ?? null,
  })).filter((e) => e.id && e.startTime);
}

export interface GhlUser {
  id: string;
  email: string | null;
  name: string | null;
}

/** The team as GoHighLevel knows it, so an evaluator can be matched by email. */
export async function listUsers(): Promise<GhlUser[]> {
  const query = new URLSearchParams({ locationId: env.ghlLocationId });
  const result = await call<{ users?: Record<string, unknown>[] }>("GET", `/users/?${query.toString()}`);
  return (result.users ?? [])
    .map((u) => ({
      id: String(u.id ?? ""),
      email: typeof u.email === "string" ? u.email : null,
      name: (u.name as string) ?? [u.firstName, u.lastName].filter(Boolean).join(" ") ?? null,
    }))
    .filter((u) => u.id);
}

/**
 * A text to a contact, from the number GoHighLevel holds for us.
 *
 * The same conversation the office sees in GoHighLevel, so a reply typed in
 * either place lands in one thread there and, through the webhook, here.
 */
export async function sendSmsMessage(contactId: string, message: string, attachments?: string[]): Promise<string | null> {
  const result = await call<{ messageId?: string; conversationId?: string }>("POST", "/conversations/messages", {
    type: "SMS",
    contactId,
    message,
    ...(attachments?.length ? { attachments } : {}),
  });
  return result.messageId ?? null;
}

/**
 * An email in the contact's HighLevel conversation, from the location's
 * default sender, so the reply lands in the same thread as their texts.
 */
export async function sendEmailMessage(contactId: string, subject: string, text: string): Promise<string | null> {
  const html = text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>")}</p>`)
    .join("");
  const result = await call<{ messageId?: string; emailMessageId?: string }>("POST", "/conversations/messages", {
    type: "Email",
    contactId,
    subject,
    message: text,
    html,
  });
  return result.emailMessageId ?? result.messageId ?? null;
}

/** Finds or creates a lead's contact with its tags and source, and returns its id. */
export async function upsertLeadContact(input: {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  address1: string | null;
  city: string | null;
  postalCode: string | null;
  source: string;
  tags: string[];
}): Promise<string> {
  const result = await call<{ contact?: { id?: string } }>("POST", "/contacts/upsert", {
    locationId: env.ghlLocationId,
    firstName: input.firstName || undefined,
    lastName: input.lastName || undefined,
    email: input.email || undefined,
    phone: input.phone || undefined,
    address1: input.address1 || undefined,
    city: input.city || undefined,
    state: "MD",
    postalCode: input.postalCode || undefined,
    source: input.source,
  });
  const id = result.contact?.id;
  if (!id) throw new Error("GoHighLevel did not return a contact id.");
  // Added, not set: an upsert's tags would replace an existing client's.
  if (input.tags.length) await addContactTags(id, input.tags);
  return id;
}

export interface GhlContact {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
}

export async function getContact(id: string): Promise<GhlContact | null> {
  try {
    const result = await call<{ contact?: Record<string, unknown> }>("GET", `/contacts/${encodeURIComponent(id)}`);
    const c = result.contact;
    if (!c) return null;
    const parts = [c.address1, c.city, c.state, c.postalCode].filter((v) => typeof v === "string" && v.trim()) as string[];
    return {
      id: String(c.id ?? id),
      firstName: (c.firstName as string) ?? null,
      lastName: (c.lastName as string) ?? null,
      name: (c.name as string) ?? (c.contactName as string) ?? null,
      email: (c.email as string) ?? null,
      phone: (c.phone as string) ?? null,
      address: parts.length > 0 ? parts.join(", ") : null,
    };
  } catch {
    return null;
  }
}

/**
 * The location's conversations, most recently active first. Read by the
 * every-minute message sweep (api/cron/ghl-inbox-sweep).
 */
export async function searchRecentConversations(limit = 50): Promise<unknown[]> {
  const query = new URLSearchParams({
    locationId: env.ghlLocationId,
    sortBy: "last_message_date",
    sort: "desc",
    limit: String(limit),
  });
  const result = await call<{ conversations?: unknown[] }>("GET", `/conversations/search?${query.toString()}`);
  return result.conversations ?? [];
}

/** One conversation's latest messages, as GoHighLevel returns them. */
export async function getConversationMessages(conversationId: string, limit = 20): Promise<unknown> {
  const query = new URLSearchParams({ limit: String(limit) });
  return call<unknown>("GET", `/conversations/${encodeURIComponent(conversationId)}/messages?${query.toString()}`);
}

/** A contact as GoHighLevel returns it, every field, for reading a new lead. */
export async function getContactRaw(id: string): Promise<Record<string, unknown> | null> {
  const result = await call<{ contact?: Record<string, unknown> }>("GET", `/contacts/${encodeURIComponent(id)}`);
  return result.contact ?? null;
}

let customFieldNames: Map<string, string> | null = null;

/** The location's custom fields, id to name, so a form's answers read as questions. */
export async function customFieldNameMap(): Promise<Map<string, string>> {
  if (customFieldNames) return customFieldNames;
  const result = await call<{ customFields?: { id?: string; name?: string }[] }>(
    "GET",
    `/locations/${encodeURIComponent(env.ghlLocationId)}/customFields`
  );
  customFieldNames = new Map((result.customFields ?? []).filter((f) => f.id && f.name).map((f) => [f.id!, f.name!]));
  return customFieldNames;
}

/** The contact's conversation id, when they have one. */
export async function conversationIdForContact(contactId: string): Promise<string | null> {
  const query = new URLSearchParams({ locationId: env.ghlLocationId, contactId, limit: "1" });
  const result = await call<{ conversations?: { id?: string }[] }>("GET", `/conversations/search?${query.toString()}`);
  return result.conversations?.[0]?.id ?? null;
}

export async function addContactTags(contactId: string, tags: string[]): Promise<void> {
  await call("POST", `/contacts/${encodeURIComponent(contactId)}/tags`, { tags });
}

export async function removeContactTags(contactId: string, tags: string[]): Promise<void> {
  await call("DELETE", `/contacts/${encodeURIComponent(contactId)}/tags`, { tags });
}

/** The contact with this phone number, if HighLevel has one. */
export async function contactIdByPhone(phone: string): Promise<string | null> {
  const query = new URLSearchParams({ locationId: env.ghlLocationId, number: phone });
  const result = await call<{ contact?: { id?: string } | null }>("GET", `/contacts/search/duplicate?${query.toString()}`);
  return result.contact?.id ?? null;
}

/** Every contact carrying this tag (up to 500). */
export async function contactIdsWithTag(tag: string): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const result = await call<{ contacts?: { id?: string }[]; total?: number }>("POST", "/contacts/search", {
      locationId: env.ghlLocationId,
      page,
      pageLimit: 100,
      filters: [{ field: "tags", operator: "contains", value: tag }],
    });
    const batch = (result.contacts ?? []).map((c) => c.id).filter((id): id is string => Boolean(id));
    ids.push(...batch);
    if (batch.length < 100) break;
  }
  return ids;
}

/** Cancels a text or email that is scheduled and hasn't gone out. */
export async function cancelScheduledMessage(messageId: string, kind: "sms" | "email"): Promise<void> {
  const path =
    kind === "email"
      ? `/conversations/messages/email/${encodeURIComponent(messageId)}/schedule`
      : `/conversations/messages/${encodeURIComponent(messageId)}/schedule`;
  await call("DELETE", path);
}

/** Takes a contact out of a workflow (stops its remaining steps for them). */
export async function removeContactFromWorkflow(contactId: string, workflowId: string): Promise<void> {
  await call("DELETE", `/contacts/${encodeURIComponent(contactId)}/workflow/${encodeURIComponent(workflowId)}`);
}

/** A lead in a HighLevel pipeline (an "opportunity"), with its contact. */
export interface GhlOpportunity {
  id: string;
  name: string;
  status: string;
  stageId: string | null;
  source: string | null;
  createdAt: string;
  contactId: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
}

const OPPORTUNITIES_VERSION = "2021-07-28";

/**
 * Every opportunity in the location with this status ("open" by default),
 * newest first, a page of 100 at a time, up to `max`.
 */
export async function listOpportunities(status = "open", max = 1000): Promise<GhlOpportunity[]> {
  const out: GhlOpportunity[] = [];
  let after: { startAfter: string; startAfterId: string } | null = null;
  // The documented name is location_id; some accounts only take locationId.
  let locKey = "location_id";
  while (out.length < max) {
    const query = new URLSearchParams({ [locKey]: env.ghlLocationId, limit: "100", status });
    if (after) {
      query.set("startAfter", after.startAfter);
      query.set("startAfterId", after.startAfterId);
    }
    let page: { opportunities?: Record<string, unknown>[]; meta?: { startAfter?: number | string; startAfterId?: string } };
    try {
      page = await call("GET", `/opportunities/search?${query.toString()}`, undefined, OPPORTUNITIES_VERSION);
    } catch (err) {
      if (locKey === "location_id" && out.length === 0 && /returned 422/.test(String(err))) {
        locKey = "locationId";
        continue;
      }
      throw err;
    }
    const rows = page.opportunities ?? [];
    for (const o of rows) {
      const c = (o.contact as Record<string, unknown> | undefined) ?? {};
      out.push({
        id: String(o.id ?? ""),
        name: String(o.name ?? ""),
        status: String(o.status ?? ""),
        stageId: (o.pipelineStageId as string) ?? null,
        source: (o.source as string) || null,
        createdAt: String(o.createdAt ?? ""),
        contactId: (o.contactId as string) ?? (c.id as string) ?? null,
        contactName: (c.name as string) ?? null,
        email: (c.email as string) ?? null,
        phone: (c.phone as string) ?? null,
      });
    }
    const next = page.meta;
    if (rows.length < 100 || !next?.startAfterId || next.startAfter == null) break;
    after = { startAfter: String(next.startAfter), startAfterId: next.startAfterId };
  }
  return out.filter((o) => o.id);
}

/** Pipeline stage names by stage id, e.g. "Booked", "Estimate sent". */
export async function pipelineStageNames(): Promise<Map<string, string>> {
  const query = new URLSearchParams({ locationId: env.ghlLocationId });
  const result = await call<{ pipelines?: { stages?: { id?: string; name?: string }[] }[] }>(
    "GET",
    `/opportunities/pipelines?${query.toString()}`,
    undefined,
    OPPORTUNITIES_VERSION
  );
  const map = new Map<string, string>();
  for (const p of result.pipelines ?? []) for (const s of p.stages ?? []) if (s.id && s.name) map.set(s.id, s.name);
  return map;
}

/**
 * A recorded call's transcript (sentences with the speaker's channel), or
 * null when the call has none (not answered, not recorded, still processing).
 */
export async function getCallTranscription(messageId: string): Promise<unknown | null> {
  try {
    return await call<unknown>("GET", `/conversations/locations/${encodeURIComponent(env.ghlLocationId)}/messages/${encodeURIComponent(messageId)}/transcription`);
  } catch {
    return null;
  }
}
