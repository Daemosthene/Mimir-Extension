import { describe, expect, it } from "vitest";
import { iconPathsFor, packIconPaths, PACKS, PACK_KEYS, resolveAppearance } from "@/lib/appearance";
import { contrast, THEME_COLORS } from "@/lib/theme";

describe("theme packs", () => {
  for (const key of PACK_KEYS) {
    const pack = PACKS[key];
    it(`${key}: every text colour meets WCAG AA on every surface`, () => {
      for (const bg of [pack.bg, pack.surface, pack.surface2]) {
        for (const fg of [pack.text, pack.text2, pack.text3, pack.danger, pack.success]) {
          expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`${key}: every accent colour stays readable`, () => {
      for (const theme of Object.keys(THEME_COLORS)) {
        const { palette } = resolveAppearance({ theme, themePack: key, isProUser: true });
        for (const bg of [pack.bg, pack.surface, pack.surface2]) {
          expect(contrast(palette.text, bg), `${theme} accent on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(palette.fill, palette.onFill)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe("resolveAppearance", () => {
  it("gives Pro users their pack, custom colour and animations", () => {
    const a = resolveAppearance({ themePack: "midnight", customAccent: "#FF66AA", isProUser: true });
    expect(a.packKey).toBe("midnight");
    expect(a.customAccent).toBe("#ff66aa");
    expect(a.palette.accent).toBe("#ff66aa");
    expect(a.motion).toBe(true);
  });

  it("lets Pro users turn animations off", () => {
    expect(resolveAppearance({ animations: false, isProUser: true }).motion).toBe(false);
  });

  it("falls back to Classic, the theme colour and no animations without Pro", () => {
    const a = resolveAppearance({ theme: "green", themePack: "midnight", customAccent: "#ff66aa", animations: true, isProUser: false });
    expect(a.packKey).toBe("classic");
    expect(a.customAccent).toBeNull();
    expect(a.palette.accent).toBe(THEME_COLORS.green.toLowerCase());
    expect(a.motion).toBe(false);
  });

  it("ignores values that aren't real settings", () => {
    const a = resolveAppearance({ themePack: "neon", customAccent: "red", isProUser: true });
    expect(a.packKey).toBe("classic");
    expect(a.customAccent).toBeNull();
  });

  it("keeps a custom colour readable even when it's very light or very dark", () => {
    for (const hex of ["#ffffff", "#000000", "#ffff00", "#101010"]) {
      for (const key of PACK_KEYS) {
        const { palette, pack } = resolveAppearance({ themePack: key, customAccent: hex, isProUser: true });
        expect(contrast(palette.text, pack.surface2), `${hex} on ${key}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("pack icons", () => {
  it("each Pro pack has its own icon set; Classic follows the theme colour", () => {
    expect(iconPathsFor(resolveAppearance({ themePack: "midnight", isProUser: true }))?.[48]).toBe("/icons/pack-midnight-48.png");
    expect(iconPathsFor(resolveAppearance({ themePack: "parchment", isProUser: true }))?.[16]).toBe("/icons/pack-parchment-16.png");
    expect(iconPathsFor(resolveAppearance({ theme: "green", isProUser: true }))?.[32]).toBe("/icons/green-32.png");
  });

  it("a custom colour overrides the pack's icon (it's drawn instead)", () => {
    expect(iconPathsFor(resolveAppearance({ themePack: "forest", customAccent: "#ff66aa", isProUser: true }))).toBeNull();
  });

  it("without Pro, the pack icons fall back to the theme colour's", () => {
    expect(iconPathsFor(resolveAppearance({ theme: "teal", themePack: "nord", isProUser: false }))?.[48]).toBe("/icons/teal-48.png");
  });

  it("every pack has all four icon sizes on disk", async () => {
    const { existsSync } = await import("node:fs");
    for (const key of PACK_KEYS) {
      for (const path of Object.values(packIconPaths(key))) expect(existsSync(`public${path}`), path).toBe(true);
    }
  });
});

describe("pack accents and badges", () => {
  it("a Pro pack's own accent wins over the Theme color", () => {
    const a = resolveAppearance({ theme: "red", themePack: "forest", isProUser: true });
    expect(a.palette.accent).toBe(PACKS.forest.accent);
  });

  it("a custom colour still wins over the pack's accent", () => {
    expect(resolveAppearance({ themePack: "forest", customAccent: "#ff66aa", isProUser: true }).palette.accent).toBe("#ff66aa");
  });

  it("Classic keeps using the Theme color", () => {
    expect(resolveAppearance({ theme: "teal", isProUser: true }).palette.accent).toBe(THEME_COLORS.teal);
  });

  for (const key of PACK_KEYS) {
    it(`${key}: the Pro badge text is readable, and the badge stands out from the header`, () => {
      const pack = PACKS[key];
      expect(contrast(pack.badgeFg, pack.badgeBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(pack.badgeBg, pack.bg)).toBeGreaterThanOrEqual(3);
    });
  }
});
