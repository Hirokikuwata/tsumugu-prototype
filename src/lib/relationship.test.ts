import { describe, expect, it } from "vitest";
import { computeStage } from "./relationship";

const day = (n: number): Date => new Date(2026, 10, n);

describe("computeStage", () => {
  it("starts as new", () => {
    expect(computeStage({ interactionCount: 1, learnedKnowledgeCount: 0, sharedEventsCount: 0, firstInteractionAt: day(1), lastInteractionAt: day(1) })).toBe("new");
  });

  it("does not advance on message volume alone", () => {
    expect(computeStage({ interactionCount: 200, learnedKnowledgeCount: 0, sharedEventsCount: 0, firstInteractionAt: day(1), lastInteractionAt: day(20) })).toBe("new");
  });

  it("becomes familiar once the user contributes", () => {
    expect(computeStage({ interactionCount: 8, learnedKnowledgeCount: 1, sharedEventsCount: 0, firstInteractionAt: day(1), lastInteractionAt: day(1) })).toBe("familiar");
  });

  it("requires contributions over multiple days to become close", () => {
    const base = { interactionCount: 30, learnedKnowledgeCount: 3, sharedEventsCount: 2 };
    expect(computeStage({ ...base, firstInteractionAt: day(1), lastInteractionAt: day(1) })).toBe("familiar");
    expect(computeStage({ ...base, firstInteractionAt: day(1), lastInteractionAt: day(5) })).toBe("close");
  });
});
