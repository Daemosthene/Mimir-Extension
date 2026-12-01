import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64, extractPdfText, isPdfUrl, looksLikePdf, originPattern, pdfFileName } from "@/lib/pdf";
// @ts-expect-error -- plain JS test helper
import { makePdf } from "../fixtures/make-pdf.mjs";

const require = createRequire(import.meta.url);
// Node needs pdf.js's "legacy" build; the extension uses the modern one.
const load = () => import("pdfjs-dist/legacy/build/pdf.mjs") as never;
const workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")).href;

describe("PDF helpers", () => {
  it("recognises PDF URLs", () => {
    expect(isPdfUrl("https://example.com/papers/cells.pdf")).toBe(true);
    expect(isPdfUrl("https://example.com/viewer?file=/docs/a.PDF")).toBe(true);
    expect(isPdfUrl("https://example.com/article")).toBe(false);
    expect(isPdfUrl("chrome://settings")).toBe(false);
    expect(isPdfUrl(undefined)).toBe(false);
  });

  it("builds the per-site permission pattern and a file name", () => {
    expect(originPattern("https://docs.example.com:8443/a/b.pdf?x=1")).toBe("https://docs.example.com:8443/*");
    expect(pdfFileName("https://example.com/papers/Cell%20biology.pdf")).toBe("Cell biology.pdf");
  });
});

describe("extractPdfText", () => {
  it("reads every page of a real PDF", async () => {
    const pdf = makePdf([["Mitochondria make ATP.", "They are organelles."], ["Page two talks about ribosomes."]]);
    const { text, pages, truncated } = await extractPdfText(new Uint8Array(pdf), { load, workerSrc });
    expect(pages).toBe(2);
    expect(truncated).toBe(false);
    expect(text).toContain("Mitochondria make ATP.");
    expect(text).toContain("ribosomes");
  });

  it("stops at the page limit and says so", async () => {
    const pdf = makePdf([["One"], ["Two"], ["Three"]]);
    const { text, truncated } = await extractPdfText(new Uint8Array(pdf), { load, workerSrc, maxPages: 2 });
    expect(truncated).toBe(true);
    expect(text).toContain("Two");
    expect(text).not.toContain("Three");
  });
});

describe("PDF bytes over runtime messages", () => {
  it("survive a base64 round trip, including large files", () => {
    const bytes = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it("recognise a real PDF and reject an HTML error page", () => {
    expect(looksLikePdf(new TextEncoder().encode("%PDF-1.7\n..."))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode("<!doctype html><title>Sign in</title>"))).toBe(false);
  });
});
