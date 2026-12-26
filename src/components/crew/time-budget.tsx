import { hoursLabel, PRODUCTIVE_SHARE, type JobTime } from "@/lib/capacity";

/**
 * The time a job is budgeted for, on the crew page: budgeted hours, the 80% of
 * them that is hands-on work, and the hours on site for each person with the
 * crew assigned. Below it, the hours each for 1 to 4 people, so adding or
 * taking off a person shows what it does before anyone is moved.
 */
export function CrewTimeBudget({ time, crew }: { time: JobTime; crew: string[] }) {
  return (
    <section aria-label="Time budget" className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Time budget</h2>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-muted px-2 py-2">
          <p className="text-xl font-bold leading-tight">{hoursLabel(time.budgetedHours)}</p>
          <p className="text-xs text-muted-foreground">Budgeted</p>
        </div>
        <div className="rounded-md bg-muted px-2 py-2">
          <p className="text-xl font-bold leading-tight">{hoursLabel(time.productiveHours)}</p>
          <p className="text-xs text-muted-foreground">Hands-on work</p>
        </div>
        <div className="rounded-md bg-primary px-2 py-2 text-primary-foreground">
          <p className="text-xl font-bold leading-tight">{hoursLabel(time.hoursEach)}</p>
          <p className="text-xs opacity-90">On site, each</p>
        </div>
      </div>
      <p className="text-sm">
        {time.crewIsDefault ? (
          <>Nobody is assigned yet, so this is for the usual crew of {time.crewSize}.</>
        ) : (
          <>
            Crew of {time.crewSize}: <span className="font-semibold">{crew.join(", ")}</span>.
          </>
        )}{" "}
        If someone is added or taken off, the hours each change like this:
      </p>
      <div className="grid grid-cols-4 gap-2 text-center text-sm">
        {time.byCrewSize.map((c) => (
          <div
            key={c.people}
            className={
              c.people === time.crewSize
                ? "rounded-md border-2 border-[#0f766e] bg-[#0f766e]/10 px-1 py-1.5 font-semibold text-[#0f766e]"
                : "rounded-md border px-1 py-1.5 text-muted-foreground"
            }
          >
            <p>{c.people === 1 ? "1 person" : `${c.people} people`}</p>
            <p className="text-base">{hoursLabel(c.hoursEach)}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Budgeted hours cover everything: the work, driving, loading, set-up and breaks. About {Math.round(PRODUCTIVE_SHARE * 100)}% of them is hands-on work.
      </p>
    </section>
  );
}
