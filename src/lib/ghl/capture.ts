import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { log, maskPhone } from "@/lib/log";
import { last10Digits } from "@/lib/sms";
import { notifyJobTeam, notifyTeamMember } from "@/lib/notifications";
import { inboundIntent } from "@/lib/client-consent";
import { recordConsent } from "@/lib/data/client-messaging";
import type { InboundMessage } from "@/lib/ghl/inbox";
import { isNegativeReply, readApproverReply } from "@/lib/lead-quote";
import { handleApproverText, handleNegativeReply, quoteLead } from "@/lib/data/lead-quote";
import { ticketPersonKey } from "@/lib/message-tickets";
import { handleAdLeadReply } from "@/lib/data/ad-lead-autopilot";

/**
 * Keeps one inbound GoHighLevel message, files it where the team works,
 * and tells the right person. Safe to call twice for the same message:
 * the row is claimed on GoHighLevel's message id first, and only the call
 * that made the row files and announces it.
 *
 * Nothing is thrown away any more. The old webhook dropped a text from a
 * number with no client (a new lead) and a client with no job yet; both
 * now land in ghl_inbound_messages and reach the account manager.
 */

// ghl_inbound_messages is newer than the generated types.
type Db = SupabaseClient;

export const JS_ORG_ID = "00000000-0000-0000-0000-000000000001";

export interface CaptureResult {
  stored: boolean;
  duplicate: boolean;
  customerId: string | null;
  jobId: string | null;
  alerted: number;
}

function fallbackKey(m: InboundMessage): string {
  // A body with no message id (a hand-built webhook) still needs a key that
  // a retry of the same message reproduces.
  const who = m.contactId ?? m.phone ?? m.email ?? "unknown";
  const minute = m.receivedAt.slice(0, 16);
  let hash = 0;
  for (const ch of m.body) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return `nokey:${who}:${minute}:${(hash >>> 0).toString(36)}`;
}

async function findCustomer(admin: Db, organizationId: string, m: InboundMessage) {
  if (m.contactId) {
    const { data } = await admin
      .from("customers")
      .select("id, name, phone, account_manager_id, organization_id")
      .eq("organization_id", organizationId)
      .eq("ghl_contact_id", m.contactId)
      .limit(1);
    if (data?.[0]) return data[0];
  }
  if (m.phone) {
    const digits = last10Digits(m.phone);
    if (digits.length === 10) {
      const { data } = await admin
        .from("customers")
        .select("id, name, phone, account_manager_id, organization_id")
        .eq("organization_id", organizationId)
        .ilike("phone", `%${digits.slice(-4)}%`);
      const hit = (data ?? []).find((c) => c.phone && last10Digits(c.phone) === digits);
      if (hit) return hit;
    }
  }
  if (m.email) {
    const { data } = await admin
      .from("customers")
      .select("id, name, phone, account_manager_id, organization_id")
      .eq("organization_id", organizationId)
      .ilike("email", m.email)
      .limit(1);
    if (data?.[0]) return data[0];
  }
  return null;
}

async function latestJobFor(admin: Db, customerId: string): Promise<string | null> {
  const { data: properties } = await admin.from("properties").select("id").eq("customer_id", customerId);
  const ids = (properties ?? []).map((p: { id: string }) => p.id);
  if (ids.length === 0) return null;
  const { data: jobs } = await admin
    .from("jobs")
    .select("id")
    .in("property_id", ids)
    .order("created_at", { ascending: false })
    .limit(1);
  return (jobs?.[0] as { id: string } | undefined)?.id ?? null;
}

async function isTeamMember(admin: Db, organizationId: string, m: InboundMessage): Promise<boolean> {
  const digits = m.phone ? last10Digits(m.phone) : "";
  if (digits.length !== 10 && !m.email) return false;
  const { data } = await admin.from("profiles").select("phone, email").eq("organization_id", organizationId);
  return ((data ?? []) as { phone: string | null; email: string | null }[]).some(
    (p) =>
      (digits.length === 10 && p.phone && last10Digits(p.phone) === digits) ||
      (m.channel === "Email" && m.email && p.email && p.email.toLowerCase() === m.email.toLowerCase())
  );
}

/** Account managers, else admins: who hears about a message with no job. */
async function frontDesk(admin: Db, organizationId: string): Promise<string[]> {
  const { data } = await admin
    .from("profile_roles")
    .select("profile_id, role_name, profile:profiles!inner(organization_id)")
    .in("role_name", ["account manager", "account_manager", "admin", "owner"])
    .eq("profile.organization_id", organizationId);
  const rows = (data ?? []) as { profile_id: string; role_name: string }[];
  const managers = rows.filter((r) => r.role_name.replace("_", " ") === "account manager").map((r) => r.profile_id);
  const pick = managers.length > 0 ? managers : rows.map((r) => r.profile_id);
  return Array.from(new Set(pick));
}

/** Whether this person was already announced lately, or has a lead price waiting. */
async function recentlyAnnounced(admin: Db, organizationId: string, m: InboundMessage, rowId: string): Promise<boolean> {
  const since = new Date(Date.now() - ANNOUNCE_QUIET_MINUTES * 60_000).toISOString();
  const who = m.contactId ? ["contact_id", m.contactId] : m.phone ? ["phone", m.phone] : null;
  if (!who) return false;
  const { data: earlier } = await admin
    .from("ghl_inbound_messages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq(who[0], who[1])
    .neq("id", rowId)
    .gte("alerted_at", since)
    .limit(1);
  if (earlier?.length) return true;
  if (!m.contactId) return false;
  const { data: quotes } = await admin
    .from("lead_quotes")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("ghl_contact_id", m.contactId)
    .eq("status", "pending")
    .limit(1);
  return Boolean(quotes?.length);
}

async function openOrJoinTicket(admin: Db, organizationId: string, m: InboundMessage, customerId: string | null): Promise<string | null> {
  const personKey = ticketPersonKey(m);
  if (!personKey) return null;
  const { data, error } = await admin.rpc("touch_message_ticket", {
    p_org: organizationId,
    p_person_key: personKey,
    p_contact_id: m.contactId ?? null,
    p_phone: m.phone ?? null,
    p_email: m.email ?? null,
    p_name: m.name ?? null,
    p_customer_id: customerId,
    p_body: m.body,
    p_channel: m.channel,
    p_at: m.receivedAt,
  });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** A person writing several texts in a row is announced once in this long. */
const ANNOUNCE_QUIET_MINUTES = 60;

export async function captureInbound(
  message: InboundMessage,
  via: "webhook" | "sweep",
  options: { organizationId?: string; raw?: unknown } = {}
): Promise<CaptureResult> {
  const admin = createAdminClient() as unknown as Db;
  const organizationId = options.organizationId ?? JS_ORG_ID;
  const key = message.ghlMessageId ?? fallbackKey(message);

  if (await isTeamMember(admin, organizationId, message)) {
    // Jace or Jordan texting the business line (drafts, notes to self) is
    // not a client message. The one exception: "YES 4821" / "NO 4821" is
    // their answer to a lead's price (lib/data/lead-quote.ts). Claimed on
    // the message id first, because the sweep sees it again every minute.
    const fresh = Date.now() - new Date(message.receivedAt).getTime() < 30 * 60_000;
    if (message.channel === "SMS" && fresh && readApproverReply(message.body)) {
      const { data: claimedAnswer } = await admin
        .from("ghl_inbound_messages")
        .upsert(
          {
            organization_id: organizationId,
            ghl_message_id: key,
            conversation_id: message.conversationId,
            contact_id: message.contactId,
            phone: message.phone,
            contact_name: message.name,
            channel: message.channel,
            body: message.body,
            received_at: message.receivedAt,
            captured_via: via,
            handled_at: new Date().toISOString(),
          },
          { onConflict: "ghl_message_id", ignoreDuplicates: true }
        )
        .select("id");
      if (claimedAnswer?.length) {
        await handleApproverText(message.body, message.name ?? "team member", organizationId).catch((error) =>
          log.error("lead-quote.answer-failed", error)
        );
      }
    }
    return { stored: false, duplicate: false, customerId: null, jobId: null, alerted: 0 };
  }

  const customer = await findCustomer(admin, organizationId, message);

  const { data: claimed, error: claimError } = await admin
    .from("ghl_inbound_messages")
    .upsert(
      {
        organization_id: organizationId,
        ghl_message_id: key,
        conversation_id: message.conversationId,
        contact_id: message.contactId,
        phone: message.phone,
        email: message.email,
        contact_name: message.name,
        channel: message.channel,
        body: message.body,
        received_at: message.receivedAt,
        captured_via: via,
        customer_id: customer?.id ?? null,
        raw: options.raw ?? null,
      },
      { onConflict: "ghl_message_id", ignoreDuplicates: true }
    )
    .select("id");
  if (claimError) {
    log.error("ghl.capture.failed", claimError, { via });
    throw new Error(`Could not save the HighLevel message: ${claimError.message}`);
  }
  const rowId = (claimed?.[0] as { id: string } | undefined)?.id;
  if (!rowId) return { stored: false, duplicate: true, customerId: customer?.id ?? null, jobId: null, alerted: 0 };

  // A ticket for this person (Jordan, Nov 28): opened on their first
  // message, and every later message joins it until someone closes it.
  // Never allowed to stop the message being filed and announced.
  const ticketId = await openOrJoinTicket(admin, organizationId, message, customer?.id ?? null).catch((error) => {
    log.error("ticket.touch-failed", error);
    return null;
  });

  const who = message.name || customer?.name || (message.phone ? maskPhone(message.phone) : null) || "Someone";
  const intent = inboundIntent(message.body);

  if (customer && message.channel === "SMS" && (intent === "stop" || intent === "start")) {
    await recordConsent({
      organizationId,
      customerId: customer.id,
      channel: "sms",
      state: intent === "stop" ? "revoked" : "granted",
      source: "reply",
      evidence: `Replied "${message.body.slice(0, 60)}" via GoHighLevel on ${message.receivedAt}`,
    }).catch(() => {});
  }

  const jobId = customer ? await latestJobFor(admin, customer.id) : null;
  let jobMessageId: string | null = null;
  if (jobId) {
    const { data: saved } = await admin
      .from("job_messages")
      .insert({
        job_id: jobId,
        organization_id: organizationId,
        channel: "external",
        author_type: "client",
        author_name: who,
        body: intent === "message" ? message.body : `${message.body} (handled automatically: ${intent})`,
        sent_via: message.channel === "Email" ? "email" : "sms",
      })
      .select("id")
      .maybeSingle();
    jobMessageId = (saved as { id: string } | null)?.id ?? null;
  }

  const where = message.channel === "SMS" ? "texted" : `wrote on ${message.channel.replace("_", " ")}`;
  const alertText = `${who} ${where}: ${message.body.slice(0, 140)}${customer ? "" : " (new number, not a client yet)"}`;
  let alerted = 0;
  // One alert per person, not one per message (Jordan, Nov 28): nothing
  // when this person was announced in the last hour, or has a lead price
  // waiting on Jace (he already has their text).
  const quiet = await recentlyAnnounced(admin, organizationId, message, rowId);
  if (quiet) {
    // Saved and filed as usual, just not announced again.
  } else if (jobId) {
    await notifyJobTeam(jobId, "client_messages", alertText, { dedupeKey: `ghl:${rowId}` }).catch(() => {});
    alerted = 1;
  } else {
    const people = customer?.account_manager_id ? [customer.account_manager_id] : await frontDesk(admin, organizationId);
    const sent = await Promise.all(
      people.map((id) =>
        notifyTeamMember(id, "client_messages", alertText, { dedupeKey: `ghl:${rowId}`, overridesKindPreference: true }).catch(() => false)
      )
    );
    alerted = sent.filter(Boolean).length;
  }

  await admin
    .from("ghl_inbound_messages")
    .update({
      job_id: jobId,
      job_message_id: jobMessageId,
      // Only when a ticket was made, so this still works before the tickets SQL is run.
      ...(ticketId ? { ticket_id: ticketId } : {}),
      alerted_at: quiet ? null : new Date().toISOString(),
    })
    .eq("id", rowId);

  // A new lead writing in, a client asking for new work, or a lead with a
  // price waiting writing again (a photo, the address): price it, or price
  // it again, for the account manager's Yes or No. After the response, so
  // the sweep isn't held up.
  // Existing clients too: one asking for new work is a lead; the model
  // tells which (lib/data/lead-quote.ts).
  // "No thanks", "not interested", "remove me": cancel what's scheduled
  // for them and take them off outreach (Jordan, Nov 28). Not a lead.
  const fresh = Date.now() - new Date(message.receivedAt).getTime() < 24 * 3600_000;
  // Somebody who came in on a Facebook ad: their reply is drafted from the
  // saved answers and waits for a YES (lib/data/ad-lead-autopilot.ts). It
  // isn't also priced as a new lead or treated as a plain no.
  const adLeadContact = message.contactId && message.channel !== "Call" && fresh ? message.contactId : null;
  if (adLeadContact) {
    const body = message.body;
    after(async () => {
      const handled = await handleAdLeadReply(adLeadContact, body, organizationId).catch((error) => {
        log.error("ad-lead.reply-failed", error);
        return false;
      });
      if (handled) return;
      if (isNegativeReply(body)) {
        await handleNegativeReply(adLeadContact, organizationId).catch((error) => log.error("negative-reply.failed", error));
        return;
      }
      await quoteLead({ contactId: adLeadContact, kind: `${message.channel === "SMS" ? "text" : message.channel} from a new contact`, organizationId, onlyIfNew: true })
        .then((r) => {
          if (!r.ok) log.warn("lead-quote.failed", { error: r.error });
        })
        .catch((error) => log.error("lead-quote.failed", error));
    });
  } else if (message.contactId && message.channel !== "Call" && fresh && isNegativeReply(message.body)) {
    const contactId = message.contactId;
    after(() => handleNegativeReply(contactId, organizationId).catch((error) => log.error("negative-reply.failed", error)));
  } else if (message.contactId && message.channel !== "Call") {
    const contactId = message.contactId;
    after(() =>
      quoteLead({ contactId, kind: `${message.channel === "SMS" ? "text" : message.channel} from a new contact`, organizationId, onlyIfNew: true })
        .then((r) => {
          if (!r.ok) log.warn("lead-quote.failed", { error: r.error });
        })
        .catch((error) => log.error("lead-quote.failed", error))
    );
  }

  log.info("ghl.capture.stored", { via, channel: message.channel, matched: Boolean(customer), jobId });
  return { stored: true, duplicate: false, customerId: customer?.id ?? null, jobId, alerted };
}
