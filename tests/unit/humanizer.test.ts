import { describe, expect, it } from "vitest";
import { AcademicTextHumanizer } from "@/lib/humanizer";

// Deterministic "random": always 0 → every probability check passes, first option chosen.
const always = () => 0;

describe("AcademicTextHumanizer", () => {
  it("expands contractions and keeps capitalisation", () => {
    const h = new AcademicTextHumanizer({ random: () => 0.99 });
    expect(h.expandContractions("I'm sure they're done. Won't stop.")).toBe("I am sure they are done. Will not stop.");
  });

  it("adds a transition when the dice say so, and not twice", () => {
    const h = new AcademicTextHumanizer({ pTransition: 1, random: always });
    expect(h.addTransition("The test passed.")).toBe("Moreover, the test passed.");
    expect(h.addTransition("Moreover, the test passed.")).toBe("Moreover, the test passed.");
  });

  it("rewrites whole texts without throwing and keeps every sentence", () => {
    const h = new AcademicTextHumanizer({ pPassive: 1, pSynonym: 1, pTransition: 0, random: always });
    const out = h.humanizeText("It's a big problem. We can't ignore it.", { passive: true, synonyms: true });
    expect(out).toMatch(/is not|cannot|can not/i);
    expect(out.split(/[.!?]/).filter((s) => s.trim()).length).toBe(2);
    expect(out).toContain("issue"); // "problem" → first synonym; "big" is under 4 letters
  });
});
