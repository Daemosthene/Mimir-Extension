// What kind of page the active tab is, for the popup's "this page" card.
import { isPdfUrl } from "./pdf";
import { isYouTubeVideo } from "./youtube";

export type PageKind = "youtube" | "pdf" | "web" | "restricted";

export interface PageInfo {
  kind: PageKind;
  /** The tab title, or the host name when there's no title. */
  title: string;
  /** Host name without "www.", for web pages and PDFs. */
  host: string;
}

/** Sites Chrome never lets extensions read, even with activeTab. */
const BLOCKED_HOSTS = ["chromewebstore.google.com", "chrome.google.com"];

export function describePage(url: string | undefined, title: string | undefined): PageInfo {
  let parsed: URL | null;
  try {
    parsed = url ? new URL(url) : null;
  } catch {
    parsed = null;
  }
  const host = parsed?.hostname.replace(/^www\./, "") ?? "";
  const cleanTitle = (title ?? "").trim() || host;

  if (!parsed || !/^https?:$/.test(parsed.protocol) || BLOCKED_HOSTS.includes(parsed.hostname)) {
    // file:// PDFs and pages aren't readable either (see pdfLocalFile).
    return { kind: "restricted", title: cleanTitle, host };
  }
  if (isYouTubeVideo(url)) return { kind: "youtube", title: cleanTitle.replace(/\s+-\s+YouTube$/, ""), host };
  if (isPdfUrl(url)) return { kind: "pdf", title: cleanTitle, host };
  return { kind: "web", title: cleanTitle, host };
}
