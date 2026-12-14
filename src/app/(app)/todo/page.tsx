import { redirect } from "next/navigation";

import { OnlyApp } from "@/components/phone/only-app";
import { Card, Row, Screen, Sm } from "@/components/phone/parts";
import { getCurrentProfile } from "@/lib/data/team";
import { loadTodo, type TodoItem } from "@/lib/data/todo";
import { meScreenFor } from "@/lib/me-screen";

export const dynamic = "force-dynamic";

/**
 * To do (Jordan, Dec 7): everything that needs a person, on one page.
 * Replies owed, estimates to do, jobs to do, and people we quoted or served
 * and never went back to. For the owner and the account manager.
 */
export default async function TodoPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?next=/todo");
  const screen = meScreenFor(profile, "account-manager");
  if (screen !== "account-manager" && screen !== "owner") {
    return (
      <Screen hello="To do" role="">
        <div className="vx-card">
          <div className="vx-sm">To do is for the account manager and the owner.</div>
        </div>
      </Screen>
    );
  }
  const lists = await loadTodo(profile.organization_id);
  const total = lists.replies.length + lists.estimates.length + lists.jobs.length + lists.quoted.length + lists.finished.length;

  return (
    <div className="vx-only">
      <OnlyApp id="s-replies-owed" home="/me" />
      <Screen hello="To do" role={`${total} things`}>
        {lists.notes.map((n) => (
          <Sm key={n}>{n}</Sm>
        ))}
        <List title="Replies owed" items={lists.replies} empty="Nobody is waiting on a reply." hint="People who wrote in and still need a person. Tap to open them in HighLevel. Clients already got a quick reply from the app." />
        <List title="Estimates to do" items={lists.estimates} empty="No estimates waiting." hint="Leads waiting on a visit or a price. No visit booked comes first." />
        <List title="Jobs to do" items={lists.jobs} empty="No sold jobs waiting." hint="Sold work. No crew day yet comes first, then by crew day." />
        <List title="Quoted, no answer" items={lists.quoted} empty="Every sent proposal has an answer." hint="Proposals sent 2+ days ago with no answer. Last 2 weeks first." />
        <List title="Finished, not followed up" items={lists.finished} empty="Every finished job has been followed up." hint="Done in the last 60 days with no review yet: ask for one and offer the next service." />
      </Screen>
    </div>
  );
}

function List({ title, items, empty, hint }: { title: string; items: TodoItem[]; empty: string; hint: string }) {
  return (
    <Card title={title} right={`${items.length}`}>
      <Sm>{hint}</Sm>
      {items.length === 0 ? <Sm>{empty}</Sm> : null}
      {items.slice(0, 60).map((item) => (
        <Row
          key={item.key}
          href={item.href}
          a={
            <>
              <b>{item.who}</b> · {item.what}
            </>
          }
          b={item.when}
          tag={item.urgent ? "wait" : undefined}
        />
      ))}
      {items.length > 60 ? <Sm>And {items.length - 60} more.</Sm> : null}
    </Card>
  );
}
