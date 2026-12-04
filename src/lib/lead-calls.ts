/** How a call to a lead went (Sales › Leads › Call). */
export const CALL_OUTCOMES = [
  { key: "talked", label: "Talked" },
  { key: "wants_visit", label: "Wants a visit or price" },
  { key: "call_back", label: "Call back" },
  { key: "no_answer", label: "No answer" },
  { key: "left_message", label: "Left a message" },
  { key: "not_interested", label: "Not interested" },
] as const;

export type CallOutcome = (typeof CALL_OUTCOMES)[number]["key"];

export const outcomeLabel = (k: string) => CALL_OUTCOMES.find((o) => o.key === k)?.label ?? k;

export interface LeadCall {
  at: string;
  outcome: CallOutcome;
  note: string | null;
  callbackOn: string | null;
  by: string | null;
}
