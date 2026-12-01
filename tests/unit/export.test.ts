import { describe, expect, it } from "vitest";
import { parseFlashcards, slugify, toAnkiFile, toMarkdown } from "@/lib/export";

describe("toMarkdown", () => {
  it("includes title, linked source, result and the chat", () => {
    const md = toMarkdown(
      {
        action: "Summarize",
        result: "- Point one",
        source: { title: "Cells [101]", url: "https://example.test/a", fromSelection: false },
        createdAt: Date.UTC(2026, 10, 29, 9, 30),
        messages: [{ role: "user", content: "Why?" }, { role: "assistant", content: "Because." }]
      },
      { title: "Summarize" }
    );
    expect(md).toContain("# Summarize");
    expect(md).toContain("[Cells 101](https://example.test/a)");
    expect(md).toContain("2026-11-29 09:30");
    expect(md).toContain("- Point one");
    expect(md).toContain("**You:** Why?");
    expect(md).toContain("**Mimir:** Because.");
  });
});

describe("flashcards", () => {
  it("parses tab-separated, pipe-separated and Q/A formats", () => {
    expect(parseFlashcards("What is ATP?\tEnergy currency\n2. Organelle?\tMitochondrion")).toEqual([
      ["What is ATP?", "Energy currency"],
      ["Organelle?", "Mitochondrion"]
    ]);
    expect(parseFlashcards("Question | Answer\nCapital of France? | Paris")).toEqual([["Capital of France?", "Paris"]]);
    expect(parseFlashcards("**Q:** What is DNA?\n**A:** Genetic material\nQ: 2+2?\nA: 4")).toEqual([
      ["What is DNA?", "Genetic material"],
      ["2+2?", "4"]
    ]);
    expect(parseFlashcards("Just a paragraph of text.")).toEqual([]);
  });

  it("writes Anki's tab-separated import format", () => {
    const file = toAnkiFile([["Front\twith tab", "Back\nline two"]]);
    expect(file).toBe("#separator:tab\n#html:true\nFront with tab\tBack<br>line two\n");
  });
});

describe("slugify", () => {
  it("makes safe file names", () => {
    expect(slugify("Summarize: Cells 101 — Ünïcode!")).toBe("summarize-cells-101-unicode");
    expect(slugify("!!!")).toBe("mimir");
  });
});
