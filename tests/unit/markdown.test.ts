import { describe, expect, it } from "vitest";
import { escapeHtml, renderMarkdown } from "@/lib/markdown";

describe("escapeHtml", () => {
  it("escapes every HTML-significant character", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;"
    );
  });
});

describe("renderMarkdown", () => {
  it("never lets model output become live HTML", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> **hi** <script>bad()</script>');
    expect(html).not.toMatch(/<img|<script/);
    expect(html).toContain("<strong>hi</strong>");
  });

  it("renders headings, emphasis, code and lists", () => {
    const html = renderMarkdown("## Title\nSome *em* and `code`\n- one\n- two\n1. first\n2. second");
    expect(html).toContain("<h3>Title</h3>");
    expect(html).toContain("<em>em</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
  });

  it("doesn't add a blank line after block elements", () => {
    expect(renderMarkdown("## Title\nBody")).toBe("<h3>Title</h3>Body");
  });
});
