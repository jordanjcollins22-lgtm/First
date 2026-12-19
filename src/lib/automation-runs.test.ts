import { describe, expect, it } from "vitest";

import {
  adLeadPasser,
  bookingPassers,
  flowStatus,
  hiringPasser,
  leadQuotePasser,
  MESSAGE_FLOWS,
  messagePassers,
  plainReason,
  stepCounts,
  windowFor,
  type AdLeadRow,
  type MessageLogRow,
  type Passer,
} from "@/lib/automation-runs";

const passer = (key: string, at: string, failed: boolean): Passer => ({
  key,
  name: key,
  startedAt: at,
  steps: [{ label: "Sent", at, state: failed ? "failed" : "done", note: failed ? "Broke" : undefined }],
});

describe("flowStatus", () => {
  it("is failing when the newest ones all failed", () => {
    const people = [passer("a", "2026-12-01T10:00:00Z", true), passer("b", "2026-12-01T09:00:00Z", true), passer("c", "2026-11-01T09:00:00Z", true)];
    expect(flowStatus("on", people)).toEqual({ status: "failing", statusNote: "The last 3 all failed: Broke" });
    expect(flowStatus("on", [...people, passer("d", "2026-10-01T09:00:00Z", false)]).status).toBe("on");
  });
  it("stays on when the newest one worked", () => {
    const people = [passer("a", "2026-12-01T10:00:00Z", false), passer("b", "2026-12-01T09:00:00Z", true)];
    expect(flowStatus("on", people).status).toBe("on");
  });
  it("leaves off and setup alone", () => {
    expect(flowStatus("setup", [passer("a", "2026-12-01T10:00:00Z", true), passer("b", "2026-12-01T09:00:00Z", true)]).status).toBe("setup");
  });
});

describe("plainReason", () => {
  it("says what the error means", () => {
    expect(plainReason("400 {\"error\":{\"message\":\"Your credit balance is too low to access the Anthropic API.\"}}")).toMatch(/out of credit/);
    expect(plainReason("not_approved_in_time")).toBe("Waited for a yes that never came");
    expect(plainReason("Not approved in time.")).toBe("Waited for a yes that never came");
    expect(plainReason(null)).toBeUndefined();
  });
});

describe("windowFor", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it("defaults to 30 days and takes only the windows on offer", () => {
    expect(windowFor(undefined, now).days).toBe(30);
    expect(windowFor("7", now).since?.toISOString()).toBe("2026-11-25T12:00:00.000Z");
    expect(windowFor("all", now)).toEqual({ days: null, since: null });
    expect(windowFor("12", now).days).toBe(30);
  });
});

describe("hiringPasser", () => {
  it("follows an Indeed applicant from the email to the video", () => {
    const p = hiringPasser(
      { id: "i1", name: "Sam", position: "technician", status: "sent", detail: null, created_at: "2026-11-01T10:00:00Z", applicant_id: "a1", reminded_at: "2026-11-02T10:00:00Z" },
      { id: "a1", name: "Sam Lee", position: "technician", stage: "video_submitted", source: "indeed", created_at: "2026-11-02T12:00:00Z", video_submitted_at: "2026-11-02T13:00:00Z", reviewed_at: null, interview_at: null, decided_at: null },
      []
    );
    expect(p.name).toBe("Sam Lee · technician");
    expect(p.steps.map((s) => s.label)).toEqual(["Indeed email in", "Link sent", "1-day reminder", "Applied", "Video in"]);
    expect(p.href).toBe("/admin/hiring/a1");
  });
  it("marks a link that bounced as failed", () => {
    const p = hiringPasser({ id: "i1", name: "Sam", position: null, status: "failed", detail: "bounced", created_at: "2026-11-01T10:00:00Z", applicant_id: null, reminded_at: null }, null, []);
    expect(p.steps[1]).toMatchObject({ label: "Link sent", state: "failed" });
  });
  it("ends a screened-out application at the decision", () => {
    const p = hiringPasser(null, { id: "a2", name: "Al", position: null, stage: "screened_out", source: "site", created_at: "2026-11-02T12:00:00Z", video_submitted_at: null, reviewed_at: null, interview_at: null, decided_at: null }, []);
    expect(p.steps.at(-1)).toMatchObject({ label: "Decision", state: "skipped", note: "Didn't pass the questions" });
  });
});

describe("leadQuotePasser", () => {
  it("shows a lead the AI couldn't price as failed at pricing, then Jace texted", () => {
    const p = leadQuotePasser({ id: "q", contact_name: "Pat", phone: null, source: "lights", price_cents: null, status: "failed", error: "credit balance is too low", decided_by: null, decided_at: null, decline_reason: null, approver_texted_at: "2026-12-01T10:00:01Z", created_at: "2026-12-01T10:00:00Z" });
    expect(p.steps.map((s) => `${s.label}:${s.state}`)).toEqual(["Lead in:done", "Priced:failed", "Jace texted:done"]);
  });
  it("follows a priced lead to the reply", () => {
    const p = leadQuotePasser({ id: "q", contact_name: "Pat", phone: null, source: null, price_cents: 45000, status: "sent", error: null, decided_by: "Jace", decided_at: "2026-12-01T11:00:00Z", decline_reason: null, approver_texted_at: "2026-12-01T10:00:01Z", created_at: "2026-12-01T10:00:00Z" });
    expect(p.steps.map((s) => s.label)).toEqual(["Lead in", "Priced", "Jace texted", "Yes or No", "Reply sent"]);
    expect(p.steps[1].note).toBe("$450");
  });
});

describe("adLeadPasser", () => {
  const base: AdLeadRow = { id: "l", source: "meta", name: "Kim", phone: null, form_name: "Lights", submitted_at: "2026-11-30T10:00:00Z", created_at: "2026-11-30T10:00:01Z", updated_at: "2026-11-30T10:01:00Z", in_harford: true, status: "paid", price_cents: 30000, sms_sent: true, email_sent: true, accepted_notified_at: "2026-11-30T12:00:00Z", paid_notified_at: "2026-11-30T13:00:00Z", error: null, is_test: false };
  it("walks a paid lead through every step once", () => {
    expect(adLeadPasser(base).steps.map((s) => s.label)).toEqual(["Lead in", "In Harford", "Priced", "Proposal sent", "Accepted", "Paid"]);
  });
  it("stops an out-of-area lead at the Harford check", () => {
    const p = adLeadPasser({ ...base, in_harford: false, status: "declined_area", price_cents: null, sms_sent: false, email_sent: false, accepted_notified_at: null, paid_notified_at: null });
    expect(p.steps.map((s) => `${s.label}:${s.state}`)).toEqual(["Lead in:done", "In Harford:skipped"]);
  });
});

describe("messagePassers", () => {
  const row = (over: Partial<MessageLogRow>): MessageLogRow => ({ id: Math.random().toString(), customer_id: "c1", channel: "email", kind: "evaluation_booked", reference_id: "job1", dedupe_key: null, status: "sent", skip_reason: null, detail: null, created_at: "2026-11-01T10:00:00Z", ...over });
  const evals = MESSAGE_FLOWS.find((f) => f.id === "evaluation-emails")!;
  it("puts one visit's emails on one person, in order", () => {
    const { people } = messagePassers(
      evals,
      [
        row({ dedupe_key: "evaluation_sequence:job1:day_before:email", created_at: "2026-11-03T10:00:00Z" }),
        row({ dedupe_key: "evaluation_confirmed:job1:0:email" }),
        row({ dedupe_key: "evaluation_sequence:job1:morning_of:email", status: "failed", detail: "no_provider", created_at: "2026-11-04T10:00:00Z" }),
      ],
      new Map([["c1", "Dana"]])
    );
    expect(people).toHaveLength(1);
    expect(people[0].name).toBe("Dana");
    expect(people[0].steps.map((s) => `${s.label}:${s.state}`)).toEqual(["Booking confirmation:done", "Day before:done", "Morning of:failed"]);
  });
  it("names follow-up steps by day and sorts them", () => {
    const spec = MESSAGE_FLOWS.find((f) => f.id === "proposal-follow-ups")!;
    const { steps } = messagePassers(spec, [row({ dedupe_key: "proposal_follow_up:p1:168:email" }), row({ dedupe_key: "proposal_follow_up:p1:72:email" })], new Map());
    expect(steps).toEqual(["Day 3 email", "Day 7 email"]);
  });
});

describe("bookingPassers", () => {
  it("names a visitor once they became a lead, and keeps the rest anonymous", () => {
    const people = bookingPassers(
      [
        { id: "v1", created_at: "2026-12-01T10:00:00Z", booked_at: null, booked_job_id: null, variant: null },
        { id: "v2", created_at: "2026-12-01T11:00:00Z", booked_at: null, booked_job_id: null, variant: null },
      ],
      [
        { visit_id: "v1", job_id: null, step: "map_opened", created_at: "2026-12-01T10:01:00Z" },
        { visit_id: "v1", job_id: "j1", step: "lead", created_at: "2026-12-01T10:05:00Z" },
      ],
      new Map([["j1", "Robin"]])
    );
    expect(people[0]).toMatchObject({ name: "Robin", anonymous: false });
    expect(people[0].steps.map((s) => s.label)).toEqual(["Opened the page", "Used the map", "Became a lead"]);
    expect(people[1].anonymous).toBe(true);
  });
});

describe("stepCounts", () => {
  it("counts who reached and who failed at each step", () => {
    const counts = stepCounts({ id: "x", name: "x", group: "Leads", what: "", steps: ["Sent", "Opened"], status: "on", people: [passer("a", "2026-12-01T10:00:00Z", false), passer("b", "2026-12-01T10:00:00Z", true)] });
    expect(counts).toEqual([
      { label: "Sent", reached: 1, failed: 1, skipped: 0 },
      { label: "Opened", reached: 0, failed: 0, skipped: 0 },
    ]);
  });
});
