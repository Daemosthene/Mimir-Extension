// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentSelection, MULTI_CLICK_WAIT_MS, Picker } from "@/pick/picker";

const strings = { prompt: "Highlight text for Summarize", hint: "Esc to cancel", cancel: "Cancel" };

/** Puts `text` on the page and selects it, leaving the banner in place. */
function select(text: string): void {
  document.getElementById("p")?.remove();
  document.body.insertAdjacentHTML("afterbegin", `<p id="p">${text}</p>`);
  const range = document.createRange();
  range.selectNodeContents(document.getElementById("p")!);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
}

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

describe("Picker", () => {
  it("shows a banner while active and removes it when stopped", () => {
    const picker = new Picker();
    picker.start(strings, { onPicked: vi.fn(), onCancel: vi.fn() });
    const host = document.getElementById("mimir-pick-host");
    expect(host?.shadowRoot?.textContent).toContain("Highlight text for Summarize");
    picker.stop();
    expect(document.getElementById("mimir-pick-host")).toBeNull();
  });

  it("reports the highlighted text once and then stops", () => {
    const onPicked = vi.fn();
    const picker = new Picker();
    picker.start(strings, { onPicked, onCancel: vi.fn() });
    select("Mitochondria make ATP.");
    expect(picker.check()).toBe(true);
    expect(onPicked).toHaveBeenCalledWith("Mitochondria make ATP.");
    expect(picker.active).toBe(false);
    expect(picker.check()).toBe(false);
    expect(onPicked).toHaveBeenCalledTimes(1);
  });

  it("ignores a stray one-character selection", () => {
    const onPicked = vi.fn();
    const picker = new Picker();
    picker.start(strings, { onPicked, onCancel: vi.fn() });
    select("a");
    expect(picker.check()).toBe(false);
    expect(onPicked).not.toHaveBeenCalled();
    expect(picker.active).toBe(true);
    picker.stop();
  });

  it("cancels on Escape", () => {
    const onCancel = vi.fn();
    const picker = new Picker();
    picker.start(strings, { onPicked: vi.fn(), onCancel });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(picker.active).toBe(false);
  });

  it("cancels from the banner's button", () => {
    const onCancel = vi.fn();
    const picker = new Picker();
    picker.start(strings, { onPicked: vi.fn(), onCancel });
    document.getElementById("mimir-pick-host")!.shadowRoot!.querySelector("button")!.click();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("Picker: how much text, and when", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps waiting while the selection is shorter than the tool needs, and says so", () => {
    const onPicked = vi.fn();
    const picker = new Picker();
    picker.start({ ...strings, minChars: 10, tooShort: "Select at least 10 characters" }, { onPicked, onCancel: vi.fn() });
    select("Short");
    expect(picker.check()).toBe(false);
    expect(onPicked).not.toHaveBeenCalled();
    expect(document.getElementById("mimir-pick-host")!.shadowRoot!.textContent).toContain("Select at least 10 characters");
    select("Long enough to summarize.");
    expect(picker.check()).toBe(true);
    expect(onPicked).toHaveBeenCalledWith("Long enough to summarize.");
  });

  it("accepts a single short word when the tool allows it (Definition)", () => {
    const onPicked = vi.fn();
    const picker = new Picker();
    picker.start({ ...strings, minChars: 1 }, { onPicked, onCancel: vi.fn() });
    select("ox");
    expect(picker.check()).toBe(true);
    expect(onPicked).toHaveBeenCalledWith("ox");
  });

  it("after a double-click, waits for a possible third click before using the selection", () => {
    vi.useFakeTimers();
    const onPicked = vi.fn();
    const picker = new Picker();
    picker.start({ ...strings, minChars: 10 }, { onPicked, onCancel: vi.fn() });

    select("Photosynthesis"); // the double-click selected one word…
    document.dispatchEvent(new MouseEvent("mouseup", { detail: 2 }));
    vi.advanceTimersByTime(MULTI_CLICK_WAIT_MS - 50);
    expect(onPicked).not.toHaveBeenCalled();

    document.dispatchEvent(new MouseEvent("mousedown", { detail: 3 })); // …then a third click
    select("Photosynthesis turns light into sugar.");
    document.dispatchEvent(new MouseEvent("mouseup", { detail: 3 }));
    vi.runAllTimers();
    expect(onPicked).toHaveBeenCalledTimes(1);
    expect(onPicked).toHaveBeenCalledWith("Photosynthesis turns light into sugar.");
  });
});

describe("currentSelection", () => {
  it("reads a selection inside a text area", () => {
    document.body.innerHTML = `<textarea id="ta">The quick brown fox</textarea>`;
    const ta = document.getElementById("ta") as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(4, 9);
    expect(currentSelection()).toBe("quick");
  });
});
