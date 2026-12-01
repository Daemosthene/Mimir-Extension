// Upgrade dialog: ExtensionPay checkout/login and the live price from its plans.
import ExtPay from "extpay";
import { EXTPAY_ID } from "@/lib/config";
import { formatPlans } from "@/lib/plans";
import { t } from "@/lib/i18n";
import { byId } from "./dom";

const extpay = ExtPay(EXTPAY_ID);

export function showUpgrade(message = t("upgradePitch")): void {
  byId("mimir-upgrade-modal-msg").textContent = message;
  byId("mimir-upgrade-modal").hidden = false;
  byId("mimir-upgrade-modal-btn").focus();
}

export function initUpgrade(): void {
  const modal = byId("mimir-upgrade-modal");
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") modal.hidden = true;
  });
  byId("mimir-upgrade-modal-btn").addEventListener("click", () => void extpay.openPaymentPage());
  byId("mimir-upgrade-modal-login").addEventListener("click", () => void extpay.openLoginPage());

  extpay.getPlans()
    .then((plans) => {
      if (plans.length) byId("mimir-upgrade-modal-price").textContent = formatPlans(plans);
    })
    .catch(() => { /* offline, or plans not set up yet */ });
}
