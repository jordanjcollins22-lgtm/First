/**
 * The capacity equation, kept simple.
 *
 *   Budgeted hours   = every paid hour a job is priced for: the work itself
 *                      plus driving, loading, set-up, clean-up and breaks.
 *                      It is the labor part of the price at $95 a tech-hour.
 *   Productive hours = budgeted hours x 80%. Only that much is hands-on work.
 *
 *   Capacity (productive hours a week) = people x budgeted hours each x 80%
 *   People needed = booked productive hours / (budgeted hours each x 80%)
 *
 * A job's budgeted hours do not change with who is sent: they are the hours
 * the price pays for. What changes is the time on site. Two people split 20
 * budgeted hours into 10 hours each; a third person brings it to about 6.7.
 */

/** Share of budgeted hours that is hands-on work. */
export const PRODUCTIVE_SHARE = 0.8;

/** Budgeted hours one full-time technician gives in a week. */
export const WEEKLY_BUDGETED_HOURS_PER_TECH = 40;

/** Rounds to one decimal place: 6.666 reads as 6.7. */
const tenth = (n: number) => Math.round(n * 10) / 10;

export function productiveHours(budgetedHours: number): number {
  return tenth(Math.max(0, budgetedHours) * PRODUCTIVE_SHARE);
}

export interface JobTime {
  /** Tech-hours the job is priced for, productive and not. */
  budgetedHours: number;
  /** The hands-on part: 80% of the budgeted hours. */
  productiveHours: number;
  /** Driving, loading, set-up, breaks: the other 20%. */
  otherHours: number;
  /** People counted: the crew assigned to the job, else the two every job is budgeted for. */
  crewSize: number;
  /** True when nobody is assigned yet and the two-person budget is used. */
  crewIsDefault: boolean;
  /** Hours on site for each person with this crew. */
  hoursEach: number;
  /** Hours on site each, for a crew of 1 to 4: so a change in crew is seen before it is made. */
  byCrewSize: { people: number; hoursEach: number }[];
}

/**
 * The time a job takes from its budgeted hours and the crew on it.
 * Returns null when the job has no budgeted hours, so the page shows nothing.
 */
export function jobTime(budgetedHours: number | null | undefined, assignedCrew: number, defaultCrew = 2): JobTime | null {
  if (!budgetedHours || budgetedHours <= 0) return null;
  const budget = tenth(budgetedHours);
  const productive = productiveHours(budget);
  const crewIsDefault = !(assignedCrew > 0);
  const crewSize = crewIsDefault ? defaultCrew : Math.floor(assignedCrew);
  return {
    budgetedHours: budget,
    productiveHours: productive,
    otherHours: tenth(budget - productive),
    crewSize,
    crewIsDefault,
    hoursEach: tenth(budget / crewSize),
    byCrewSize: [1, 2, 3, 4].map((people) => ({ people, hoursEach: tenth(budget / people) })),
  };
}

export interface TeamCapacity {
  /** Budgeted hours the team can give in the period. */
  budgetedHours: number;
  /** The productive part: 80% of it. */
  productiveHours: number;
  /** Productive hours of the work booked in the period. */
  bookedProductiveHours: number;
  /** Booked work over capacity, 0.75 = 75% full. */
  load: number;
  /** Technicians needed for the booked work, rounded up. */
  peopleNeeded: number;
  /** People to hire: peopleNeeded less the people on the team, never below 0. */
  toHire: number;
}

/**
 * Whether the team can do the work booked. Everyone is counted at full speed.
 *
 * @param people technicians on the team
 * @param bookedBudgetedHours the budgeted hours of every job booked in the period
 * @param hoursEach budgeted hours one technician gives in the period (40 for a week)
 */
export function teamCapacity(people: number, bookedBudgetedHours: number, hoursEach = WEEKLY_BUDGETED_HOURS_PER_TECH): TeamCapacity {
  const team = Math.max(0, people);
  const budgeted = tenth(team * hoursEach);
  const productive = productiveHours(budgeted);
  const booked = productiveHours(bookedBudgetedHours);
  const perPerson = hoursEach * PRODUCTIVE_SHARE;
  const peopleNeeded = perPerson > 0 ? Math.ceil(booked / perPerson - 1e-9) : 0;
  return {
    budgetedHours: budgeted,
    productiveHours: productive,
    bookedProductiveHours: booked,
    load: productive > 0 ? Math.round((booked / productive) * 100) / 100 : booked > 0 ? Infinity : 0,
    peopleNeeded,
    toHire: Math.max(0, peopleNeeded - team),
  };
}

/** 6.7 reads as "6.7 hrs", 1 as "1 hr". */
export function hoursLabel(hours: number): string {
  const n = tenth(hours);
  return `${n % 1 ? n.toFixed(1) : n} ${n === 1 ? "hr" : "hrs"}`;
}
