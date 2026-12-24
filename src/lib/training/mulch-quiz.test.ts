import { describe, expect, it } from "vitest";

import { MULCH_QUIZ, gradeMulchQuiz, isMulchJob, shuffledChoices } from "./mulch-quiz";

const allRight = Object.fromEntries(MULCH_QUIZ.map((q) => [q.id, q.choices[0]]));

describe("mulch quiz", () => {
  it("passes only when every answer is right", () => {
    expect(gradeMulchQuiz(allRight)).toMatchObject({ passed: true, score: MULCH_QUIZ.length, missed: [] });
    const one = gradeMulchQuiz({ ...allRight, average: "21 ft" });
    expect(one.passed).toBe(false);
    expect(one.missed).toEqual([{ id: "average", question: MULCH_QUIZ.find((q) => q.id === "average")!.question, right: "7 ft" }]);
  });

  it("counts an unanswered question as missed", () => {
    const rest = { ...allRight };
    delete rest.average;
    expect(gradeMulchQuiz(rest).score).toBe(MULCH_QUIZ.length - 1);
  });

  it("keeps every choice when it mixes the order, and doesn't always put the right one first", () => {
    for (const q of MULCH_QUIZ) expect([...shuffledChoices(q)].sort()).toEqual([...q.choices].sort());
    expect(MULCH_QUIZ.some((q) => shuffledChoices(q)[0] !== q.choices[0])).toBe(true);
  });

  it("spots mulch work in a job's areas", () => {
    expect(isMulchJob([{ serviceLabel: "Bed cleanup", scopeText: "Edge and mulch the front beds" }])).toBe(true);
    expect(isMulchJob([{ serviceLabel: "Mulch install" }])).toBe(true);
    expect(isMulchJob([{ serviceLabel: "Salting", scopeText: "Driveway and walks" }])).toBe(false);
  });
});
