import { describe, expect, it } from "vitest";

import { readAnswer, ruleAnswer, standingAnswer, transcriptText } from "./proposal-answer";

describe("proposal answers", () => {
  it("reads clear written answers by rule", () => {
    expect(ruleAnswer("Let's do it!")?.answer).toBe("yes");
    expect(ruleAnswer("We went with someone else")?.answer).toBe("no");
    expect(ruleAnswer("No thanks")?.answer).toBe("no");
  });
  it("leaves objections to the AI, never a no", () => {
    expect(ruleAnswer("Too expensive for us right now")).toBeNull();
    expect(ruleAnswer("let me think about it")).toBeNull();
    expect(ruleAnswer("Thanks!")?.answer).toBe("no_answer");
  });
  it("a yes or no without their words is no answer", () => {
    expect(readAnswer('{"answer":"no","reason":"price","quote":""}')?.answer).toBe("no_answer");
    expect(readAnswer('{"answer":"yes","reason":"","quote":"go ahead"}')).toEqual({ answer: "yes", reason: "No reason given.", quote: "go ahead" });
    expect(readAnswer("not json")).toBeNull();
  });
  it("the latest clear answer stands", () => {
    const rows = [
      { answer: "no" as const, source_at: "2026-12-20T10:00:00Z" },
      { answer: "yes" as const, source_at: "2026-12-22T10:00:00Z" },
      { answer: "no_answer" as const, source_at: "2026-12-23T10:00:00Z" },
    ];
    expect(standingAnswer(rows)?.answer).toBe("yes");
    expect(standingAnswer([{ answer: "no_answer" as const, source_at: "x" }])).toBeNull();
  });
  it("turns a transcript into speaker lines in order", () => {
    expect(transcriptText([{ sentenceIndex: 1, mediaChannel: 2, transcript: "We'll pass." }, { sentenceIndex: 0, mediaChannel: 1, transcript: "Any thoughts?" }])).toBe("Speaker 1: Any thoughts?\nSpeaker 2: We'll pass.");
  });
});
