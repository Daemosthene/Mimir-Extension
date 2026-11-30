importScripts("ExtPay.js", "mimir-api.js"); // payments; auth headers on server requests

// ExtensionPay: one instance for the worker's lifetime. onPaid only fires on the
// instance that called startBackground(), so never create a second one here.
const extpay = ExtPay(MIMIR_EXTPAY_ID);
extpay.startBackground();
function getExtpay() { return extpay; }

const freeTools = ["Summarize", "Explain Like I'm 5", "Translate Text"];
const FREE_LIMIT = 5;

const gatedTools = [
  "Turn Professional", "Socratic Review", "Daily Brief", "Citation Finder",
  "Flashcard Generator", "Upload Image", "Enter Prompt", "Blink", "AI Detector"
];

const THEME_ICONS = {
  default:  { "16": "extensionLogo.png", "48": "extensionLogo.png", "128": "extensionLogo.png" },
  red:      { "16": "red.png",      "48": "red.png",      "128": "red.png" },
  orange:   { "16": "orange.png",   "48": "orange.png",   "128": "orange.png" },
  darkblue: { "16": "darkblue.png", "48": "darkblue.png", "128": "darkblue.png" },
  green:    { "16": "green.png",    "48": "green.png",    "128": "green.png" },
  purple:   { "16": "purple.png",   "48": "purple.png",   "128": "purple.png" },
  teal:     { "16": "teal.png",     "48": "teal.png",     "128": "teal.png" },
  yellow:   { "16": "yellow.png",   "48": "yellow.png",   "128": "yellow.png" }
};

// Only allow 1 use per day for gated tools, unlimited for Pro
async function checkAccess(toolName) {
  const today = new Date().toISOString().split('T')[0];

  return new Promise((resolve) => {
    chrome.storage.local.get(["usage", "isProUser"], (data) => {
      const { usage = {}, isProUser = false } = data;

      if (isProUser) return resolve(true); // No gating for Pro

      const dayUsage = usage[today] || {};

      if (gatedTools.includes(toolName)) {
        const count = dayUsage[toolName] || 0;

        if (count < 1) {
          dayUsage[toolName] = count + 1;
          usage[today] = dayUsage;
          chrome.storage.local.set({ usage }, () => resolve(true));
        } else {
          resolve(false);
        }
      } else {
        // Free tools: allow unlimited or legacy logic
        resolve(true);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Pro status
// ---------------------------------------------------------------------------
// ExtensionPay is the payment provider. The server re-checks every request, so
// the cached isProUser flag only drives the UI and the local free-use counter.
// Legacy Stripe subscribers (checkoutSessionId from before ExtensionPay) are
// confirmed through the server.
async function verifyProStatus() {
  let paid = false;
  let checked = false;

  try {
    const user = await getExtpay().getUser();
    paid = user.paid === true;
    checked = true;
  } catch (err) {
    console.warn("ExtensionPay unavailable:", err);
  }

  if (!paid) {
    const { checkoutSessionId } = await chrome.storage.local.get("checkoutSessionId");
    if (checkoutSessionId) {
      try {
        const res = await fetch(
          `${MIMIR_SERVER_ORIGIN}/api/verify-subscription?sessionId=${encodeURIComponent(checkoutSessionId)}`
        );
        if (res.ok || res.status < 500) {
          const { pro, currentPeriodEnd } = await res.json();
          paid = pro === true;
          checked = true;
          if (paid && currentPeriodEnd) {
            chrome.alarms.create("renewCheck", { when: currentPeriodEnd * 1000 + 60 * 1000 });
          }
        }
      } catch (err) {
        console.warn("Legacy subscription check failed:", err);
      }
    }
  }

  // Only overwrite the cached flag when a check actually completed.
  if (checked) await chrome.storage.local.set({ isProUser: paid });
  return paid;
}

// Fires when the user pays (or logs in to an existing purchase) on extensionpay.com.
// Requires the ExtPay.js content script on https://extensionpay.com/* (manifest).
getExtpay().onPaid.addListener(() => {
  chrome.storage.local.set({ isProUser: true });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "renewCheck" || alarm.name === "dailyProCheck") verifyProStatus();
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove("isAdminMode"); // removed feature; clear stale flag
  mimirGetInstallId();
  chrome.alarms.create("dailyProCheck", { periodInMinutes: 24 * 60 });
  verifyProStatus();

  // The toolbar button keeps opening the popup; the side panel opens from tools.
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});

  chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "mimir_menu",
    title: "Mimir Tools",
    contexts: ["selection", "page"]
  });

  const features = [
    "Summarize", "Explain Like I'm 5", "Citation Finder", "Definition",
    "Daily Brief", "Socratic Review", "Flashcard Generator",
    "Turn Professional", "Translate Text",
    "Upload Image"
  ];

  features.forEach(feature => {
    chrome.contextMenus.create({
      id: feature,
      parentId: "mimir_menu",
      title: feature,
      contexts: ["selection", "page"]
    });
  });

  chrome.storage.local.get("theme", (data) => {
    const theme = data.theme || "default";
    const iconSet = THEME_ICONS[theme] || THEME_ICONS.default;

    chrome.action.setIcon({ path: iconSet }, () => {
      if (chrome.runtime.lastError) {
        console.warn("⚠️ Failed to set icon:", chrome.runtime.lastError.message);
      }
    });
  });
});

chrome.runtime.onStartup.addListener(() => {
  verifyProStatus();
});

// ---------------------------------------------------------------------------
// Side panel
// ---------------------------------------------------------------------------
// The context menu and keyboard shortcuts open the native side panel and hand it a
// "job" through chrome.storage.session (the panel may still be loading, so a
// message could be missed; storage is read on load and watched for changes).

// Must be called synchronously inside the user gesture (no await before it).
function openSidePanel(tab) {
  return chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => {
    console.warn("Couldn't open the side panel:", err.message);
  });
}

async function postJob(job) {
  await chrome.storage.session.set({
    mimirJob: { ...job, id: crypto.randomUUID(), createdAt: Date.now() }
  });
}

// Reads the selection (or the whole page) from the tab. Works through activeTab,
// which the context-menu click or keyboard shortcut grants for this tab.
async function getPageContext(tabId) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({
        selection: (window.getSelection()?.toString() || "").trim(),
        pageText: document.body?.innerText || "",
        title: document.title,
        url: location.href
      })
    });
    return res?.result || null;
  } catch (err) {
    // Restricted pages: chrome://, the Web Store, the PDF viewer, etc.
    console.warn("Couldn't read page text:", err.message);
    return null;
  }
}

const LOCKED_MESSAGE = "You've used today's free run of this tool. Upgrade to Pro for unlimited use.";

// Shared by the context menu and keyboard shortcuts.
function runToolOnTab(tab, action, selectedText) {
  if (!tab?.id) return;
  const opening = openSidePanel(tab); // keep first: needs the user gesture

  (async () => {
    await opening;

    if (action === "Upload Image") {
      if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: LOCKED_MESSAGE });
      return postJob({ kind: "upload", action });
    }

    const ctx = await getPageContext(tab.id);
    const text = selectedText || ctx?.selection || ctx?.pageText || "";
    const source = ctx ? { title: ctx.title, url: ctx.url, fromSelection: !!(selectedText || ctx.selection) } : null;

    if (!text.trim()) {
      return postJob({
        kind: "message", action,
        message: ctx ? "Select some text on the page and try again." : "Mimir can't read this page (browser pages, the Web Store and PDFs are off-limits)."
      });
    }
    if (!(await checkAccess(action))) return postJob({ kind: "locked", action, message: LOCKED_MESSAGE });

    return postJob({ kind: "tool", action, text, source });
  })();
}

// Unified right-click handler
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "mimir_menu") return;
  runToolOnTab(tab, info.menuItemId, info.selectionText?.trim());
});

// Keyboard shortcuts declared in manifest "commands"
const COMMAND_TOOLS = {
  summarize: "Summarize",
  explain: "Explain Like I'm 5",
  cite: "Citation Finder",
  translate: "Translate Text"
};

chrome.commands.onCommand.addListener((command, tab) => {
  const action = COMMAND_TOOLS[command];
  if (action && tab) runToolOnTab(tab, action);
});

// Requests from the side panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === "checkAccess") {
    checkAccess(message.tool).then((allowed) => sendResponse({ allowed }));
    return true;
  }
  if (message?.type === "verifyPro") {
    verifyProStatus().then((pro) => sendResponse({ pro }));
    return true;
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "proxy_api_request") {
    console.log("🔥 Background: Received proxy API request", message.payload);
    
    // Send the request through the background script
    const { url, method, body } = message.payload || {};
    
    // Validate payload data
    if (!mimirIsServerUrl(url)) {
      console.error("🔥 Background: Rejected proxy request to non-Mimir URL", url);
      sendResponse({ success: false, error: "Proxy only allows requests to the Mimir server" });
      return true;
    }
    
    console.log("🔥 Background: Processing request to", url);
    
    // Add timeout to prevent hanging requests
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout
    
    // Handle different request types
    let fetchOptions = {
      method: method || 'POST',
      signal: controller.signal
    };
    
    // Check if this is an image upload request
    if (body && body.imageData && body.action === "Upload Image") {
      // Convert base64 back to FormData for image uploads
      fetch(body.imageData)
        .then(res => res.blob())
        .then(blob => {
          const formData = new FormData();
          formData.append('image', blob, 'upload.png');
          
          fetchOptions.body = formData;
          
          return fetch(url, fetchOptions);
        })
        .then(response => {
          clearTimeout(timeoutId);
          console.log("🔥 Background: Response status:", response.status);
          
          if (!response.ok) {
            console.error(`🔥 Background: Proxy API request failed with status: ${response.status}`);
            throw new Error(`API request failed with status: ${response.status} ${response.statusText}`);
          }
          
          return response.json().catch(err => {
            console.error("🔥 Background: Error parsing JSON response", err);
            throw new Error("Invalid JSON response from API");
          });
        })
        .then(data => {
          console.log("🔥 Background: Proxy API request success", data);
          
          if (!data) {
            sendResponse({ success: false, error: "Empty response from API" });
            return;
          }
          
          sendResponse({ success: true, data });
        })
        .catch(error => {
          clearTimeout(timeoutId);
          console.error("🔥 Background: Proxy API request error", error);
          
          let errorMessage = error.message || "Unknown error occurred";
          
          if (error.name === 'AbortError') {
            errorMessage = "Request timed out after 30 seconds";
          } else if (errorMessage.includes('NetworkError')) {
            errorMessage = "Network error: Please check your internet connection";
          }
          
          sendResponse({ 
            success: false, 
            error: errorMessage,
            details: {
              name: error.name,
              message: error.message,
              stack: error.stack
            }
          });
        });
    } else {
      // Handle regular JSON requests
      fetchOptions.headers = {
        'Content-Type': 'application/json'
      };
      fetchOptions.body = JSON.stringify(body || {});
      
      console.log("🔥 Background: Sending fetch request...");
      
      fetch(url, fetchOptions)
        .then(response => {
          clearTimeout(timeoutId);
          console.log("🔥 Background: Response received, status:", response.status);
          console.log("🔥 Background: Response content-type:", response.headers.get('content-type'));
          
          if (!response.ok) {
            console.error(`🔥 Background: Proxy API request failed with status: ${response.status}`);
            throw new Error(`API request failed with status: ${response.status} ${response.statusText}`);
          }
          
          return response.json().catch(err => {
            console.error("🔥 Background: Error parsing JSON response", err);
            return response.text().then(text => {
              console.error("🔥 Background: Raw response text:", text.substring(0, 500));
              throw new Error("Invalid JSON response from API: " + text.substring(0, 100));
            });
          });
        })
        .then(data => {
          console.log("🔥 Background: Proxy API request success", data);
          
          if (!data) {
            sendResponse({ success: false, error: "Empty response from API" });
            return;
          }
          
          sendResponse({ success: true, data });
        })
        .catch(error => {
          clearTimeout(timeoutId);
          
          console.error("🔥 Background: Proxy API request error", error);
          
          // Handle specific error types
          let errorMessage = error.message || "Unknown error occurred";
          
          if (error.name === 'AbortError') {
            errorMessage = "Request timed out after 30 seconds";
          } else if (errorMessage.includes('NetworkError')) {
            errorMessage = "Network error: Please check your internet connection";
          } else if (errorMessage.includes('CORS')) {
            errorMessage = "CORS error: The API server rejected the request";
          }
          
          sendResponse({ 
            success: false, 
            error: errorMessage,
            details: {
              name: error.name,
              message: error.message,
              stack: error.stack
            }
          });
        });
    }
    
    // Return true to indicate we'll send a response asynchronously
    return true;
  }
  
  if (message.type === "captureVisibleTab") {
    console.log("🔥 Background: Received captureVisibleTab request");
    
    // Get the current active tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || !tabs[0]) {
        console.error("🔥 Background: No active tab found");
        sendResponse({ success: false, error: "No active tab found" });
        return;
      }
      
      const tab = tabs[0];
      console.log("🔥 Background: Capturing tab", tab.id);
      
      // Capture the visible tab
      chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }, (dataUrl) => {
        console.log("🔥 Background: captureVisibleTab callback executed");
        
        if (chrome.runtime.lastError) {
          console.error('🔥 Background: Capture failed:', chrome.runtime.lastError);
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        
        if (!dataUrl) {
          console.error('🔥 Background: No dataUrl returned');
          sendResponse({ success: false, error: "No image data captured" });
          return;
        }
        
        console.log("🔥 Background: Capture successful, dataUrl length:", dataUrl.length);
        sendResponse({ success: true, imageData: dataUrl });
      });
    });
    
    return true; // Keep message channel open for async response
  } else if (message.type === "getTabInfo") {
    console.log("🔥 Background: Received getTabInfo request");
    // Get the current active tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || !tabs[0]) {
        console.error("🔥 Background: No active tab found");
        sendResponse({ success: false, error: "No active tab found" });
        return;
      }

      const tab = tabs[0];
      console.log("🔥 Background: Tab info", tab);
      sendResponse({ success: true, tab });
    });
    
    return true; // Keep message channel open for async response
  }
});

// Icon change on theme update
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "setIconByTheme") {
    const theme = message.theme || "default";
    const iconSet = THEME_ICONS[theme] || THEME_ICONS.default;

    chrome.action.setIcon({ path: iconSet }, () => {
      if (chrome.runtime.lastError) {
        console.warn("⚠️ Failed to set icon:", chrome.runtime.lastError.message);
      }
    });
  }
  
  // Forward theme change messages to all tabs for bubble mode
  if (message.type === "themeChanged") {
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, message).catch(() => {
          // Ignore errors for tabs that don't have content scripts
        });
      });
    });
  }
});