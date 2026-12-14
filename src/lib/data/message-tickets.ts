import type { SupabaseClient } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";

export interface TicketMessage {
  id: string;
  body: string;
  channel: string;
  received_at: string;
}

export interface TicketRow {
  id: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  customer_id: string | null;
  status: "open" | "closed";
  opened_at: string;
  last_message_at: string;
  last_channel: string | null;
  message_count: number;
  closed_at: string | null;
  closed_by_name: string | null;
  close_note: string | null;
  messages: TicketMessage[];
}

const COLUMNS =
  "id, contact_name, phone, email, customer_id, status, opened_at, last_message_at, last_channel, message_count, closed_at, closed_by_name, close_note";

/** Open tickets (newest message first) and the ones closed in the last week, each with its messages. */
export async function listTickets(
  organizationId: string,
): Promise<{ open: TicketRow[]; closed: TicketRow[] }> {
  const db = (await createClient()) as unknown as SupabaseClient;
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ data: open }, { data: closed }] = await Promise.all([
    db
      .from("message_tickets")
      .select(COLUMNS)
      .eq("organization_id", organizationId)
      .eq("status", "open")
      .order("last_message_at", { ascending: false }),
    db
      .from("message_tickets")
      .select(COLUMNS)
      .eq("organization_id", organizationId)
      .eq("status", "closed")
      .gte("closed_at", weekAgo)
      .order("closed_at", { ascending: false })
      .limit(30),
  ]);
  const tickets = [
    ...((open ?? []) as TicketRow[]),
    ...((closed ?? []) as TicketRow[]),
  ];
  const ids = tickets.map((t) => t.id);
  const byTicket = new Map<string, TicketMessage[]>();
  if (ids.length) {
    const { data: messages } = await db
      .from("ghl_inbound_messages")
      .select("id, body, channel, received_at, ticket_id")
      .in("ticket_id", ids)
      .order("received_at", { ascending: true });
    for (const m of (messages ?? []) as (TicketMessage & {
      ticket_id: string;
    })[]) {
      const list = byTicket.get(m.ticket_id) ?? [];
      list.push(m);
      byTicket.set(m.ticket_id, list);
    }
  }
  const withMessages = (t: TicketRow) => ({
    ...t,
    messages: byTicket.get(t.id) ?? [],
  });
  return {
    open: ((open ?? []) as TicketRow[]).map(withMessages),
    closed: ((closed ?? []) as TicketRow[]).map(withMessages),
  };
}
