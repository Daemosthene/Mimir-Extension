import { defineConfig } from "wxt";

const SERVER_ORIGIN = "https://mimir-server-daemosthene-mimir-extension.vercel.app";

// https://wxt.dev — entrypoints live in src/entrypoints, static files in src/public.
export default defineConfig({
  srcDir: "src",
  // Release builds go to dist/chrome-mv3. Tests set WXT_OUT_DIR to build elsewhere.
  outDir: process.env.WXT_OUT_DIR ?? "dist",
  imports: false, // explicit imports everywhere; no auto-import magic
  manifest: {
    name: "Mimir",
    description: "An AI assistant for summarizing, explaining, and refining text.",
    permissions: ["contextMenus", "scripting", "activeTab", "storage", "alarms", "sidePanel"],
    // No "all websites" access: pages are read only via activeTab after a user action.
    host_permissions: [`${SERVER_ORIGIN}/*`, "https://extensionpay.com/*"],
    icons: { 16: "icons/default-16.png", 32: "icons/default-32.png", 48: "icons/default-48.png", 128: "icons/default-128.png" },
    action: {
      default_title: "Mimir",
      default_icon: { 16: "icons/default-16.png", 32: "icons/default-32.png", 48: "icons/default-48.png", 128: "icons/default-128.png" }
    },
    commands: {
      summarize: { suggested_key: { default: "Ctrl+Shift+1" }, description: "Run Summarize" },
      explain: { suggested_key: { default: "Ctrl+Shift+2" }, description: "Run Explain Like I'm 5" },
      cite: { suggested_key: { default: "Ctrl+Shift+3" }, description: "Run Citation Finder" },
      translate: { suggested_key: { default: "Ctrl+Shift+4" }, description: "Run Translate Text" }
    },
    content_security_policy: {
      extension_pages: `script-src 'self'; object-src 'self'; connect-src 'self' ${SERVER_ORIGIN} https://extensionpay.com; media-src 'self' blob:`
    }
  }
});
