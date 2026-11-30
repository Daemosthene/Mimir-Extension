// Safe rendering of model output. Everything is escaped first, then a small
// markdown subset is applied, so model text can never become live HTML.

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Inline formatting on an already-escaped line. */
function inline(line: string): string {
  return line
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>");
}

const HEADING_TAGS = { 1: "h2", 2: "h3", 3: "h4" } as const;

/** Line-based renderer: headings, bullet and numbered lists, inline emphasis/code. */
export function renderMarkdown(text: string): string {
  let html = "";
  let list: "ul" | "ol" | null = null;
  const openList = (kind: "ul" | "ol") => {
    if (list === kind) return;
    closeList();
    html = html.replace(/<br>$/, "");
    html += `<${kind}>`;
    list = kind;
  };
  const closeList = () => {
    if (list) html += `</${list}>`;
    list = null;
  };

  for (const line of escapeHtml(text).split(/\r?\n/)) {
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    const bullet = /^[-*] (.+)$/.exec(line);
    const numbered = /^\d+[.)] (.+)$/.exec(line);

    if (heading) {
      closeList();
      html = html.replace(/<br>$/, "");
      const tag = HEADING_TAGS[heading[1]!.length as 1 | 2 | 3];
      html += `<${tag}>${inline(heading[2]!)}</${tag}>`;
    } else if (bullet) {
      openList("ul");
      html += `<li>${inline(bullet[1]!)}</li>`;
    } else if (numbered) {
      openList("ol");
      html += `<li>${inline(numbered[1]!)}</li>`;
    } else {
      closeList();
      html += `${inline(line)}<br>`;
    }
  }
  closeList();
  return html.replace(/<br>$/, "");
}
