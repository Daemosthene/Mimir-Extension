// Injected into the active tab when a tool is chosen in the popup with no text
// selected (see "pickText" in the background). The background then calls
// window.__mimirPick.start(...) with the translated banner text.
import { browser } from "wxt/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { Picker, type PickStrings } from "@/pick/picker";

declare global {
  interface Window {
    __mimirPick?: { start: (strings: PickStrings) => void; stop: () => void };
  }
}

export default defineUnlistedScript(() => {
  if (window.__mimirPick) return; // already injected on this page
  const picker = new Picker();
  window.__mimirPick = {
    start: (strings) =>
      picker.start(strings, {
        onPicked: (text) => void browser.runtime.sendMessage({ type: "pickedText", text }),
        onCancel: () => void browser.runtime.sendMessage({ type: "cancelPick", from: "page" })
      }),
    stop: () => picker.stop()
  };
});
