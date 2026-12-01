import { describe, expect, it } from "vitest";
import { textStats } from "@/lib/text-stats";

describe("textStats", () => {
  it("counts nothing in empty text", () => {
    expect(textStats("   \n ")).toEqual({ words: 0, characters: 4, readingMinutes: 0 });
  });

  it("counts words across spaces and line breaks", () => {
    const stats = textStats("The mitochondria\nis the  powerhouse of the cell.");
    expect(stats.words).toBe(8);
    expect(stats.readingMinutes).toBe(1);
  });

  it("estimates reading time at about 200 words a minute", () => {
    expect(textStats("word ".repeat(1000)).readingMinutes).toBe(5);
  });

  it("counts characters, not UTF-16 code units", () => {
    expect(textStats("café 👍").characters).toBe(6);
  });
});
