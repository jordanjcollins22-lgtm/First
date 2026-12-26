/**
 * The mulch bed quiz a technician passes before their first mulch job,
 * right after the training video. The questions follow the mulch bed SOP:
 * leaves out, trim, weeds, a proper edge, rake it all out, 3 inches of mulch
 * kept off stems (2 in winter), blow it clean, and how to find a bed's average width.
 *
 * A pass is every answer right. A wrong answer shows the right one and the
 * technician takes it again.
 */
export const MULCH_MODULE = "mulch_beds";
export const MULCH_VIDEO_PATH = "/training/mulch-beds.mp4";

export interface QuizQuestion {
  id: string;
  question: string;
  /** The first choice is the right one; the page shows them in a mixed order. */
  choices: [string, string, string];
}

export const MULCH_QUIZ: QuizQuestion[] = [
  { id: "first", question: "The bed is full of leaves and the bushes need trimming. What comes first?", choices: ["Blow out the leaves", "Trim the bushes", "Spread the mulch"] },
  { id: "trim", question: "When do you trim the bushes?", choices: ["Before any mulch goes down", "After the mulch is spread", "Whenever there's time"] },
  { id: "edge", question: "What does a proper edge look like?", choices: ["Straight down about 4 inches, a flat bottom, then angled back up into the bed", "A shallow V", "No edge, the mulch holds itself in"] },
  { id: "utility", question: "You see a utility flag next to the bed. What do you do?", choices: ["Hand tools only within 18 inches, and call the office before cutting a new edge", "Run the edger right over it", "Pull the flag out"] },
  { id: "cleanup", question: "What happens to the weeds, cut sod and clippings?", choices: ["Raked out and hauled off before mulching", "Buried under the mulch", "Left on the lawn"] },
  { id: "average", question: "You measured a bed's width at 6, 8 and 7 ft. What's the average width?", choices: ["7 ft", "21 ft", "8 ft"] },
  { id: "calculator", question: "What goes into the mulch calculator?", choices: ["The length and the average width", "The widest spot only", "A guess of the bed's size"] },
  { id: "depth", question: "How deep does mulch go?", choices: ["3 inches in spring and summer, 2 inches in fall and winter", "1 inch all year", "6 inches all year"] },
  { id: "stems", question: "How close can mulch get to stems, trunks and the house?", choices: ["2 inches away", "Piled up against them", "It doesn't matter"] },
  { id: "last", question: "What's the last step?", choices: ["Blow off the lawn, walks and driveway", "Leave right after spreading", "Hose the mulch down"] },
];

/** The choices of one question in a fixed mixed order, so the right answer isn't always first. */
export function shuffledChoices(q: QuizQuestion): string[] {
  let h = 0;
  for (const c of q.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const order = [[0, 1, 2], [1, 0, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0]][h % 6];
  return order.map((i) => q.choices[i]);
}

export interface QuizResult {
  score: number;
  total: number;
  passed: boolean;
  /** Each missed question with its right answer. */
  missed: { id: string; question: string; right: string }[];
}

export function gradeMulchQuiz(answers: Record<string, string>): QuizResult {
  const missed = MULCH_QUIZ.filter((q) => answers[q.id] !== q.choices[0]).map((q) => ({ id: q.id, question: q.question, right: q.choices[0] }));
  const total = MULCH_QUIZ.length;
  return { score: total - missed.length, total, passed: missed.length === 0, missed };
}

/** Whether a job has mulch work in it, from its areas' service, scope and details. */
export function isMulchJob(zones: { serviceLabel?: string | null; scopeText?: string | null; details?: string[] }[]): boolean {
  return zones.some((z) => /mulch/i.test([z.serviceLabel ?? "", z.scopeText ?? "", ...(z.details ?? [])].join(" ")));
}
