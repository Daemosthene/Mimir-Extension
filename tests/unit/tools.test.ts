import { describe, expect, it } from "vitest";
import { buildRequestBody, gateName, isGated, isMultipleChoiceQuestion, minTextLength, promptAction } from "@/lib/tools";

describe("gating", () => {
  it("treats every prompt action as Enter Prompt", () => {
    for (const action of ["Essay Response", "Answer MCQ", "Generate Essay", "Enter Prompt"]) {
      expect(gateName(action)).toBe("Enter Prompt");
      expect(isGated(action)).toBe(true);
    }
  });

  it("keeps the core free tools ungated", () => {
    for (const tool of ["Summarize", "Explain Like I'm 5", "Translate Text", "Definition"]) {
      expect(isGated(tool)).toBe(false);
    }
  });
});

describe("buildRequestBody", () => {
  it("adds tool options and only sets stream when asked", () => {
    expect(buildRequestBody("Summarize", "t")).toEqual({ action: "Summarize", text: "t", mode: "concise", includeKeywords: true });
    expect(buildRequestBody("Translate Text", "t", { stream: true })).toMatchObject({ stream: true, targetLanguage: "en" });
  });
});

describe("multiple-choice detection", () => {
  it("spots lettered options and true/false questions", () => {
    expect(isMultipleChoiceQuestion("Which is a mammal?\nA. Shark\nB. Whale\nC. Trout")).toBe(true);
    expect(isMultipleChoiceQuestion("True or false: the sun is a star.")).toBe(true);
    expect(promptAction("Write an essay about rivers.")).toBe("Essay Response");
    expect(promptAction("Pick one:\nA. x\nB. y\nC. z")).toBe("Answer MCQ");
  });
});

describe("minTextLength", () => {
  it("lets Definition and Translate work on a single short word", () => {
    expect(minTextLength("Definition")).toBe(1);
    expect(minTextLength("Translate Text")).toBe(1);
  });
  it("needs a phrase for other tools, matching the server", () => {
    expect(minTextLength("Summarize")).toBe(10);
    expect(minTextLength("Custom")).toBe(10);
    expect(minTextLength("AI Detector")).toBe(50);
  });
});
