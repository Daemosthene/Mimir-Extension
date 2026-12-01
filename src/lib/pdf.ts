// PDFs. Chrome's PDF viewer can't be scripted by extensions, so Mimir downloads
// the file itself (after asking for permission to that site) and extracts the
// text locally with pdf.js. Nothing is uploaded except what the chosen tool sends.

export function isPdfUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (!/^(https?|file):$/.test(u.protocol)) return false;
    return /\.pdf$/i.test(u.pathname) || /[?&](file|url|src)=[^&]*\.pdf\b/i.test(u.search);
  } catch {
    return false;
  }
}

/** The host-permission pattern to request for a PDF's site. */
export function originPattern(url: string): string {
  const u = new URL(url);
  return `${u.protocol}//${u.host}/*`;
}

export function pdfFileName(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() || "document.pdf");
  } catch {
    return "document.pdf";
  }
}

export const PDF_MAX_BYTES = 30 * 1024 * 1024;
/** How long the background may take to download a PDF. */
export const PDF_FETCH_TIMEOUT_MS = 45_000;

/** Bytes -> base64, in chunks (runtime messages carry JSON, not ArrayBuffers). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Quick check that downloaded bytes really are a PDF (they start with "%PDF-"). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}
export const PDF_MAX_PAGES = 80;
export const PDF_MAX_CHARS = 200_000;

interface TextItem { str?: string; hasEOL?: boolean }
interface PdfModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; verbosity?: number }): {
    promise: Promise<{ numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: TextItem[] }> }> }>;
    destroy(): Promise<void>;
  };
}

/** Plain text from a PDF's bytes. `load` supplies pdf.js (lazy-loaded in the extension). */
export async function extractPdfText(
  data: ArrayBuffer | Uint8Array,
  { load, workerSrc, maxPages = PDF_MAX_PAGES, maxChars = PDF_MAX_CHARS }: { load: () => Promise<PdfModule>; workerSrc?: string; maxPages?: number; maxChars?: number }
): Promise<{ text: string; pages: number; truncated: boolean }> {
  const pdfjs = await load();
  if (workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  // verbosity 0: we only need text, so pdf.js's font warnings are noise.
  const task = pdfjs.getDocument({ data: data instanceof Uint8Array ? data : new Uint8Array(data), isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  const parts: string[] = [];
  let length = 0;
  let truncated = doc.numPages > maxPages;
  try {
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const text = items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      if (text) {
        parts.push(text);
        length += text.length;
      }
      if (length >= maxChars) {
        truncated = truncated || n < doc.numPages;
        break;
      }
    }
  } finally {
    await task.destroy();
  }
  return { text: parts.join("\n\n").slice(0, maxChars), pages: doc.numPages, truncated };
}
