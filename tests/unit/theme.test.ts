import { describe, expect, it } from "vitest";
import { contrast, paletteFor, THEME_COLORS } from "@/lib/theme";

describe("paletteFor", () => {
  for (const theme of Object.keys(THEME_COLORS)) {
    it(`${theme}: button text and accent text meet WCAG AA`, () => {
      const p = paletteFor(theme);
      expect(contrast(p.fill, p.onFill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.text, "#2e2e2e")).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("keeps an already-accessible colour unchanged", () => {
    expect(paletteFor("darkblue").fill).toBe(THEME_COLORS.darkblue);
  });
});
