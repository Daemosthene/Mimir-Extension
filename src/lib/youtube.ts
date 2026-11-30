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
 * Runs in the YouTube page's MAIN world (via scripting.executeScript) so it can read
 * the player data and fetch captions same-origin. Self-contained: no imports.
 * Returns the raw json3 caption data, or the open transcript panel's text, or null.
 */
export async function readYouTubeCaptionsInPage(preferred: string[]): Promise<{ json3?: unknown; panelText?: string; title: string } | null> {
  type Track = { baseUrl?: string; languageCode?: string; kind?: string };
  const w = window as unknown as {
    ytInitialPlayerResponse?: { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } }; videoDetails?: { videoId?: string } };
  };
  const player = document.getElementById("movie_player") as unknown as { getPlayerResponse?: () => typeof w.ytInitialPlayerResponse } | null;
  const response = player?.getPlayerResponse?.() ?? w.ytInitialPlayerResponse;
  const title = document.title.replace(/ - YouTube$/, "");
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
      // fall through to the transcript panel
    }
  }

  // Fallback: the "Show transcript" panel, if the user has it open.
  const segments = [...document.querySelectorAll("ytd-transcript-segment-renderer .segment-text")]
    .map((el) => el.textContent?.trim() ?? "")
    .filter(Boolean);
  if (segments.length) return { panelText: segments.join(" "), title };
  return null;
}
