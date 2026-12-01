// ExtensionPay's checkout pages post a message when a purchase or login completes.
// Importing extpay registers the window listener that relays it to the background
// (which then fires onPaid). ExtPay requires this exact match + document_start.
import "extpay";
import { defineContentScript } from "wxt/utils/define-content-script";

export default defineContentScript({
  matches: ["https://extensionpay.com/*"],
  runAt: "document_start",
  main() {
    // Nothing else to do: the import above is the whole job.
  }
});
