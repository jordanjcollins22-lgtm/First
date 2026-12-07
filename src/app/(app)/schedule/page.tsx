import Link from "next/link";
import { redirect } from "next/navigation";

import {
  AppointmentLine,
  CrewCalendar,
} from "@/components/phone/crew-calendar";
import { OnlyApp } from "@/components/phone/only-app";
import { Card, Row, Screen } from "@/components/phone/parts";
import { type CrewOption } from "@/components/phone/schedule-job";
import { ClockControl } from "@/components/crew/clock-control";
import { RouteEditor, type EditorCrew } from "@/components/phone/route-editor";
import {
  AllJobsToday,
  firstName,
} from "@/components/phone/screens/affiliate-tech";
import { isAccountManager } from "@/lib/affiliate-roles";
import { crewPath } from "@/lib/crew-link";
import type { Stop } from "@/lib/crew-day";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getAllCrewsToday, getCrewDay } from "@/lib/data/crew-day";
import { myOpenEntry } from "@/lib/data/time-clock";
import { listApplicants, type ApplicantRow } from "@/lib/data/hiring";
import { listBoardJobs } from "@/lib/data/job-board";
import {
  interviewsBetween,
  loadPastCrewDays,
  loadSiteVisits,
  type Appointment,
  type PastDay,
} from "@/lib/data/schedule";
import { getCurrentProfile, listProfiles } from "@/lib/data/team";
import type { BoardJob } from "@/lib/job-board";
import { meScreenFor } from "@/lib/me-screen";
import { dateKeyIn } from "@/lib/time-zone";
import { nextWorkDay } from "@/lib/work-days";
import { publicEnv } from "@/lib/public-env";
import { isOwnerLevel } from "@/lib/roles";
import { routeMapUrl } from "@/lib/route-map";
import { monthGrid, monthKey } from "@/lib/month-grid";
import { loadAllLeads } from "@/lib/data/all-leads";
import type { Lead } from "@/lib/all-leads";
import type { Profile } from "@/types/domain";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const TABS = [
  { key: "today", label: "Today" },
  { key: "calendar", label: "Calendar" },
  { key: "history", label: "History" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const addDays = (key: string, n: number) =>
  new Date(new Date(`${key}T12:00:00Z`).getTime() + n * DAY)
    .toISOString()
    .slice(0, 10);
const longDay = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const shortDay = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/**
 * The one Schedule app (Jordan, Nov 28): Today, one month on a calendar
 * (Jordan, Dec 1: one month, not two; arrows go to the month before or after)
 * with the wait list under it, and History. Crew work days, paid site visits
 * and interviews all in one place.
 */
export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; role?: string; month?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?next=/schedule");
  const {
    tab: asked,
    role: previewing,
    month: askedMonth,
  } = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === asked) ? (asked as Tab) : "today";
  // The owner looking at a role's screen ("view as technician") sees what that role sees.
  const screen = meScreenFor(profile, previewing);
  const roleParam =
    previewing && screen === previewing ? `&role=${previewing}` : "";
  // Only the account manager and up change the schedule.
  const canEdit =
    (isOwnerLevel(profile.roles) ||
      profile.roles.includes("admin") ||
      isAccountManager(profile.roles)) &&
    (screen === "owner" ||
      screen === "account-manager" ||
      screen === "partner");
  const everyone = screen === "owner";
  const today = dateKeyIn(new Date());

  return (
    <>
      <OnlyApp id="schedule" home="/me" />
      <Screen hello="Schedule" role={TABS.find((t) => t.key === tab)!.label}>
        {tab === "today" ? (
          <TodayTab
            profile={profile}
            today={today}
            everyone={everyone}
            canEdit={canEdit}
          />
        ) : tab === "calendar" ? (
          <CalendarTab
            profile={profile}
            month={monthKey(askedMonth, today)}
            roleParam={roleParam}
            today={today}
            everyone={everyone}
            canEdit={canEdit}
          />
        ) : (
          <HistoryTab today={today} />
        )}
        <nav className="vx-tabs" aria-label="Schedule">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/schedule?tab=${t.key}${roleParam}`}
              className={t.key === tab ? "on" : ""}
              aria-current={t.key === tab ? "page" : undefined}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </Screen>
    </>
  );
}

async function appointmentsBetween(
  profile: Profile,
  from: string,
  to: string,
  everyone: boolean,
): Promise<Appointment[]> {
  const [visits, applicants] = await Promise.all([
    loadSiteVisits(profile, from, to, everyone).catch(
      () => [] as Appointment[],
    ),
    listApplicants(profile.organization_id).catch(() => [] as ApplicantRow[]),
  ]);
  return [...visits, ...interviewsBetween(applicants, from, to)].sort((a, b) =>
    a.at.localeCompare(b.at),
  );
}

const cap = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);

/** One color per crew, the same order as the calendar. */
const CREW_COLORS = [
  "#0f766e",
  "#7c3aed",
  "#c2410c",
  "#2563eb",
  "#be185d",
  "#4d7c0f",
];

async function TodayTab({
  profile,
  today,
  everyone,
  canEdit,
}: {
  profile: Profile;
  today: string;
  everyone: boolean;
  canEdit: boolean;
}) {
  const [crews, appts, team, open, myDay] = await Promise.all([
    getAllCrewsToday().catch(() => null),
    appointmentsBetween(profile, today, today, everyone),
    listProfiles().catch(() => [] as Profile[]),
    myOpenEntry(profile.id).catch(() => null),
    getCrewDay().catch(() => null),
  ]);
  // Every crew lead, even one with nothing on today, so a job can be handed to them.
  const leads = team
    .filter(
      (p) =>
        ["technician", "owner"].includes(meScreenFor(p) ?? "") &&
        (p.first_name || p.full_name),
    )
    .map((p) => ({ id: p.id, name: cap(firstName(p)) }));
  for (const c of crews ?? [])
    if (c.leadId && !leads.some((l) => l.id === c.leadId))
      leads.push({ id: c.leadId, name: c.leadName });
  leads.sort((a, b) => a.name.localeCompare(b.name));
  const working = (crews ?? []).filter((c) => c.leadId);
  const colorOf = new Map<string, string>();
  for (const c of working)
    colorOf.set(c.leadId!, CREW_COLORS[colorOf.size % CREW_COLORS.length]);
  for (const l of leads)
    if (!colorOf.has(l.id))
      colorOf.set(l.id, CREW_COLORS[colorOf.size % CREW_COLORS.length]);
  const loose = (crews ?? []).find((c) => !c.leadId);
  const mapUrl = routeMapUrl(
    [
      ...working.map((c) => ({
        color: colorOf.get(c.leadId!)!,
        stops: c.stops,
      })),
      ...(loose ? [{ color: "#6b7280", stops: loose.stops }] : []),
    ],
    publicEnv.mapboxToken,
  );
  const toEditor = (s: Stop) => ({
    sessionId: s.sessionId,
    jobId: s.jobId,
    customerName: s.customerName,
    address: s.address,
    leftToDo: s.purpose,
    crewMap: crewPath(s.jobId),
  });
  const editorCrews: EditorCrew[] = leads.map((l) => ({
    leadId: l.id,
    name: l.name,
    color: colorOf.get(l.id)!,
    stops:
      (crews ?? []).find((c) => c.leadId === l.id)?.stops.map(toEditor) ?? [],
  }));
  const missingPins = (crews ?? [])
    .flatMap((c) => c.stops)
    .filter((s) => s.lat == null || s.lng == null);
  return (
    <>
      {crews && crews.length > 0 && (
        <Card title="Routes" right="Each crew's path">
          {mapUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="vx-route-map"
              src={mapUrl}
              alt="Map of today's jobs, a line for each crew in the order they go"
            />
          ) : (
            <Row a="The map can't show: no job today has a pinned address." />
          )}
          <div className="vx-cal-legend">
            {working.map((c) => (
              <span key={c.leadId}>
                <i style={{ background: colorOf.get(c.leadId!) }} />
                {c.leadId === profile.id ? "Your crew" : `${c.leadName}'s crew`}
              </span>
            ))}
            {loose && (
              <span>
                <i style={{ background: "#6b7280" }} />
                No crew yet
              </span>
            )}
          </div>
          {missingPins.length > 0 && (
            <div className="vx-sm">
              Not on the map (no pinned address):{" "}
              {missingPins.map((s) => s.customerName).join(", ")}.
            </div>
          )}
        </Card>
      )}
      {canEdit && crews && crews.length > 0 ? (
        <Card title={longDay(today)} right="Tap arrows or crews, then Save">
          {appts.length > 0 && (
            <div className="vx-crewday">
              {appts.map((a) => (
                <AppointmentLine key={`${a.kind}-${a.id}`} a={a} />
              ))}
            </div>
          )}
          <RouteEditor
            key={JSON.stringify(
              editorCrews.map((c) => c.stops.map((s) => s.sessionId)),
            )}
            day={today}
            crews={editorCrews}
            unassigned={(loose?.stops ?? []).map(toEditor)}
          />
        </Card>
      ) : (
        <AllJobsToday
          crews={crews}
          me={profile.id}
          title={longDay(today)}
          topCount={appts.length}
          top={
            appts.length ? (
              <div className="vx-crewday">
                {appts.map((a) => (
                  <AppointmentLine key={`${a.kind}-${a.id}`} a={a} />
                ))}
              </div>
            ) : null
          }
        />
      )}
      <Card title="Clock in" right="Your hours today">
        <div className="vx-clock">
          <ClockControl
            open={open}
            stops={(myDay?.stops ?? []).map((s) => ({
              jobId: s.jobId,
              sessionId: s.sessionId,
              name: s.customerName,
            }))}
          />
        </div>
      </Card>
    </>
  );
}

/** Jobs this person is on: on the job's crew, or leading one of its visits. */
async function myJobIds(profileId: string): Promise<Set<string>> {
  // crew_lead_id is newer than the generated types.
  const sb = (await createClient()) as unknown as SupabaseClient;
  const [crew, visits] = await Promise.all([
    sb.from("job_crew").select("job_id").eq("profile_id", profileId),
    sb
      .from("job_work_sessions")
      .select("job_id")
      .eq("crew_lead_id", profileId)
      .neq("status", "cancelled"),
  ]);
  return new Set(
    [
      ...((crew.data ?? []) as { job_id: string }[]),
      ...((visits.data ?? []) as { job_id: string }[]),
    ].map((r) => r.job_id),
  );
}

async function CalendarTab({
  profile,
  month,
  roleParam,
  today,
  everyone,
  canEdit,
}: {
  profile: Profile;
  month: string;
  roleParam: string;
  today: string;
  everyone: boolean;
  canEdit: boolean;
}) {
  const span = monthGrid(month);
  const [all, team, allAppts, mine, leads] = await Promise.all([
    listBoardJobs().catch(() => [] as BoardJob[]),
    listProfiles().catch(() => [] as Profile[]),
    canEdit
      ? appointmentsBetween(profile, span.from, span.to, everyone)
      : Promise.resolve([] as Appointment[]),
    canEdit ? Promise.resolve(null) : myJobIds(profile.id),
    // Leads with no visit booked yet (Jordan, Dec 1): they wait under the calendar, not on it.
    canEdit
      ? loadAllLeads(profile.organization_id)
          .then((r) => r.leads.filter((l) => l.stage === "new" && !l.next))
          .catch(() => [] as Lead[])
      : Promise.resolve([] as Lead[]),
  ]);
  // A technician sees only the projects they're on: their own crew's jobs, or a crew they're part of.
  const board = mine
    ? all.filter((j) => j.assignedToId === profile.id || mine.has(j.id))
    : all;
  const appts = allAppts;
  const open = (j: BoardJob) =>
    !j.declined && (j.status === "approved" || j.status === "in_progress");
  const start = (j: BoardJob) => j.workStartsOn!.slice(0, 10);
  const booked = board
    // Past days show what was done; a sold job whose day went by unfinished is on the wait list instead.
    .filter(
      (j) =>
        !j.declined &&
        j.workStartsOn &&
        start(j) >= span.from &&
        start(j) <= span.to &&
        ((open(j) && (start(j) >= today || j.status === "in_progress")) ||
          j.status === "completed"),
    )
    .sort((a, b) => start(a).localeCompare(start(b)));
  // Sold and not finished, with no date, or a date that went by: still waiting.
  const waitList = board
    .filter(
      (j) =>
        open(j) &&
        (!j.workStartsOn ||
          (start(j) < today &&
            (j.status !== "in_progress" || start(j) < span.from))),
    )
    .sort((a, b) => (a.startsOn ?? "").localeCompare(b.startsOn ?? ""));
  const later = board
    .filter((j) => open(j) && j.workStartsOn && start(j) > span.to)
    .sort((a, b) => start(a).localeCompare(start(b)));
  const crews: CrewOption[] = team
    .filter((p) => ["technician", "owner"].includes(meScreenFor(p) ?? ""))
    .map((p) => ({ id: p.id, name: firstName(p) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <Card
        title={span.title}
        right={`${shortDay(span.from)} to ${shortDay(span.to)}`}
      >
        <div className="vx-month-nav">
          <Link
            href={`/schedule?tab=calendar&month=${span.prev}${roleParam}`}
            aria-label="Month before"
          >
            ‹ {monthName(span.prev)}
          </Link>
          <b>{span.title}</b>
          <Link
            href={`/schedule?tab=calendar&month=${span.next}${roleParam}`}
            aria-label="Month after"
          >
            {monthName(span.next)} ›
          </Link>
        </div>
        {month !== today.slice(0, 7) && (
          <Link href={`/schedule?tab=calendar${roleParam}`} className="vx-sm">
            Back to this month
          </Link>
        )}
        <div className="vx-sm">
          {booked.length} crew job{booked.length === 1 ? "" : "s"},{" "}
          {appts.length} visit{appts.length === 1 ? "" : "s"} and interview
          {appts.length === 1 ? "" : "s"}, {waitList.length} on the wait list.
          Tap a day to jump to it.
        </div>
        <CrewCalendar
          days={span.days}
          today={today}
          booked={booked}
          waitList={waitList}
          later={later}
          crews={crews}
          firstOpenDay={nextWorkDay(today)}
          appointments={appts}
          canEdit={canEdit}
          month={span.month}
        />
      </Card>
      {canEdit && <EvaluationsToBook leads={leads} today={today} />}
    </>
  );
}

const cameInDay = (iso: string) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "America/New_York",
      })
    : "";

/**
 * Every lead with no visit on the calendar yet, newest first (Jordan, Dec 1:
 * nothing goes on the calendar until it's booked; until then a sold job is on
 * the wait list and a lead is here).
 */
function EvaluationsToBook({ leads, today }: { leads: Lead[]; today: string }) {
  const since = addDays(today, -30);
  const recent = leads.filter(
    (l) => l.cameIn && l.cameIn.slice(0, 10) >= since,
  );
  const older = leads.filter((l) => !recent.includes(l));
  const line = (l: Lead) => (
    <div key={l.key} className="vx-cal-job">
      {l.href ? (
        <Link href={l.href} className="vx-cal-job-link">
          <span className="vx-cal-who">{l.name}</span>
          <span className="vx-cal-note">
            {[
              l.sources.join(" + "),
              l.cameIn ? `came in ${cameInDay(l.cameIn)}` : null,
              l.address,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </Link>
      ) : (
        <div className="vx-cal-job-link">
          <span className="vx-cal-who">{l.name}</span>
          <span className="vx-cal-note">
            {[
              l.sources.join(" + "),
              l.cameIn ? `came in ${cameInDay(l.cameIn)}` : null,
              l.address,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      )}
    </div>
  );
  return (
    <Card title="Evaluations to book" right={`${leads.length}`}>
      <div className="vx-sm">
        Leads with no visit on the calendar yet. Once a visit is booked it moves
        onto the calendar. All of them are in Sales › Leads too.
      </div>
      <div className="vx-cal">
        <section className="vx-cal-agenda">
          <h4>Last 30 days · {recent.length}</h4>
          {recent.length ? (
            recent.map(line)
          ) : (
            <p className="vx-cal-empty">None.</p>
          )}
        </section>
        {older.length > 0 && (
          <details>
            <summary className="vx-sm">Older · {older.length}</summary>
            <section className="vx-cal-agenda">{older.map(line)}</section>
          </details>
        )}
      </div>
    </Card>
  );
}

const monthName = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

async function HistoryTab({ today }: { today: string }) {
  const from = addDays(today, -60);
  const past = await loadPastCrewDays(from, today).catch(() => [] as PastDay[]);
  const byDay = new Map<string, PastDay[]>();
  for (const p of past) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
  return (
    <Card
      title="Past 60 days"
      right={`${past.length} crew day${past.length === 1 ? "" : "s"}`}
    >
      {past.length === 0 ? (
        <Row a="No crew days in the last 60 days." />
      ) : (
        <div className="vx-cal">
          {[...byDay.entries()].map(([day, rows]) => (
            <section key={day} className="vx-cal-agenda">
              <h4>{longDay(day)}</h4>
              {rows.map((r) => (
                <div key={r.sessionId} className="vx-cal-job">
                  <Link href={`/jobs/${r.jobId}`} className="vx-cal-job-link">
                    <span className="vx-cal-who">{r.customerName}</span>
                    <span className="vx-cal-what">{r.work}</span>
                    <span className="vx-cal-note">
                      {r.done ? "Done" : "Not marked done"}
                    </span>
                  </Link>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}
