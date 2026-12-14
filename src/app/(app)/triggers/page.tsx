import Link from "next/link";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

import { QuickAddContact } from "@/components/phone/quick-add-contact";
import { Screen } from "@/components/phone/parts";
import { QUICK_ADD_ITEMS, triggerItem } from "@/lib/contact-triggers/catalog";
import { listDecisions } from "@/lib/data/communicator";
import { listContactEvents } from "@/lib/data/contact-events";
import { getCurrentProfile } from "@/lib/data/team";
import { canSeeJobMoney } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Contact triggers (Jordan, Dec 9): every way a customer reached us that is
 * not automated yet, as it fires, with its item number from the Marketing
 * Platforms Map. Only the triggers: nothing here replies to anyone.
 */
export default async function TriggersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?next=/triggers");
  const quick = QUICK_ADD_ITEMS.map((i) => ({ key: i.key, n: i.n, label: `${i.label}` }));
  if (!canSeeJobMoney(profile.roles)) {
    return (
      <Screen hello="Add a contact" role="">
        <QuickAddContact items={quick} />
        <Link href="/me" className="vx-sm">
          ← Home
        </Link>
      </Screen>
    );
  }
  const db = (await createClient()) as unknown as SupabaseClient;
  const [events, decisions] = await Promise.all([listContactEvents(db, profile.organization_id), listDecisions(db, profile.organization_id, 40)]);
  const tab = (await searchParams).tab === "ai" ? "ai" : "triggers";
  return (
    <Screen hello={tab === "ai" ? "AI communicator" : "Triggers"} role={tab === "ai" ? `${decisions.length} lately · nothing sent yet` : `${events.length} lately`}>
      <div className="vx-row">
        <Link href="/triggers" className="vx-sm">{tab === "triggers" ? "● " : ""}Triggers</Link>
        <Link href="/triggers?tab=ai" className="vx-sm">{tab === "ai" ? "● " : ""}What the AI would do</Link>
      </div>
      {tab === "ai" ? (
        decisions.length === 0 ? (
          <div className="vx-card">
            <div className="vx-sm">Nothing yet. Every trigger and every message HighLevel captures shows here within a minute or two, with what the AI understood and would say. It sends nothing until the system is switched on.</div>
          </div>
        ) : (
          decisions.map((d) => (
            <div key={d.id} className="vx-card">
              <div className="vx-one-h">
                <span className="vx-ct">
                  {d.item ? `#${d.item} ` : ""}
                  {d.platform}
                  {d.person_name ? ` · ${d.person_name}` : ""}
                </span>
                <span className="vx-one-n">{when(d.created_at)}</span>
              </div>
              <div className="vx-sm">They said: {d.said.slice(0, 300) || "(no words)"}</div>
              {d.status === "failed" ? (
                <div className="vx-sm">AI could not answer: {d.note ?? "unknown"}</div>
              ) : (
                <>
                  <div className="vx-row"><span>Understood: {d.understood}</span></div>
                  <div className="vx-sm">
                    {d.category} · would {d.action === "reply" ? "reply" : d.action === "team" ? "tell the team only" : d.action === "hold" ? "hold for a person" : "do nothing"}
                    {d.escalate_to && d.escalate_to !== "none" ? ` · goes to ${d.escalate_to === "jordan" ? "Jordan" : "Jace"}` : ""} · SOP {d.sop_key}
                    {d.sop_step ? ` (${d.sop_step})` : ""}
                  </div>
                  {d.public_reply && <div className="vx-row"><span>Public: {d.public_reply}</span></div>}
                  {d.reply && <div className="vx-row"><span>Reply{d.reply_channel ? ` by ${d.reply_channel}` : ""}: {d.reply}</span></div>}
                  {d.for_team && <div className="vx-sm">Team: {d.for_team}</div>}
                </>
              )}
            </div>
          ))
        )
      ) : (
        <>
      <QuickAddContact items={quick} />
      {events.length === 0 ? (
        <div className="vx-card">
          <div className="vx-sm">No triggers yet. They show here as the platforms send them.</div>
        </div>
      ) : (
        events.map((e) => {
          const it = triggerItem(e.item);
          return (
            <div key={e.id} className="vx-card">
              <div className="vx-one-h">
                <span className="vx-ct">
                  #{e.item} {e.platform}: {it?.label ?? e.item_key}
                </span>
                <span className="vx-one-n">{when(e.created_at)}</span>
              </div>
              <div className="vx-sm">
                {[e.person_name, e.phone, e.email].filter(Boolean).join(" · ") || "Who: not in the alert"} · via {e.source.replace("_", " ")}
              </div>
              {e.body && <div className="vx-row"><span>{e.body.slice(0, 400)}</span></div>}
              {e.link && (
                <a className="vx-sm" href={e.link} target="_blank" rel="noreferrer">
                  Open it
                </a>
              )}
            </div>
          );
        })
      )}
        </>
      )}
      <Link href="/me" className="vx-sm">
        ← Home
      </Link>
    </Screen>
  );
}
