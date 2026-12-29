import Link from "next/link";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

import { QuickAddContact } from "@/components/phone/quick-add-contact";
import { Screen } from "@/components/phone/parts";
import { QUICK_ADD_ITEMS, triggerItem } from "@/lib/contact-triggers/catalog";
import { listCloserDecisions } from "@/lib/data/closer";
import { listDecisions } from "@/lib/data/communicator";
import { listContactEvents } from "@/lib/data/contact-events";
import { getCurrentProfile } from "@/lib/data/team";
import { canSeeJobMoney } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const CLOSER_ACTION: Record<string, string> = {
  send: "would send",
  call_task: "Jace calls (text if no answer)",
  team_task: "needs a person",
  close_won: "closed won, to operations",
  close_lost: "closed lost",
  stop: "opted out, everything stops",
  none: "nothing to answer",
};
const CLOSER_STAGE: Record<string, string> = {
  gathering: "getting details",
  pricing: "to be priced",
  following_up: "following up",
  objection: "objection",
  nurture: "maybe later",
  won: "won",
  lost: "lost",
  stopped: "stopped",
};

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
  const asked = (await searchParams).tab;
  const tab = asked === "ai" ? "ai" : asked === "closer" ? "closer" : "triggers";
  const [events, decisions, closer] = await Promise.all([
    tab === "triggers" ? listContactEvents(db, profile.organization_id) : Promise.resolve([]),
    tab === "ai" ? listDecisions(db, profile.organization_id, 40) : Promise.resolve([]),
    tab === "closer" ? listCloserDecisions(db, profile.organization_id, 120) : Promise.resolve([]),
  ]);
  return (
    <Screen
      hello={tab === "ai" ? "AI communicator" : tab === "closer" ? "AI closer" : "Triggers"}
      role={tab === "ai" ? `${decisions.length} lately · nothing sent yet` : tab === "closer" ? `${closer.length} steps lately · test mode, nothing sent` : `${events.length} lately`}
    >
      <div className="vx-row">
        <Link href="/triggers" className="vx-sm">{tab === "triggers" ? "● " : ""}Triggers</Link>
        <Link href="/triggers?tab=ai" className="vx-sm">{tab === "ai" ? "● " : ""}What the AI would do</Link>
        <Link href="/triggers?tab=closer" className="vx-sm">{tab === "closer" ? "● " : ""}Closer</Link>
      </div>
      {tab === "closer" ? (
        closer.length === 0 ? (
          <div className="vx-card">
            <div className="vx-sm">Nothing yet. Every 5 minutes the closer works each sent proposal and each captured lead one step: a follow-up, an answer to a reply, an objection answer, or a close. It shows here what it would do. It sends nothing until you switch it on.</div>
          </div>
        ) : (
          closer.map((d) => (
            <div key={d.id} className="vx-card">
              <div className="vx-one-h">
                <span className="vx-ct">
                  {d.person_name ?? "Unknown"} · {CLOSER_ACTION[d.action] ?? d.action}
                </span>
                <span className="vx-one-n">{when(d.created_at)}</span>
              </div>
              <div className="vx-sm">
                {d.case_kind === "proposal" ? "Proposal" : "Lead"} · {CLOSER_STAGE[d.stage] ?? d.stage} · step {d.step_key.split(":")[0]}
                {d.reason ? ` · ${d.reason}` : ""}
              </div>
              {d.message && (
                <div className="vx-row">
                  <span style={{ whiteSpace: "pre-wrap" }}>
                    {d.channel === "email" ? `Email${d.subject ? ` "${d.subject}"` : ""}: ` : "Text: "}
                    {d.message}
                  </span>
                </div>
              )}
              {d.for_team && <div className="vx-sm">Team: {d.for_team}</div>}
            </div>
          ))
        )
      ) : tab === "ai" ? (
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
