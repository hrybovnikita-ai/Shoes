import { normalizePromoCode } from "../lib/pricing";

export function applyPromoCode(promoInput, { setPromoCode, setPromoMessage, savePromo, isValidPromoCode, normalize = normalizePromoCode }) {
  const code = normalize(promoInput);
  if (!code) {
    setPromoCode("");
    savePromo("");
    setPromoMessage("Promo code removed.");
  } else if (isValidPromoCode(code)) {
    setPromoCode(code);
    savePromo(code);
    setPromoMessage(`${code} applied.`);
  } else {
    setPromoMessage("Invalid promo code.");
  }
}