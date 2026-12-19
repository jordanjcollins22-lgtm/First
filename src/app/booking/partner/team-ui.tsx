"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronDown, Pencil, Phone, Plus, Trash2 } from "lucide-react";

import { saveTeam } from "@/lib/actions/partner-schedule-actions";
import type { PartnerBooking } from "@/lib/data/partner-booking-data";
import { isOpenVisit } from "@/lib/partner-booking";
import {
  APPLICANT_STAGES,
  newId,
  REP_COLORS,
  type Applicant,
  type ApplicantStage,
  type PartnerTeam,
  type TeamRole,
} from "@/lib/partner-team";

const field = "w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 outline-none focus:border-neutral-500";
type Section = "roles" | "sales" | "techs";

/** Team: role playbooks, the sales team, and the technician pipeline. */
export function TeamEditor({ team: start, bookings, today, color, demo }: { team: PartnerTeam; bookings: PartnerBooking[]; today: string; color: string; demo: boolean }) {
  const router = useRouter();
  const [team, setTeam] = useState(start);
  const [section, setSection] = useState<Section>("roles");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startT] = useTransition();
  const change = (next: PartnerTeam) => {
    setTeam(next);
    setDirty(true);
    setMsg(null);
  };
  const save = () =>
    startT(async () => {
      if (demo) return setMsg({ ok: true, text: "Preview: changes aren't saved." });
      const res = await saveTeam(team);
      setMsg(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.message });
      if (res.ok) {
        setDirty(false);
        router.refresh();
      }
    });

  const tabs: { key: Section; label: string }[] = [
    { key: "roles", label: "Roles" },
    { key: "sales", label: "Sales team" },
    { key: "techs", label: "Technicians" },
  ];

  return (
    <div className="space-y-4 pb-20">
      <div className="flex gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSection(t.key)}
            className="flex-1 rounded-full border px-3 py-1.5 text-sm font-semibold"
            style={section === t.key ? { background: color, borderColor: color, color: "#fff" } : { borderColor: "#d4d4d4", color: "#404040", background: "#fff" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {section === "roles" && <Roles team={team} change={change} color={color} />}
      {section === "sales" && <Sales team={team} change={change} bookings={bookings} today={today} color={color} />}
      {section === "techs" && <Techs team={team} change={change} color={color} today={today} />}

      {(dirty || msg) && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-200 bg-white/95 p-3 backdrop-blur">
          <div className="mx-auto flex w-full max-w-xl items-center gap-3">
            <span className={`flex-1 text-sm ${msg && !msg.ok ? "text-red-600" : "text-neutral-600"}`}>{msg ? msg.text : "You have unsaved changes."}</span>
            {dirty && (
              <button type="button" disabled={pending} onClick={save} className="rounded-xl px-5 py-2.5 font-bold text-white disabled:opacity-50" style={{ background: color }}>
                {pending ? "Saving…" : "Save team"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type Edit = { team: PartnerTeam; change: (t: PartnerTeam) => void; color: string };

/* ------------------------------------------------------------------ roles */

function Roles({ team, change, color }: Edit) {
  const [editing, setEditing] = useState<string | null>(null);
  const setRole = (id: string, patch: Partial<TeamRole>) =>
    change({ ...team, roles: team.roles.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const empty = team.roles.filter((r) => r.people.length === 0).length;
  return (
    <div className="space-y-3">
      {empty > 0 && (
        <p className="text-sm font-semibold text-red-700">
          {empty} role{empty === 1 ? " has" : "s have"} nobody in {empty === 1 ? "it" : "them"} yet.
        </p>
      )}
      {team.roles.map((r) =>
        editing === r.id ? (
          <section key={r.id} className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
            <input className={`${field} font-bold`} value={r.name} onChange={(e) => setRole(r.id, { name: e.target.value })} placeholder="Role name" />
            <textarea className={`${field} min-h-16`} value={r.does} onChange={(e) => setRole(r.id, { does: e.target.value })} placeholder="What this role does" />
            <label className="block text-sm font-semibold text-neutral-700">
              Steps (one per line)
              <textarea className={`${field} mt-1 min-h-28`} value={r.steps.join("\n")} onChange={(e) => setRole(r.id, { steps: e.target.value.split("\n") })} />
            </label>
            <label className="block text-sm font-semibold text-neutral-700">
              Who&apos;s in it (comma between names)
              <input className={`${field} mt-1`} value={r.people.join(", ")} onChange={(e) => setRole(r.id, { people: e.target.value.split(",").map((x) => x.trimStart()) })} />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded-xl py-2 font-semibold text-white"
                style={{ background: color }}
                onClick={() => {
                  setRole(r.id, { steps: r.steps.map((x) => x.trim()).filter(Boolean), people: r.people.map((x) => x.trim()).filter(Boolean) });
                  setEditing(null);
                }}
              >
                Done
              </button>
              <button
                type="button"
                className="rounded-xl border border-neutral-300 px-4 py-2 text-sm font-semibold text-red-700"
                onClick={() => {
                  if (window.confirm(`Remove the ${r.name || "new"} role?`)) change({ ...team, roles: team.roles.filter((x) => x.id !== r.id) });
                }}
              >
                Remove
              </button>
            </div>
          </section>
        ) : (
          <details key={r.id} className="group rounded-2xl bg-white shadow-sm">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-neutral-900">{r.name}</span>
                <span className={`block truncate text-sm ${r.people.length ? "text-neutral-500" : "font-semibold text-red-700"}`}>
                  {r.people.length ? r.people.join(", ") : "Nobody yet"}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-neutral-100 px-4 pb-4 pt-3">
              {r.does && <p className="text-sm text-neutral-700">{r.does}</p>}
              {r.steps.length > 0 && (
                <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-neutral-800">
                  {r.steps.map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              )}
              <button type="button" onClick={() => setEditing(r.id)} className="mt-3 flex items-center gap-1 text-sm font-semibold text-neutral-600">
                <Pencil className="h-3.5 w-3.5" /> Edit role
              </button>
            </div>
          </details>
        ),
      )}
      <button
        type="button"
        onClick={() => {
          const id = newId();
          change({ ...team, roles: [...team.roles, { id, name: "New role", does: "", steps: [], people: [] }] });
          setEditing(id);
        }}
        className="flex w-full items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-neutral-300 py-3 font-semibold text-neutral-600"
      >
        <Plus className="h-4 w-4" /> Add a role
      </button>
    </div>
  );
}

/* ------------------------------------------------------------ sales team */

function Sales({ team, change, bookings, today, color }: Edit & { bookings: PartnerBooking[]; today: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const live = bookings.filter((b) => b.status !== "cancelled");
  const stats = (id: string | null) => {
    const mine = live.filter((b) => b.assignedTo === id);
    return {
      upcoming: mine.filter((b) => isOpenVisit(b.status) && b.date >= today).length,
      inspected: mine.filter((b) => !isOpenVisit(b.status)).length,
      sold: mine.filter((b) => b.status === "sold").length,
    };
  };
  const none = stats(null);
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-500">New bookings go to the rep with the fewest upcoming visits.</p>
      {team.reps.map((r) => {
        const s = stats(r.id);
        return (
          <section key={r.id} className="rounded-2xl bg-white p-4 shadow-sm" style={{ borderLeft: `5px solid ${r.color}` }}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-neutral-900">{r.name}</h3>
                {r.phone && (
                  <a href={`tel:${r.phone}`} className="flex items-center gap-1 text-sm text-neutral-600"><Phone className="h-3.5 w-3.5" /> {r.phone}</a>
                )}
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="color"
                  aria-label="Rep color"
                  value={r.color}
                  onChange={(e) => change({ ...team, reps: team.reps.map((x) => (x.id === r.id ? { ...x, color: e.target.value } : x)) })}
                  className="h-8 w-9 rounded border border-neutral-200"
                />
                <button
                  type="button"
                  aria-label="Remove rep"
                  onClick={() => {
                    if (window.confirm(`Remove ${r.name} from the sales team?`)) change({ ...team, reps: team.reps.filter((x) => x.id !== r.id) });
                  }}
                  className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <p className="mt-2 text-sm text-neutral-700">
              <strong>{s.upcoming}</strong> upcoming · <strong>{s.inspected}</strong> inspected · <strong>{s.sold}</strong> sold
            </p>
          </section>
        );
      })}
      {none.upcoming > 0 && (
        <p className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-700">{none.upcoming} upcoming booking{none.upcoming === 1 ? " has" : "s have"} no rep yet.</p>
      )}
      <AddBox label="Add a sales rep">
        <input className={field} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={field} placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button
          type="button"
          disabled={name.trim().length < 2}
          onClick={() => {
            const used = new Set(team.reps.map((r) => r.color));
            const nextColor = REP_COLORS.find((c) => !used.has(c)) ?? REP_COLORS[team.reps.length % REP_COLORS.length];
            change({ ...team, reps: [...team.reps, { id: newId(), name: name.trim(), phone: phone.trim(), color: nextColor }] });
            setName("");
            setPhone("");
          }}
          className="w-full rounded-xl py-2.5 font-semibold text-white disabled:opacity-50"
          style={{ background: color }}
        >
          Add rep
        </button>
      </AddBox>
    </div>
  );
}

/* ----------------------------------------------------------- technicians */

const STAGE_COLORS: Record<ApplicantStage, string> = {
  Applied: "#6b7280",
  Called: "#2563eb",
  Interview: "#9333ea",
  "Ride-along": "#d97706",
  Hired: "#16a34a",
  "Not a fit": "#dc2626",
};

function Techs({ team, change, color, today }: Edit & { today: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState(team.roles.find((r) => /tech/i.test(r.name))?.name ?? team.roles[0]?.name ?? "");
  const [filter, setFilter] = useState<ApplicantStage | "all">("all");
  const setApplicant = (id: string, patch: Partial<Applicant>) =>
    change({ ...team, applicants: team.applicants.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  const shown = team.applicants.filter((a) => filter === "all" || a.stage === filter);
  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {(["all", ...APPLICANT_STAGES] as const).map((st) => {
          const n = st === "all" ? team.applicants.length : team.applicants.filter((a) => a.stage === st).length;
          const on = filter === st;
          const c = st === "all" ? "#171717" : STAGE_COLORS[st];
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className="shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold"
              style={on ? { background: c, borderColor: c, color: "#fff" } : { borderColor: "#e5e5e5", color: "#404040", background: "#fff" }}
            >
              {st === "all" ? "All" : st} {n}
            </button>
          );
        })}
      </div>
      {shown.length === 0 && <p className="rounded-2xl bg-white p-4 text-sm text-neutral-600 shadow-sm">No applicants {filter === "all" ? "yet" : `at ${filter}`}.</p>}
      {shown.map((a) => (
        <section key={a.id} className="rounded-2xl bg-white p-4 shadow-sm" style={{ borderLeft: `5px solid ${STAGE_COLORS[a.stage]}` }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-bold text-neutral-900">{a.name}</h3>
              <div className="truncate text-sm text-neutral-500">
                {a.role || "No role picked"}
                {a.phone && (
                  <>
                    {" · "}
                    <a href={`tel:${a.phone}`} className="text-neutral-700 underline-offset-2 hover:underline">{a.phone}</a>
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Remove applicant"
              onClick={() => {
                if (window.confirm(`Remove ${a.name}?`)) change({ ...team, applicants: team.applicants.filter((x) => x.id !== a.id) });
              }}
              className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <select
              aria-label="Stage"
              className="rounded-lg border bg-white px-2 py-1.5 text-sm font-semibold"
              style={{ borderColor: STAGE_COLORS[a.stage], color: STAGE_COLORS[a.stage] }}
              value={a.stage}
              onChange={(e) => setApplicant(a.id, { stage: e.target.value as ApplicantStage })}
            >
              {APPLICANT_STAGES.map((st) => <option key={st}>{st}</option>)}
            </select>
            <input
              aria-label="Notes"
              className="min-w-0 flex-1 rounded-lg border border-transparent px-2 py-1.5 text-sm text-neutral-700 placeholder:text-neutral-400 focus:border-neutral-300 focus:outline-none"
              placeholder="Add a note"
              value={a.notes}
              onChange={(e) => setApplicant(a.id, { notes: e.target.value })}
            />
          </div>
        </section>
      ))}
      <p className="text-xs text-neutral-500">Add applicants by hand until Indeed is linked; then they show up here on their own.</p>
      <AddBox label="Add an applicant">
        <input className={field} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={field} placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <select className={field} value={role} onChange={(e) => setRole(e.target.value)}>
          {team.roles.map((r) => <option key={r.id}>{r.name}</option>)}
        </select>
        <button
          type="button"
          disabled={name.trim().length < 2}
          onClick={() => {
            change({ ...team, applicants: [{ id: newId(), name: name.trim(), phone: phone.trim(), role, stage: "Applied", notes: "", addedAt: today }, ...team.applicants] });
            setName("");
            setPhone("");
          }}
          className="w-full rounded-xl py-2.5 font-semibold text-white disabled:opacity-50"
          style={{ background: color }}
        >
          Add applicant
        </button>
      </AddBox>
    </div>
  );
}

/** A dashed "+ Add …" button that opens its form in place. */
function AddBox({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-neutral-300 py-3 font-semibold text-neutral-600"
      >
        <Plus className="h-4 w-4" /> {label}
      </button>
    );
  return (
    <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-neutral-900">{label}</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-neutral-500">
          Close
        </button>
      </div>
      {children}
    </section>
  );
}
