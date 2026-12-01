import { describe, expect, it } from "vitest";
import { describePage } from "@/lib/page-kind";

describe("describePage", () => {
  it("recognises YouTube videos and drops the ' - YouTube' suffix", () => {
    expect(describePage("https://www.youtube.com/watch?v=abc", "Lecture 6 - YouTube"))
      .toEqual({ kind: "youtube", title: "Lecture 6", host: "youtube.com" });
  });

  it("recognises PDFs", () => {
    expect(describePage("https://example.edu/notes/week1.pdf", "week1.pdf").kind).toBe("pdf");
  });

  it("treats other http(s) pages as web pages, with the host shown without www", () => {
    expect(describePage("https://www.example.edu/bio", "How photosynthesis works"))
      .toEqual({ kind: "web", title: "How photosynthesis works", host: "example.edu" });
  });

  it("falls back to the host when the tab has no title", () => {
    expect(describePage("https://example.edu/", "").title).toBe("example.edu");
  });

  it("marks pages extensions can't read as restricted", () => {
    expect(describePage("chrome://extensions/", "Extensions").kind).toBe("restricted");
    expect(describePage("https://chromewebstore.google.com/detail/x", "Store").kind).toBe("restricted");
    expect(describePage("file:///C:/notes.pdf", "notes.pdf").kind).toBe("restricted");
    expect(describePage(undefined, undefined).kind).toBe("restricted");
  });
});
