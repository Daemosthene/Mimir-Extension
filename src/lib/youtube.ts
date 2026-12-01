// YouTube: summarize a video from its captions instead of the page's text.

export function isYouTubeVideo(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)\./, "");
    return host === "youtube.com" && (u.pathname === "/watch" || u.pathname.startsWith("/shorts/"));
  } catch {
    return false;
  }
}

interface Json3 {
  events?: Array<{ segs?: Array<{ utf8?: string }> }>;
}

/** Plain text from YouTube's "json3" caption format. */
export function parseJson3Transcript(data: Json3 | null | undefined): string {
  const lines: string[] = [];
  for (const event of data?.events ?? []) {
    const line = (event.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
    if (line) lines.push(line);
  }
  return lines.join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
}

/** Picks the best caption track: the preferred language, then manual over auto ("asr"). */
export function pickCaptionTrack<T extends { languageCode?: string; kind?: string; baseUrl?: string }>(
  tracks: readonly T[],
  preferred: readonly string[] = ["en"]
): T | undefined {
  const usable = tracks.filter((t) => t.baseUrl);
  const score = (t: T) => {
    const lang = (t.languageCode ?? "").toLowerCase();
    const langRank = preferred.findIndex((p) => lang === p || lang.startsWith(`${p}-`));
    return (langRank < 0 ? 100 : langRank * 2) + (t.kind === "asr" ? 1 : 0);
  };
  return [...usable].sort((a, b) => score(a) - score(b))[0];
}

/**
 * Runs in the YouTube page's MAIN world (via scripting.executeScript). Self-contained: no imports.
 * Opens the video's transcript panel ("Show transcript") and reads it; if that isn't
 * possible, tries the caption track directly. Returns null when the video has no transcript.
 */
export async function readYouTubeCaptionsInPage(
  preferred: string[]
): Promise<{ json3?: unknown; panelText?: string; title: string; openedPanel?: boolean; selected?: boolean; unreadable?: boolean } | null> {
  type Track = { baseUrl?: string; languageCode?: string; kind?: string };
  const w = window as unknown as {
    ytInitialPlayerResponse?: { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } }; videoDetails?: { videoId?: string } };
  };
  const title = document.title.replace(/ - YouTube$/, "");
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const SEGMENTS = [
    "ytd-transcript-segment-renderer .segment-text",
    "transcript-segment-view-model .yt-core-attributed-string",
    "ytd-transcript-segment-renderer yt-formatted-string"
  ].join(", ");
  const readPanel = () =>
    [...document.querySelectorAll(SEGMENTS)].map((el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "").filter(Boolean);

  // 1. The transcript panel: already open, or opened from the description's "Show transcript" button.
  let segments = readPanel();
  let openedPanel = false;
  if (!segments.length) {
    const findButton = () =>
      document.querySelector<HTMLElement>("ytd-video-description-transcript-section-renderer button") ??
      [...document.querySelectorAll<HTMLElement>("ytd-watch-metadata button, ytd-structured-description-content-renderer button, #description button")].find((b) =>
        /transcript/i.test(`${b.getAttribute("aria-label") ?? ""} ${b.textContent ?? ""}`));
    let button = findButton();
    if (!button) {
      // The button sits inside the collapsed description on most layouts.
      document.querySelector<HTMLElement>("#description-inline-expander #expand, ytd-text-inline-expander #expand, tp-yt-paper-button#expand")?.click();
      await sleep(400);
      button = findButton();
    }
    if (button) {
      button.click();
      openedPanel = true;
      for (let waited = 0; waited < 8000 && !segments.length; waited += 250) {
        await sleep(250);
        segments = readPanel();
      }
    }
  }
  if (segments.length) {
    // Select the whole transcript on the page, so the user sees exactly what Mimir is summarizing.
    let selected = false;
    try {
      const rows = document.querySelectorAll("ytd-transcript-segment-renderer, transcript-segment-view-model");
      const first = rows[0];
      const last = rows[rows.length - 1];
      if (first && last) {
        first.scrollIntoView({ block: "nearest" });
        const range = document.createRange();
        range.setStartBefore(first);
        range.setEndAfter(last);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        selected = Boolean(selection?.toString().trim());
      }
    } catch {
      // Selecting is only for show; the text below is what's sent.
    }
    return { panelText: segments.join(" "), title, openedPanel, selected };
  }

  // 2. The caption track itself (works when YouTube serves it without extra tokens).
  const player = document.getElementById("movie_player") as unknown as { getPlayerResponse?: () => typeof w.ytInitialPlayerResponse } | null;
  const response = player?.getPlayerResponse?.() ?? w.ytInitialPlayerResponse;
  const tracks = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const rank = (t: Track) => {
    const lang = (t.languageCode ?? "").toLowerCase();
    const i = preferred.findIndex((p) => lang === p || lang.startsWith(`${p}-`));
    return (i < 0 ? 100 : i * 2) + (t.kind === "asr" ? 1 : 0);
  };
  const track = tracks.filter((t) => t.baseUrl).sort((a, b) => rank(a) - rank(b))[0];
  if (track?.baseUrl) {
    try {
      const url = new URL(track.baseUrl, location.href);
      url.searchParams.set("fmt", "json3");
      const res = await fetch(url.href, { credentials: "include" });
      const text = await res.text();
      if (res.ok && text.trim()) return { json3: JSON.parse(text), title };
    } catch {
      // no usable captions
    }
  }
  // The panel opened but its text couldn't be read: the user can highlight it instead.
  return openedPanel ? { title, openedPanel, unreadable: true } : null;
}

/**
 * Transcript text as copied or selected from YouTube's transcript panel, without the
 * timestamps between lines ("0:01", "1:02:03", "2 minutes, 5 seconds").
 */
export function cleanTranscriptText(text: string): string {
  const timestamp = /^\s*(\d{1,2}:)?\d{1,2}:\d{2}\s*$/;
  const spoken = /^\s*\d+\s+(hours?|minutes?|seconds?)(,\s*\d+\s+(hours?|minutes?|seconds?))*\s*$/i;
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !timestamp.test(line) && !spoken.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** MAIN world: the video's title and description, for videos without a transcript. Self-contained. */
export function readYouTubeDescriptionInPage(): { title: string; description: string } {
  const title = document.title.replace(/ - YouTube$/, "");
  const el = document.querySelector<HTMLElement>("ytd-watch-metadata #description-inline-expander, ytd-watch-metadata #description, #description");
  const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? "";
  const description = (el?.innerText ?? "").replace(/\s+\n/g, "\n").trim() || meta;
  return { title, description };
}
