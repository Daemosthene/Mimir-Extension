// Exports: Markdown for any result, and an Anki-importable file for flashcards.
import type { HistoryEntry } from "./history";

export function slugify(text: string, fallback = "mimir"): string {
  const slug = text.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 60);
  return slug || fallback;
}

/** A self-contained Markdown document for a result (and its follow-up chat). */
export function toMarkdown(
  entry: Pick<HistoryEntry, "action" | "result" | "source" | "createdAt" | "messages">,
  { title, sourceLabel = "Source", askedLabel = "You", answerLabel = "Mimir" }: { title: string; sourceLabel?: string; askedLabel?: string; answerLabel?: string }
): string {
  const lines = [`# ${title}`, ""];
  if (entry.source?.url) {
    const name = (entry.source.title || entry.source.url).replace(/[[\]]/g, "");
    lines.push(`> ${sourceLabel}: [${name}](${entry.source.url})  `);
  }
  lines.push(`> ${new Date(entry.createdAt).toISOString().slice(0, 16).replace("T", " ")}`, "");
  if (entry.result) lines.push(entry.result.trim(), "");
  for (const m of entry.messages ?? []) {
    lines.push(`**${m.role === "user" ? askedLabel : answerLabel}:** ${m.content.trim()}`, "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export type Flashcard = [front: string, back: string];

const clean = (s: string) => s.replace(/^\s*(?:\d+[.)]\s*|[-*]\s*)/, "").replace(/^\*\*|\*\*$/g, "").trim();

/**
 * Pulls question/answer pairs out of the Flashcard Generator's output. The server
 * asks for tab-separated lines, but models sometimes answer "Q: … / A: …" or
 * "question | answer" instead, so all three are accepted.
 */
export function parseFlashcards(text: string): Flashcard[] {
  const cards: Flashcard[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const sep = line.includes("\t") ? "\t" : line.includes(" | ") ? " | " : null;
    if (sep) {
      const [front, ...rest] = line.split(sep);
      const back = rest.join(" ").trim();
      if (front && back && !/^question$/i.test(clean(front))) cards.push([clean(front), clean(back)]);
      continue;
    }
    const q = /^(?:\*\*)?(?:q|question)\s*[:.]\s*(?:\*\*)?\s*(.+)$/i.exec(line);
    const a = lines[i + 1] && /^(?:\*\*)?(?:a|answer)\s*[:.]\s*(?:\*\*)?\s*(.+)$/i.exec(lines[i + 1]!);
    if (q && a) {
      cards.push([clean(q[1]!), clean(a[1]!)]);
      i++;
    }
  }
  return cards;
}

/** Anki "Import File" format: tab-separated, HTML allowed (newlines → <br>). */
export function toAnkiFile(cards: readonly Flashcard[]): string {
  const field = (s: string) => s.replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  return ["#separator:tab", "#html:true", ...cards.map(([f, b]) => `${field(f)}\t${field(b)}`)].join("\n") + "\n";
}

/** Saves text as a file from an extension page (no downloads permission needed). */
export function downloadText(filename: string, text: string, type = "text/markdown;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
