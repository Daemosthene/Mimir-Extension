// Injected into the active tab by the popup's "Bubble Mode" button:
//   browser.scripting.executeScript({ target, files: ["/bubble.js"] })
// Running it again toggles the bubble closed.
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { mountBubble } from "@/bubble/ui";

export default defineUnlistedScript(() => {
  mountBubble();
});
