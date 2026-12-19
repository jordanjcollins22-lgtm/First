import Link from "next/link";

import { Card, Screen, Sm, Sub } from "@/components/phone/parts";
import { PeriodChips, PersonSteps, StatusTag, when, windowWords } from "@/components/phone/automations";
import { furthest, GROUP_ORDER, hasFailure, lastAt, stepCounts, type Flow, type Passer } from "@/lib/automation-runs";

/**
 * The owner's Automations screens, drawn from loaded flows (the pages in
 * app/(app)/admin/automations check the owner and load them).
 *
 * List slots, which never move: A how many are working, with the time
 * window; B what needs a look; C every automation by area.
 * One automation: A what it is and whether it's working; B each step with
 * how many reached it; C everyone who went through it.
 */

export function AutomationsList({ flows, days, asked }: { flows: Flow[]; days: number | null; asked?: string }) {
  const running = flows.filter((f) => f.status === "on").length;
  const needsLook = flows.filter((f) => f.status === "failing" || f.status === "setup");
  const people = flows.reduce((n, f) => n + (f.people?.filter((p) => !p.anonymous).length ?? 0), 0);

  return (
    <Screen hello="Automations" role="Owner">
      <Link href="/me" className="au-back">
        ‹ Home
      </Link>

      {/* A: how many are working */}
      <Card title="Working now" right={`${flows.length} automations`}>
        <div className="vx-big">
          {running} on{needsLook.length ? ` · ${needsLook.length} need a look` : ""}
        </div>
        <Sm>
          {people} people went through them {windowWords(days)}.
        </Sm>
        <PeriodChips base="/admin/automations" days={days} />
      </Card>

      {/* B: what needs a look */}
      <Card title="Needs a look" right={needsLook.length ? String(needsLook.length) : undefined}>
        {needsLook.length ? (
          needsLook.map((f) => (
            <Link key={f.id} href={`/admin/automations/${f.id}?days=${asked ?? "30"}`} className="au-row bad">
              <span>
                {f.name}
                <small>{f.statusNote}</small>
              </span>
              <StatusTag status={f.status} />
            </Link>
          ))
        ) : (
          <Sm>Nothing is failing. Everything that should be running is running.</Sm>
        )}
      </Card>

      {/* C: every automation, by area */}
      {GROUP_ORDER.map((group) => {
        const inGroup = flows.filter((f) => f.group === group);
        if (!inGroup.length) return null;
        return (
          <Card key={group} title={group} right={String(inGroup.length)}>
            {inGroup.map((f) => (
              <FlowRow key={f.id} flow={f} days={asked ?? "30"} />
            ))}
          </Card>
        );
      })}
    </Screen>
  );
}

function FlowRow({ flow, days }: { flow: Flow; days: string }) {
  const all = flow.people ?? [];
  const failed = all.filter(hasFailure).length;
  const latest = all.length ? all.map(lastAt).sort().at(-1) : null;
  const sub = !flow.people
    ? flow.statusNote ?? flow.what
    : all.length
      ? `Last ${when(latest)}${failed ? ` · ${failed} failed` : ""}`
      : "Nobody in this window";
  const count = flow.people ? String(all.length) : "";
  return (
    <Link href={`/admin/automations/${flow.id}?days=${days}`} className={`au-row${failed && flow.status === "failing" ? " bad" : ""}`}>
      <span>
        {flow.name}
        <small>{sub}</small>
      </span>
      {count ? <b>{count}</b> : null}
      <StatusTag status={flow.status} />
    </Link>
  );
}

const SHOW = 300;

export function AutomationDetail({ flow, days, asked }: { flow: Flow; days: number | null; asked?: string }) {
  const people = [...(flow.people ?? [])].sort((a, b) => (lastAt(b) > lastAt(a) ? 1 : -1));
  const named = people.filter((p) => !p.anonymous);
  const anonymous = people.filter((p) => p.anonymous);
  const counts = stepCounts(flow);
  const top = Math.max(1, ...counts.map((c) => c.reached + c.failed + c.skipped));

  return (
    <Screen hello={flow.name} role={flow.group}>
      <Link href={`/admin/automations?days=${asked ?? "30"}`} className="au-back">
        ‹ All automations
      </Link>

      {/* A: what it is, and whether it's working */}
      <Card title="What it does" right={undefined}>
        <div className="vx-one-h">
          <Sm>{flow.what}</Sm>
          <StatusTag status={flow.status} />
        </div>
        {flow.statusNote ? <div className={`vx-note ${flow.status === "on" ? "ok" : "bad"}`}>{flow.statusNote}</div> : null}
        <PeriodChips base={`/admin/automations/${flow.id}`} days={days} />
      </Card>

      {/* B: each step, how many reached it */}
      <Card title="Steps" right={flow.people ? `${people.length} ${windowWords(days)}` : undefined}>
        {flow.people && flow.steps.length ? (
          counts.map((c) => (
            <div key={c.label} className="au-bar">
              <span>{c.label}</span>
              <b>{c.reached}</b>
              <i>
                <u style={{ width: `${Math.round((c.reached / top) * 100)}%` }} />
              </i>
              {c.failed ? <small>{c.failed} failed here</small> : null}
            </div>
          ))
        ) : (
          <Sm>{flow.peopleNote ?? "This one has no steps to count."}</Sm>
        )}
      </Card>

      {/* C: everyone who went through it */}
      <Card title="Who went through it" right={flow.people ? String(people.length) : undefined}>
        {!flow.people ? (
          <Sm>{flow.peopleNote}</Sm>
        ) : !people.length ? (
          <Sm>Nobody went through this {windowWords(days)}.</Sm>
        ) : (
          <>
            {named.slice(0, SHOW).map((p) => (
              <Person key={p.key} p={p} steps={flow.steps} />
            ))}
            {named.length > SHOW ? <Sm>And {named.length - SHOW} more. Pick a shorter window to see them.</Sm> : null}
            {anonymous.length ? (
              <Sub title={`${anonymous.length} visitors who didn't leave a name`} sum={undefined}>
                {anonymous.slice(0, SHOW).map((p) => (
                  <div key={p.key} className="vx-row">
                    <span>{when(p.startedAt)}</span>
                    <b>{furthest(p)?.label}</b>
                  </div>
                ))}
              </Sub>
            ) : null}
          </>
        )}
      </Card>
    </Screen>
  );
}

function Person({ p, steps }: { p: Passer; steps: string[] }) {
  const last = furthest(p);
  const sum = hasFailure(p) ? "Failed" : last?.label ?? "";
  return (
    <Sub
      title={
        <>
          {p.name}
          {p.test ? " (test)" : ""}
          <small style={{ display: "block", fontWeight: 400, fontSize: 11.5, color: "var(--muted)" }}>{when(lastAt(p))}</small>
        </>
      }
      sum={<span style={hasFailure(p) ? { color: "#b4321e" } : undefined}>{sum}</span>}
    >
      <PersonSteps all={steps} reached={p.steps} />
      {p.href ? (
        <Link href={p.href} className="au-back">
          Open their page ›
        </Link>
      ) : null}
    </Sub>
  );
}
