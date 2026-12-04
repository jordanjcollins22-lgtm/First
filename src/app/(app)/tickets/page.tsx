import Link from "next/link";
import { redirect } from "next/navigation";

import { CloseTicket } from "@/components/phone/close-ticket";
import { Screen } from "@/components/phone/parts";
import { listTickets, type TicketRow } from "@/lib/data/message-tickets";
import { getCurrentProfile } from "@/lib/data/team";
import { canSeeJobMoney } from "@/lib/roles";

export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const channelName = (c: string | null) => (!c || c === "SMS" ? "text" : c.replace("_", " ").toLowerCase());

function Ticket({ t }: { t: TicketRow }) {
  const who = t.contact_name || t.phone || t.email || "Someone";
  return (
    <div className="vx-card">
      <div className="vx-one-h">
        <span className="vx-ct">{t.customer_id ? <Link href={`/clients/${t.customer_id}`}>{who}</Link> : who}</span>
        <span className="vx-one-n">
          {t.message_count} {t.message_count === 1 ? "message" : "messages"}
        </span>
      </div>
      <div className="vx-sm">
        {t.phone ?? t.email ?? ""}
        {t.customer_id ? "" : " · not a client yet"} · opened {when(t.opened_at)}
      </div>
      {t.messages.slice(-5).map((m) => (
        <div key={m.id} className="vx-row">
          <span>{m.body}</span>
          <b>
            {channelName(m.channel)} · {when(m.received_at)}
          </b>
        </div>
      ))}
      {t.status === "open" ? (
        <CloseTicket id={t.id} />
      ) : (
        <div className="vx-sm">
          Closed {t.closed_at ? when(t.closed_at) : ""}
          {t.closed_by_name ? ` by ${t.closed_by_name}` : ""}
          {t.close_note ? `: ${t.close_note}` : ""}
        </div>
      )}
    </div>
  );
}

/**
 * Customer tickets (Jordan, Nov 28). Everyone who texts or writes in through
 * HighLevel gets one ticket; more messages from them join it until it is
 * closed here. The next message after that opens a new one.
 */
export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?next=/tickets");
  if (!canSeeJobMoney(profile.roles)) {
    return (
      <Screen hello="Tickets" role="">
        <div className="vx-card">
          <div className="vx-sm">Tickets are for the account manager and the owner.</div>
        </div>
      </Screen>
    );
  }
  const { show } = await searchParams;
  const showClosed = show === "closed";
  const { open, closed } = await listTickets(profile.organization_id);
  const list = showClosed ? closed : open;

  return (
    <Screen hello="Tickets" role={`${open.length} open`}>
      <div className="vx-card">
        <div className="vx-2b">
          <Link href="/tickets" className={`vx-cta${showClosed ? " vx-alt" : ""}`}>
            Open ({open.length})
          </Link>
          <Link href="/tickets?show=closed" className={`vx-cta${showClosed ? "" : " vx-alt"}`}>
            Closed this week ({closed.length})
          </Link>
        </div>
      </div>
      {list.length === 0 ? (
        <div className="vx-card">
          <div className="vx-sm">{showClosed ? "Nothing closed in the last week." : "No open tickets. Everyone who wrote in has been taken care of."}</div>
        </div>
      ) : (
        list.map((t) => <Ticket key={t.id} t={t} />)
      )}
      <Link href="/me" className="vx-sm">
        ← Home
      </Link>
    </Screen>
  );
}
