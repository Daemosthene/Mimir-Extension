// Work handed to the side panel. Stored in chrome.storage.session (the panel may
// still be loading when it's posted, so it reads on load and watches for changes).
import { browser } from "wxt/browser";

export interface PageSource {
  title: string;
  url: string;
  fromSelection: boolean;
}

/** A skill carried with a job (snapshot, so edits don't change a running job). */
export interface JobSkill {
  id: string;
  name: string;
  instructions: string;
}

export type JobInput =
  | { kind: "tool"; action: string; text: string; source: PageSource | null; skill?: JobSkill }
  | { kind: "pdf"; action: string; url: string; title: string; skill?: JobSkill }
  | { kind: "prompt"; action: string; text: string }
  | { kind: "chat"; text: string; source: PageSource | null }
  | { kind: "history" }
  | { kind: "skills" }
  /** A YouTube video with no transcript: offer its title and description instead. */
  | { kind: "noTranscript"; action: string; title: string; skillId?: string }
  /** Waiting for the user to highlight text on the page for `action`. */
  | { kind: "pick"; action: string; skillName?: string; reason?: "transcript" }
  | { kind: "upload"; action: "Upload Image" }
  | { kind: "locked"; action: string; message: string }
  | { kind: "message"; action: string; message: string };

export type Job = JobInput & { id: string; createdAt: number };

export const JOB_KEY = "mimirJob";
/** A job older than this when the panel opens is stale and ignored. */
export const JOB_FRESH_MS = 60_000;

export async function postJob(job: JobInput): Promise<void> {
  const full: Job = { ...job, id: crypto.randomUUID(), createdAt: Date.now() };
  await browser.storage.session.set({ [JOB_KEY]: full });
}

/** Must be called synchronously inside a user gesture (no await before it). */
export function openSidePanel(windowId: number | undefined): Promise<void> {
  if (windowId === undefined) return Promise.resolve();
  return browser.sidePanel.open({ windowId }).catch((err: unknown) => {
    console.warn("Couldn't open the side panel:", err);
  });
}
