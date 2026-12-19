/**
 * The partner's Team section (Jordan 2026-12-18, the roofer's bottlenecks:
 * role duplication, a real sales team, hiring technicians).
 *
 * - Roles: a playbook per role (what they do + the steps) and who's in it,
 *   so a role can be handed to a new person quickly.
 * - Sales team: reps who run the inspections. New bookings go to the rep
 *   with the fewest upcoming ones; each rep has a color on the schedule.
 * - Technicians: an applicant pipeline (manual until Indeed is linked).
 *
 * Kept as one jsonb document on booking_partners.team.
 */

export interface TeamRole {
  id: string;
  name: string;
  does: string;
  steps: string[];
  people: string[];
}

export interface SalesRep {
  id: string;
  name: string;
  phone: string;
  color: string;
}

export const APPLICANT_STAGES = ["Applied", "Called", "Interview", "Ride-along", "Hired", "Not a fit"] as const;
export type ApplicantStage = (typeof APPLICANT_STAGES)[number];

export interface Applicant {
  id: string;
  name: string;
  phone: string;
  role: string;
  stage: ApplicantStage;
  notes: string;
  addedAt: string;
}

export interface PartnerTeam {
  roles: TeamRole[];
  reps: SalesRep[];
  applicants: Applicant[];
}

/** Rep colors, in the order new reps get them. */
export const REP_COLORS = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#0891b2", "#db2777", "#4b5563", "#65a30d"];
export const UNASSIGNED_COLOR = "#a3a3a3";

export const DEFAULT_ROLES: TeamRole[] = [
  {
    id: "owner",
    name: "Owner",
    does: "Runs the company: money, hiring, partners, and anything that doesn't have an owner yet.",
    steps: ["Check the schedule every morning", "Review closed jobs and money in each week", "Hire for the role that's holding you back"],
    people: [],
  },
  {
    id: "sales",
    name: "Sales rep",
    does: "Runs the free inspections that come in through the booking page, and closes the job.",
    steps: ["Call or text the client the day before", "Inspect the roof and take photos", "Go over options and financing / insurance", "Send the estimate the same day", "Follow up in 2 days if no answer"],
    people: [],
  },
  {
    id: "crew-lead",
    name: "Crew lead",
    does: "Runs the job site: crew, materials, safety, quality, and the final walk-through.",
    steps: ["Confirm materials are on site the day before", "Safety talk and tie-off check", "Photos before, during and after", "Clean-up and magnet sweep", "Final walk-through with the client"],
    people: [],
  },
  {
    id: "tech",
    name: "Roofing technician",
    does: "Tear-off, install and repairs, following the crew lead.",
    steps: ["Show up on time with your gear", "Follow the crew lead's plan", "Keep the site clean all day"],
    people: [],
  },
  {
    id: "office",
    name: "Office / scheduling",
    does: "Answers calls and texts, keeps the schedule, orders materials, sends invoices.",
    steps: ["Answer every call and text within 5 minutes", "Confirm tomorrow's inspections and jobs", "Order materials for next week's jobs", "Send invoices when jobs close"],
    people: [],
  },
];

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const list = (v: unknown, max: number, each: number) =>
  Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean).slice(0, max) : [];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Whatever is saved, made safe; nothing saved yet gives the starter roles. */
export function mergeTeam(raw: unknown): PartnerTeam {
  const r = obj(raw);
  const roles = Array.isArray(r.roles)
    ? r.roles.map(obj).map((x) => ({
        id: str(x.id, 40) || newId(),
        name: str(x.name, 60),
        does: str(x.does, 500),
        steps: list(x.steps, 30, 200),
        people: list(x.people, 30, 80),
      })).filter((x) => x.name).slice(0, 30)
    : DEFAULT_ROLES;
  const reps = Array.isArray(r.reps)
    ? r.reps.map(obj).map((x, i) => ({
        id: str(x.id, 40) || newId(),
        name: str(x.name, 80),
        phone: str(x.phone, 40),
        color: typeof x.color === "string" && COLOR_RE.test(x.color) ? x.color : REP_COLORS[i % REP_COLORS.length],
      })).filter((x) => x.name).slice(0, 30)
    : [];
  const applicants = Array.isArray(r.applicants)
    ? r.applicants.map(obj).map((x) => ({
        id: str(x.id, 40) || newId(),
        name: str(x.name, 80),
        phone: str(x.phone, 40),
        role: str(x.role, 60),
        stage: (APPLICANT_STAGES as readonly string[]).includes(x.stage as string) ? (x.stage as ApplicantStage) : "Applied",
        notes: str(x.notes, 1000),
        addedAt: str(x.addedAt, 30),
      })).filter((x) => x.name).slice(0, 300)
    : [];
  return { roles, reps, applicants };
}

/** The rep a new booking goes to: the one with the fewest upcoming bookings (ties: first listed). */
export function nextRep(reps: SalesRep[], upcomingByRep: Record<string, number>): SalesRep | null {
  let best: SalesRep | null = null;
  for (const rep of reps)
    if (!best || (upcomingByRep[rep.id] ?? 0) < (upcomingByRep[best.id] ?? 0)) best = rep;
  return best;
}
