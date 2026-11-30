// Every locale must have exactly the English keys and the same $1/$2 substitutions,
// and every key the code uses must exist.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POPUP_TOOLS, TOOL_IDS } from "@/lib/tools";

const root = path.resolve(__dirname, "../..");
const localesDir = path.join(root, "public/_locales");
type Messages = Record<string, { message: string }>;
const load = (code: string): Messages => JSON.parse(readFileSync(path.join(localesDir, code, "messages.json"), "utf8"));
const en = load("en");
const codes = readdirSync(localesDir);
const subs = (s: string) => (s.match(/\$\d/g) ?? []).sort().join(",");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(path.join(dir, e.name)) : /\.(ts|html)$/.test(e.name) ? [path.join(dir, e.name)] : []
  );
}

describe("locales", () => {
  it("ships at least English plus four translations", () => {
    expect(codes).toEqual(expect.arrayContaining(["en", "es", "fr", "de", "pt_BR"]));
  });

  for (const code of codes) {
    it(`${code} has the same keys and substitutions as English`, () => {
      const messages = load(code);
      expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
      for (const [key, { message }] of Object.entries(en)) {
        expect(subs(messages[key]!.message), `${code}.${key}`).toBe(subs(message));
      }
    });
  }

  it("has every key the code and manifest use", () => {
    const used = new Set<string>();
    const text = sourceFiles(path.join(root, "src")).map((f) => readFileSync(f, "utf8")).join("\n")
      + readFileSync(path.join(root, "wxt.config.ts"), "utf8");
    for (const m of text.matchAll(/\bt\("([A-Za-z0-9_]+)"/g)) used.add(m[1]!);
    for (const m of text.matchAll(/data-i18n(?:-[a-z-]+)?="([A-Za-z0-9_]+)"/g)) used.add(m[1]!);
    for (const m of text.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(m[1]!);
    for (const id of new Set(Object.values(TOOL_IDS))) used.add(`tool_${id}`);
    for (const tool of POPUP_TOOLS) used.add(`tooldesc_${TOOL_IDS[tool.name]}`);
    const missing = [...used].filter((key) => !(key in en));
    expect(missing).toEqual([]);
  });
});
