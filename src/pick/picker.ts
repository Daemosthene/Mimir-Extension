// "Pick text" mode: after choosing a tool in the popup, the user highlights the
// text it should run on. Shows a small banner at the top of the page and reports
// the first real selection (mouse, or keyboard on releasing Shift).

export interface PickStrings {
  /** e.g. "Highlight text to Summarize" */
  prompt: string;
  /** e.g. "Esc to cancel" */
  hint: string;
  cancel: string;
  /** Shortest selection the tool accepts (default MIN_PICK_CHARS). */
  minChars?: number;
  /** Shown in place of the hint while the selection is too short, e.g. "Select at least 10 characters". */
  tooShort?: string;
}

export interface PickCallbacks {
  onPicked: (text: string) => void;
  onCancel: () => void;
}

const HOST_ID = "mimir-pick-host";
/** Default shortest selection that counts as a pick. */
export const MIN_PICK_CHARS = 2;
/**
 * After a double-click selects a word, wait this long before using it: a third
 * click (selecting the paragraph) may be coming. About the OS double-click time.
 */
export const MULTI_CLICK_WAIT_MS = 500;

const CSS = `
:host { all: initial; }
.bar {
  position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 2147483647;
  pointer-events: none; /* never block selecting the text underneath; only the button takes clicks */
  display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 24px);
  padding: 8px 8px 8px 16px; border-radius: 999px; background: #1b1c1f; color: #e8eaed;
  border: 1px solid #34373c; box-shadow: 0 8px 28px rgba(0,0,0,.35);
  font: 500 14px/1.3 Inter, "Segoe UI", system-ui, sans-serif;
}
.dot { width: 8px; height: 8px; border-radius: 50%; background: #5995f6; flex-shrink: 0; }
.text { display: flex; flex-direction: column; min-width: 0; }
.hint { font-size: 12px; font-weight: 400; color: #9aa0a6; }
button {
  pointer-events: auto;
  min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid #3c4043;
  background: transparent; color: #e8eaed; font: 600 13px Inter, "Segoe UI", system-ui, sans-serif; cursor: pointer;
}
button:hover { background: #2c2f34; }
button:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 2px; }
`;

/** Selected text, including inside a text field (which getSelection() doesn't report). */
export function currentSelection(doc: Document = document): string {
  const active = doc.activeElement;
  if (active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && active.type === "text")) {
    const { selectionStart: start, selectionEnd: end, value } = active;
    if (start !== null && end !== null && end > start) return value.slice(start, end).trim();
  }
  return (doc.getSelection()?.toString() ?? "").trim();
}

export class Picker {
  private host: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private strings: PickStrings | null = null;
  private callbacks: PickCallbacks | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private readonly doc: Document;

  constructor(doc: Document = document) {
    this.doc = doc;
  }

  get active(): boolean {
    return this.host !== null;
  }

  /** Starts (or restarts, with new text) picking. */
  start(strings: PickStrings, callbacks: PickCallbacks): void {
    this.stop();
    this.callbacks = callbacks;
    this.strings = strings;

    const host = this.doc.createElement("div");
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: "open" });
    const style = this.doc.createElement("style");
    style.textContent = CSS;
    const bar = this.doc.createElement("div");
    bar.className = "bar";
    bar.setAttribute("role", "status");
    const dot = this.doc.createElement("span");
    dot.className = "dot";
    const text = this.doc.createElement("span");
    text.className = "text";
    const prompt = this.doc.createElement("span");
    prompt.textContent = strings.prompt;
    const hint = this.doc.createElement("span");
    hint.className = "hint";
    hint.textContent = strings.hint;
    text.append(prompt, hint);
    this.hintEl = hint;
    const cancel = this.doc.createElement("button");
    cancel.type = "button";
    cancel.textContent = strings.cancel;
    cancel.addEventListener("click", () => this.cancel());
    bar.append(dot, text, cancel);
    root.append(style, bar);
    (this.doc.body ?? this.doc.documentElement).appendChild(host);
    this.host = host;

    this.doc.addEventListener("mousedown", this.onMouseDown, true);
    this.doc.addEventListener("mouseup", this.onMouseUp, true);
    this.doc.addEventListener("keyup", this.onKeyUp, true);
    this.doc.addEventListener("keydown", this.onKeyDown, true);
  }

  stop(): void {
    if (this.pending !== null) clearTimeout(this.pending);
    this.pending = null;
    this.doc.removeEventListener("mousedown", this.onMouseDown, true);
    this.doc.removeEventListener("mouseup", this.onMouseUp, true);
    this.doc.removeEventListener("keyup", this.onKeyUp, true);
    this.doc.removeEventListener("keydown", this.onKeyDown, true);
    this.host?.remove();
    this.host = null;
    this.hintEl = null;
    this.strings = null;
    this.callbacks = null;
  }

  /** Checks the selection now (also used by tests). */
  check(): boolean {
    this.pending = null;
    if (!this.callbacks || !this.strings) return false;
    const text = currentSelection(this.doc);
    const min = Math.max(1, this.strings.minChars ?? MIN_PICK_CHARS);
    if (text.length < min) {
      // Something was highlighted, just not enough: say so and keep waiting.
      if (text && this.hintEl) this.hintEl.textContent = this.strings.tooShort ?? this.strings.hint;
      return false;
    }
    const { onPicked } = this.callbacks;
    this.stop();
    onPicked(text);
    return true;
  }

  private cancel(): void {
    const onCancel = this.callbacks?.onCancel;
    this.stop();
    onCancel?.();
  }

  private readonly onMouseDown = (): void => {
    // Another click of a double/triple-click: wait for its mouseup instead.
    if (this.pending !== null) clearTimeout(this.pending);
    this.pending = null;
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (this.host && e.composedPath().includes(this.host)) return; // clicks on the banner
    // Let the browser finish updating the selection first; after a double-click,
    // give a possible third click time to select the whole paragraph.
    const delay = e.detail === 2 ? MULTI_CLICK_WAIT_MS : 0;
    if (this.pending !== null) clearTimeout(this.pending);
    this.pending = setTimeout(() => this.check(), delay);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === "Shift") this.check(); // keyboard selection ends when Shift is released
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      this.cancel();
    }
  };
}
