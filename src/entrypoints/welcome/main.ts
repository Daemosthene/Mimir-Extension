// Welcome page, opened once on first install.
import ExtPay from "extpay";
import { browser } from "wxt/browser";
import { EXTPAY_ID, PRIVACY_URL } from "@/lib/config";
import { localizeDom, t } from "@/lib/i18n";
import { formatPlans } from "@/lib/plans";
import { applyPalette } from "@/lib/theme";

const extpay = ExtPay(EXTPAY_ID);
const $ = (id: string) => document.getElementById(id)!;

localizeDom();
document.title = t("welcomeTitle");
($("privacy") as HTMLAnchorElement).href = PRIVACY_URL;

void browser.storage.local.get("theme").then(({ theme }) => {
  applyPalette(document.documentElement, theme);
});

// Select the sample so the user only has to right-click it.
$("select-sample").addEventListener("click", () => {
  const range = document.createRange();
  range.selectNodeContents($("sample"));
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
});

// Looked up now so the click can open the side panel synchronously (it needs the gesture).
let windowId: number | undefined;
void browser.windows.getCurrent().then((win) => { windowId = win.id; }).catch(() => {});
$("open-panel").addEventListener("click", () => {
  if (windowId !== undefined) void browser.sidePanel.open({ windowId }).catch(() => {});
});

$("shortcuts").addEventListener("click", () => {
  void browser.tabs.create({ url: "chrome://extensions/shortcuts" });
});

$("go-pro").addEventListener("click", () => void extpay.openPaymentPage());
extpay.getPlans()
  .then((plans) => { if (plans.length) $("price").textContent = t("proPrice", formatPlans(plans)); })
  .catch(() => {});
