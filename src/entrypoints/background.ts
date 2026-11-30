import ExtPay from "extpay";
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { apiFetch, friendlyError, getInstallId, isServerUrl } from "@/lib/api";
import { API_URL, EXTPAY_ID, VERIFY_URL } from "@/lib/config";
import { openSidePanel, postJob, type JobSkill, type PageSource } from "@/lib/jobs";
import { isPdfUrl } from "@/lib/pdf";
import { getSkill, listSkills, SKILL_ACTION, SKILLS_KEY } from "@/lib/skills";
import type { Message } from "@/lib/messages";
import { iconPaths, isThemeKey } from "@/lib/theme";
import { t } from "@/lib/i18n";
import { readEditableSelection, replaceEditableSelection, showPageToast } from "@/lib/rewrite";
import { COMMAND_TOOLS, CONTEXT_MENU_TOOLS, lockedMessage, REWRITE_STYLES, type RewriteStyle, SELECTION_ONLY_TOOLS, toolLabel } from "@/lib/tools";
import { isYouTubeVideo, parseJson3Transcript, readYouTubeCaptionsInPage } from "@/lib/youtube";
import { takeFreeUse } from "@/lib/usage";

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

  const checkAccess = takeFreeUse;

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
    browser.contextMenus.create({ id: "sep-chat", parentId: "mimir_menu", type: "separator", contexts: ["selection", "page"] });
    browser.contextMenus.create({ id: "Chat", parentId: "mimir_menu", title: t("menuChat"), contexts: ["selection", "page"] });
    await rebuildSkillMenus();

    // Text you're typing: rewrite in place
    browser.contextMenus.create({ id: "mimir_rewrite", title: t("menuRewrite"), contexts: ["editable"] });
    for (const style of REWRITE_STYLES) {
      browser.contextMenus.create({ id: `rewrite:${style}`, parentId: "mimir_rewrite", title: t(`rewrite_${style}`), contexts: ["editable"] });
    }

    const { theme } = await browser.storage.local.get("theme");
    await setIcon(theme);
  });

  browser.runtime.onStartup.addListener(() => {
    void verifyProStatus();
  });

  // ---------------------------------------------------- skills in the menu
  // Menus outlive the service worker, so rebuild from scratch: removing the
  // "My skills" parent removes its children too.
  async function rebuildSkillMenus(): Promise<void> {
    await browser.contextMenus.remove("skills").catch(() => {});
    const skills = await listSkills();
    if (!skills.length) return;
    browser.contextMenus.create({ id: "skills", parentId: "mimir_menu", title: t("menuSkills"), contexts: ["selection", "page"] });
    for (const skill of skills) {
      browser.contextMenus.create({ id: `skill:${skill.id}`, parentId: "skills", title: skill.name, contexts: ["selection", "page"] });
    }
  }
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[SKILLS_KEY]) void rebuildSkillMenus();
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

  /** YouTube: the video's captions, when it has them (MAIN world, so it can read player data). */
  async function getYouTubeTranscript(tabId: number): Promise<{ text: string; title: string } | null> {
    try {
      const preferred = [browser.i18n.getUILanguage().split("-")[0]!.toLowerCase(), "en"];
      const [res] = await browser.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readYouTubeCaptionsInPage, args: [preferred] });
      const data = res?.result;
      if (!data) return null;
      const text = data.panelText ?? parseJson3Transcript(data.json3 as Parameters<typeof parseJson3Transcript>[0]);
      return text ? { text, title: data.title } : null;
    } catch (err) {
      console.warn("Couldn't read YouTube captions:", err);
      return null;
    }
  }

  /** Gathers text from the tab and posts a job for the (already opening) side panel. */
  async function runTool(tabId: number, action: string, selectedText?: string, skillId?: string): Promise<void> {
    let skill: JobSkill | undefined;
    if (skillId) {
      const found = await getSkill(skillId);
      if (!found) return postJob({ kind: "message", action: SKILL_ACTION, message: t("skillMissing") });
      skill = { id: found.id, name: found.name, instructions: found.instructions };
    }
    if (action === "Upload Image") {
      if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: lockedMessage() });
      return postJob({ kind: "upload", action });
    }

    const ctx = await getPageContext(tabId);

    // PDFs: Chrome's viewer can't be scripted, so the side panel fetches the file
    // (after asking for permission to that site) unless text was selected.
    if (!ctx && !selectedText) {
      // tabs.get throws synchronously on a bad ID, so wrap it rather than .catch() it.
      const tab = await Promise.resolve().then(() => browser.tabs.get(tabId)).catch(() => null);
      if (tab?.url && isPdfUrl(tab.url)) {
        if (tab.url.startsWith("file:")) return postJob({ kind: "message", action, message: t("pdfLocalFile") });
        return postJob({ kind: "pdf", action, url: tab.url, title: tab.title || "", skill });
      }
    }
    const selection = selectedText || ctx?.selection || "";
    let pageText = ctx?.pageText || "";
    let source: PageSource | null = ctx ? { title: ctx.title, url: ctx.url, fromSelection: !!selection } : null;

    // On a YouTube video with nothing selected, use the captions rather than the page chrome.
    if (!selection && ctx && isYouTubeVideo(ctx.url) && !SELECTION_ONLY_TOOLS.has(action)) {
      const transcript = await getYouTubeTranscript(tabId);
      if (transcript) {
        pageText = transcript.text;
        source = { title: t("youtubeTranscriptOf", transcript.title), url: ctx.url, fromSelection: false };
      }
    }
    const text = SELECTION_ONLY_TOOLS.has(action) ? selection : selection || pageText;

    if (!text.trim()) {
      const message = !ctx
        ? t("msgCantReadPage")
        : SELECTION_ONLY_TOOLS.has(action)
          ? t("msgSelectWord", toolLabel(action))
          : t("msgSelectText");
      return postJob({ kind: "message", action, message });
    }
    if (action === "Chat") return postJob({ kind: "chat", text, source }); // panel checks limits per question
    // Skills run free on-device when possible; the panel checks the limit only before using the cloud.
    if (skill) return postJob({ kind: "tool", action: SKILL_ACTION, text, source, skill });
    if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: lockedMessage() });

    return postJob({ kind: "tool", action, text, source });
  }

  // ------------------------------------------------------- rewrite in text boxes
  const toast = (tabId: number, message: string, kind: "info" | "success" | "error", copyText: string | null = null) =>
    browser.scripting.executeScript({ target: { tabId }, func: showPageToast, args: [message, kind, copyText, t("copy"), t("close")] }).catch(() => {});

  async function rewriteInPlace(tabId: number, style: RewriteStyle, selectedText?: string): Promise<{ ok: boolean; text?: string }> {
    let original = selectedText;
    if (!original) {
      const [res] = await browser.scripting.executeScript({ target: { tabId }, func: readEditableSelection }).catch(() => [undefined]);
      original = res?.result?.text;
    }
    if (!original?.trim()) {
      await toast(tabId, t("rewriteSelectFirst"), "error");
      return { ok: false };
    }
    if (!(await checkAccess("Rewrite"))) {
      await toast(tabId, lockedMessage(), "error");
      return { ok: false };
    }
    await toast(tabId, t("rewriteWorking"), "info");
    try {
      const res = await apiFetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "Rewrite", style, text: original })
      });
      const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
      if (!res.ok || !data.result) {
        await toast(tabId, data.error || t("msgRequestFailed", res.status), "error");
        return { ok: false };
      }
      const rewritten = data.result.trim();
      const [replaced] = await browser.scripting.executeScript({ target: { tabId }, func: replaceEditableSelection, args: [original, rewritten] });
      if (replaced?.result) {
        await toast(tabId, t("rewriteDone"), "success");
        return { ok: true, text: rewritten };
      }
      // The user moved the cursor while we worked: offer the text instead of guessing where it goes.
      await toast(tabId, t("rewriteMoved"), "error", rewritten);
      return { ok: false, text: rewritten };
    } catch (err) {
      await toast(tabId, friendlyError(err), "error");
      return { ok: false };
    }
  }

  browser.contextMenus.onClicked.addListener((info, tab) => {
    const id = String(info.menuItemId);
    if (id === "mimir_menu" || id === "mimir_rewrite" || !tab?.id) return;
    if (id.startsWith("rewrite:")) {
      void rewriteInPlace(tab.id, id.slice("rewrite:".length) as RewriteStyle, info.selectionText);
      return;
    }
    if (id === "skills") return;
    if (id.startsWith("skill:")) {
      const opening = openSidePanel(tab.windowId); // first: needs the user gesture
      void opening.then(() => runTool(tab.id!, SKILL_ACTION, info.selectionText?.trim(), id.slice("skill:".length)));
      return;
    }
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
      case "rewrite": // from the command palette / tests
        void rewriteInPlace(message.tabId, message.style).then(sendResponse);
        return true;
      case "runTool": // from the popup, which already opened the side panel
        // Always reply, even on failure, so the sender never waits on a closed channel.
        void runTool(message.tabId, message.action, undefined, message.skillId).then(
          () => sendResponse({ ok: true }),
          (err: unknown) => {
            console.error("runTool failed:", err);
            sendResponse({ ok: false, error: String(err) });
          }
        );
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

