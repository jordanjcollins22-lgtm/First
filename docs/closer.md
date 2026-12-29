# The AI closer

Jordan, Dec 29 2026: marketing captures every lead with all its data and hands
it to **one AI closer**. The closer's job is to close it. Once closed, it goes
to operations (Jace is building the operations AI).

## What it works

| Case | Where it comes from | What the closer does |
|---|---|---|
| Lead, no proposal yet | `lead_handoffs` (filled by the lead capture systems) | Gets what's missing (address, what they want, photos), nudges on days 1, 3 and 7, then hands it to be priced (`team_task`, step `PRICE`). |
| Sent proposal | `job_proposals` status `sent` (one per person: the newest) | Follows up until a yes or a no, answers every reply, handles objections, closes it won or lost. |

Code: `src/lib/closer/` (pure rules: `cadence.ts`, `sort-reply.ts`,
`messages.ts`, `plan.ts`; AI wording: `brain.ts`), runner
`src/lib/data/closer.ts`, cron `/api/cron/closer` every 5 minutes (migration
0413), review screen `/triggers?tab=closer`.

## Follow-up cadence (proposal sent)

At most 1 automated message a day, 8 AM to 8 PM ET, no Sundays or big holidays.

- Hot: T1 text an hour after the first open; day 1 Jace calls (text if no answer); day 3 email.
- Warm: day 5 text (smaller first step), day 8 call + text (timing), day 11 email (what's included), day 14 text "reply 1, 2 or 3".
- Weekly: days 21, 28, 35, 45 (45 = last "close it out?").
- Monthly after that, tied to the season, until they answer.
- Special: opened again after 3+ quiet days = "any questions?" text; Christmas lights after Dec 25 = one "save your spot for next year" text, then monthly; 60+ days old = one reactivation; expired = task to refresh the price.

## Replies

Any reply pauses the sequence for 2 days. Sorted by rule first, then the AI
fits the wording (Gemini, `lib/gemini-text.ts`). If no AI answers, the
playbook words go as written.

- STOP / don't text me / remove me: stop everything, tag no-outreach (always by rule, never the AI's call).
- Yes (or "1" after the close-out): pay link.
- Price, think about it, spouse, other quotes, too much: the matching objection answer (Acknowledge, Associate, Ask), then a short track on days 2, 5, 10.
- Maybe later (or "2"): pre-book them, then monthly.
- Soft no (or "3"): ONE objection try; a second no closes it lost.
- Hired someone else: one gracious note, closed lost.
- Questions and anything unclear: AI drafts, Jace answers.

## One sender rule

A client only ever hears from one system.

- Capture systems send only the first touch (`lead_handoffs.sender = 'capture'`); after the handoff the closer is the only sender.
- One case per person: a lead whose person already has a sent proposal is worked through the proposal.
- **Test mode (`CLOSER_MODE` unset = shadow):** the closer saves what it would do in `closer_decisions` and sends nothing; today's automations keep running.
- **Switch-on (only with Jordan's OK):** add sending, then turn off the old proposal follow-up sequence (`client-reminders` `proposal_follow_up`), the communicator/auto-reply answers to people the closer owns, and the GHL drips listed in project memory `communicator-ai.md`.

## Hand-off to operations

A won case is a `closer_decisions` row with `action = 'close_won'` (step
`WON`), `case_id` = the proposal id and `job_id` = the job. The operations
AI reads from there:

- `jobs` (by `job_id`) and `job_proposals` (by `case_id`): scope, options and add-ons the client ticked, price, payment status (`paid_at`), the day the client picked (`client_chosen_day`).
- `properties` / `customers`: address, contact.
- `closer_decisions` for that case: the whole conversation history and anything promised.
- `lead_handoffs` (by `job_id` / `proposal_token`): where the lead came from; the operations side sets its status to `handed_to_ops` when it takes the job.

The contract documents (01 Agreement to 09 Review) are not part of this and
do not change without Jordan's OK.

## Text consent (Maryland Stop the Spam Calls Act)

Automated sales texts need prior express written consent (`src/lib/closer/consent.ts`).

- A reply to a message they just sent us goes either way.
- An unprompted follow-up text goes only when `client_consent` (sms) or `lead_handoffs.sms_consent` is `granted`: a ticked box that names automated texts, or their YES to "OK to text you about your quote?". A Facebook comment or DM asking for a quote is not text consent.
- Without consent: by email if we have one, otherwise a person follows up by hand (Jace's hand-dialed calls are fine).
- `revoked` (STOP): no texts at all except the unsubscribe confirmation.
- Lead capture fills `sms_consent`, `consent_source`, `consent_text`, `consent_at`, `consent_link` on the handoff and upserts `client_consent`.

Not legal advice: confirm with a lawyer before switch-on.
