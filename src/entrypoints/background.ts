import ExtPay from "extpay";
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { apiFetch, getInstallId, isServerUrl } from "@/lib/api";
import { EXTPAY_ID, VERIFY_URL } from "@/lib/config";
import { openSidePanel, postJob, type PageSource } from "@/lib/jobs";
import type { Message } from "@/lib/messages";
import { iconPaths, isThemeKey } from "@/lib/theme";
import { t } from "@/lib/i18n";
import { COMMAND_TOOLS, CONTEXT_MENU_TOOLS, lockedMessage, SELECTION_ONLY_TOOLS, toolLabel } from "@/lib/tools";
import { consumeFreeUse, type UsageLog } from "@/lib/usage";

export default defineBackground(() => {
  // ExtensionPay: one instance for the worker's lifetime. onPaid only fires on the
  // instance that called startBackground().
  const extpay = ExtPay(EXTPAY_ID);
  extpay.startBackground();

  // ---------------------------------------------------------------- Pro status
  // ExtensionPay is the payment provider; legacy Stripe subscribers are confirmed
  // through the server. The server re-checks every request, so the cached
  // isProUser flag only drives the UI and the local free-use counter.
  async function verifyProStatus(): Promise<boolean> {
    let paid = false;
    let checked = false;

    try {
      paid = (await extpay.getUser()).paid === true;
      checked = true;
    } catch (err) {
      console.warn("ExtensionPay unavailable:", err);
    }

    if (!paid) {
      const { checkoutSessionId } = await browser.storage.local.get("checkoutSessionId");
      if (typeof checkoutSessionId === "string" && checkoutSessionId) {
        try {
          const res = await apiFetch(`${VERIFY_URL}?sessionId=${encodeURIComponent(checkoutSessionId)}`);
          if (res.status < 500) {
            const data = (await res.json()) as { pro?: boolean; currentPeriodEnd?: number | null };
            paid = data.pro === true;
            checked = true;
            if (paid && data.currentPeriodEnd) {
              browser.alarms.create("renewCheck", { when: data.currentPeriodEnd * 1000 + 60_000 });
            }
          }
        } catch (err) {
          console.warn("Legacy subscription check failed:", err);
        }
      }
    }

    if (checked) await browser.storage.local.set({ isProUser: paid });
    return paid;
  }

  extpay.onPaid.addListener(() => {
    void browser.storage.local.set({ isProUser: true });
  });

  async function checkAccess(tool: string): Promise<boolean> {
    const { usage, isProUser } = await browser.storage.local.get(["usage", "isProUser"]);
    const result = consumeFreeUse((usage as UsageLog | undefined) ?? {}, tool, { isPro: isProUser === true });
    if (result.allowed && result.usage !== usage) await browser.storage.local.set({ usage: result.usage });
    return result.allowed;
  }

  // ----------------------------------------------------------- install / startup
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "renewCheck" || alarm.name === "dailyProCheck") void verifyProStatus();
  });

  browser.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === "install") {
      void browser.tabs.create({ url: browser.runtime.getURL("/welcome.html") });
    }
    await browser.storage.local.remove(["isAdminMode"]); // removed feature
    await getInstallId();
    browser.alarms.create("dailyProCheck", { periodInMinutes: 24 * 60 });
    void verifyProStatus();
    // The toolbar button opens the popup; tools open the side panel.
    await browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});

    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: "mimir_menu", title: t("menuTitle"), contexts: ["selection", "page"] });
    for (const tool of CONTEXT_MENU_TOOLS) {
      // id stays the server action name; only the visible title is translated
      browser.contextMenus.create({ id: tool, parentId: "mimir_menu", title: toolLabel(tool), contexts: ["selection", "page"] });
    }

    const { theme } = await browser.storage.local.get("theme");
    await setIcon(theme);
  });

  browser.runtime.onStartup.addListener(() => {
    void verifyProStatus();
  });

  async function setIcon(theme: unknown): Promise<void> {
    try {
      await browser.action.setIcon({ path: iconPaths(isThemeKey(theme) ? theme : "default") });
    } catch (err) {
      console.warn("Failed to set icon:", err);
    }
  }

  // -------------------------------------------------------------- running tools
  // Reads the selection (or whole page) via activeTab, which the context-menu
  // click, keyboard shortcut, or popup click grants for this tab.
  async function getPageContext(tabId: number) {
    try {
      const [res] = await browser.scripting.executeScript({
        target: { tabId },
        func: () => ({
          selection: (window.getSelection()?.toString() ?? "").trim(),
          pageText: document.body?.innerText ?? "",
          title: document.title,
          url: location.href
        })
      });
      return res?.result ?? null;
    } catch (err) {
      // Restricted pages: chrome://, the Web Store, the PDF viewer, etc.
      console.warn("Couldn't read page text:", err);
      return null;
    }
  }

  /** Gathers text from the tab and posts a job for the (already opening) side panel. */
  async function runTool(tabId: number, action: string, selectedText?: string): Promise<void> {
    if (action === "Upload Image") {
      if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: lockedMessage() });
      return postJob({ kind: "upload", action });
    }

    const ctx = await getPageContext(tabId);
    const selection = selectedText || ctx?.selection || "";
    const text = SELECTION_ONLY_TOOLS.has(action) ? selection : selection || ctx?.pageText || "";
    const source: PageSource | null = ctx ? { title: ctx.title, url: ctx.url, fromSelection: !!selection } : null;

    if (!text.trim()) {
      const message = !ctx
        ? t("msgCantReadPage")
        : SELECTION_ONLY_TOOLS.has(action)
          ? t("msgSelectWord", toolLabel(action))
          : t("msgSelectText");
      return postJob({ kind: "message", action, message });
    }
    if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: lockedMessage() });

    return postJob({ kind: "tool", action, text, source });
  }

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "mimir_menu" || !tab?.id) return;
    const opening = openSidePanel(tab.windowId); // first: needs the user gesture
    void opening.then(() => runTool(tab.id!, String(info.menuItemId), info.selectionText?.trim()));
  });

  browser.commands.onCommand.addListener((command, tab) => {
    const action = COMMAND_TOOLS[command];
    if (!action || !tab?.id) return;
    const opening = openSidePanel(tab.windowId);
    void opening.then(() => runTool(tab.id!, action));
  });

  // ------------------------------------------------------------------ messages
  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return;
    const message = raw as Message;

    switch (message.type) {
      case "checkAccess":
        void checkAccess(message.tool).then((allowed) => sendResponse({ allowed }));
        return true;
      case "verifyPro":
        void verifyProStatus().then((pro) => sendResponse({ pro }));
        return true;
      case "runTool": // from the popup, which already opened the side panel
        void runTool(message.tabId, message.action).then(() => sendResponse({ ok: true }));
        return true;
      case "setIconByTheme":
        void setIcon(message.theme);
        return;
      case "openUpgrade":
        void (message.login ? extpay.openLoginPage() : extpay.openPaymentPage());
        return;
      case "proxy_api_request":
        void proxyRequest(message.payload).then(sendResponse);
        return true;
    }
  });

  // Used by the in-page bubble, whose own fetches would be subject to the page's CORS.
  async function proxyRequest(payload: Extract<Message, { type: "proxy_api_request" }>["payload"]) {
    const { url, method = "POST", body } = payload ?? ({} as typeof payload);
    if (!url || !isServerUrl(url)) return { success: false as const, error: "Proxy only allows requests to the Mimir server", status: 0 };

    try {
      let init: RequestInit;
      if (body?.imageData && body.action === "Upload Image") {
        const blob = await (await fetch(body.imageData)).blob();
        const form = new FormData();
        form.append("image", blob, "upload.png");
        init = { method, body: form };
      } else {
        init = { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) };
      }
      const res = await apiFetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) return { success: false as const, error: data?.error || t("msgRequestFailed", res.status), status: res.status };
      if (!data) return { success: false as const, error: t("msgEmptyResponse"), status: res.status };
      return { success: true as const, data };
    } catch (err) {
      const e = err as Error;
      return { success: false as const, error: e.name === "TimeoutError" ? t("msgTimeout") : e.message, status: 0 };
    }
  }
});

