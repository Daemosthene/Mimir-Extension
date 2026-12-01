// mimir-api.js
// Shared by every extension context (service worker, popup, prompt editor, content script).
// Attaches the install ID and ExtensionPay key to every request sent to the Mimir
// server, so the server (not the client) decides who is Pro.
(function (g) {
  if (g.__mimirApiLoaded) return;
  g.__mimirApiLoaded = true;

  const SERVER_ORIGIN = "https://mimir-server-daemosthene-mimir-extension.vercel.app";
  // The extension's ID on extensionpay.com (must match EXTPAY_ID on the server).
  const EXTPAY_ID = "mimir";

  async function getInstallId() {
    const { installId } = await chrome.storage.local.get("installId");
    if (installId) return installId;
    const id = crypto.randomUUID();
    await chrome.storage.local.set({ installId: id });
    return id;
  }

  async function getAuthHeaders() {
    const installId = await getInstallId();
    const headers = { "X-Mimir-Install": installId };
    // ExtPay.js stores its key in storage.sync, falling back to storage.local.
    let extpayKey = null;
    try { extpayKey = (await chrome.storage.sync.get("extensionpay_api_key")).extensionpay_api_key; } catch (e) {}
    if (!extpayKey) extpayKey = (await chrome.storage.local.get("extensionpay_api_key")).extensionpay_api_key;
    if (extpayKey) headers["X-Mimir-ExtPay-Key"] = extpayKey;
    // Legacy: Stripe subscribers from before ExtensionPay
    const { checkoutSessionId } = await chrome.storage.local.get("checkoutSessionId");
    if (checkoutSessionId) headers["X-Mimir-Session"] = checkoutSessionId;
    return headers;
  }

  function isServerUrl(url) {
    return typeof url === "string" && url.startsWith(SERVER_ORIGIN + "/");
  }

  const nativeFetch = g.fetch.bind(g);
  g.fetch = async function mimirFetch(input, init) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    if (isServerUrl(url)) {
      try {
        const auth = await getAuthHeaders();
        const headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
        for (const [k, v] of Object.entries(auth)) headers.set(k, v);
        init = { ...(init || {}), headers };
      } catch (e) {
        // Extension context invalidated (e.g. after an update): send without auth headers.
      }
    }
    return nativeFetch(input, init);
  };

  g.MIMIR_SERVER_ORIGIN = SERVER_ORIGIN;
  g.MIMIR_EXTPAY_ID = EXTPAY_ID;
  g.mimirIsServerUrl = isServerUrl;
  g.mimirGetInstallId = getInstallId;
})(globalThis);
