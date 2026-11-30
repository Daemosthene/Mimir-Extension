import { describe, expect, it } from "vitest";
import { isYouTubeVideo, parseJson3Transcript, pickCaptionTrack } from "@/lib/youtube";

describe("youtube", () => {
  it("recognises video pages only", () => {
    expect(isYouTubeVideo("https://www.youtube.com/watch?v=abc")).toBe(true);
    expect(isYouTubeVideo("https://m.youtube.com/watch?v=abc")).toBe(true);
    expect(isYouTubeVideo("https://www.youtube.com/shorts/abc")).toBe(true);
    expect(isYouTubeVideo("https://www.youtube.com/")).toBe(false);
    expect(isYouTubeVideo("https://notyoutube.com/watch?v=x")).toBe(false);
    expect(isYouTubeVideo(undefined)).toBe(false);
  });

  it("joins json3 caption segments into clean text", () => {
    const json3 = {
      events: [
        { segs: [{ utf8: "Hello" }, { utf8: " world" }] },
        { segs: [{ utf8: "\n" }] },
        {},
        { segs: [{ utf8: "this is" }, { utf8: " a test ." }] }
      ]
    };
    expect(parseJson3Transcript(json3)).toBe("Hello world this is a test.");
    expect(parseJson3Transcript(null)).toBe("");
  });

  it("prefers the user's language and human captions over auto-generated", () => {
    const tracks = [
      { languageCode: "en", kind: "asr", baseUrl: "en-auto" },
      { languageCode: "en", baseUrl: "en-manual" },
      { languageCode: "es", baseUrl: "es" }
    ];
    expect(pickCaptionTrack(tracks, ["es", "en"])?.baseUrl).toBe("es");
    expect(pickCaptionTrack(tracks, ["en"])?.baseUrl).toBe("en-manual");
    expect(pickCaptionTrack([{ languageCode: "de" }], ["en"])).toBeUndefined();
  });
});
