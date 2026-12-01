// Only published synthetic test cards are accepted. Never persist or transmit these fields.
export const DEMO_CARDS = Object.freeze({visa: "4242424242424242", mastercard: "5555555555554444", decline: "4000000000000002"});
export function validateDemoCard(card, now = new Date()) {
  if (!card.name?.trim() || card.name.trim().length < 2) return "Enter a demo cardholder name.";
  const number = String(card.number || "").replace(/\s/g, "");
  if (!Object.values(DEMO_CARDS).includes(number)) return "Use a displayed demo card number. Do not enter real card details.";
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(card.expiry || "");
  if (!match || new Date(2000 + Number(match[2]), Number(match[1]), 1) <= now) return "Enter a valid future expiry date (MM/YY).";
  if (card.cvc !== "123") return "Use demo security code 123.";
  if (number === DEMO_CARDS.decline) return "Demo payment declined. No order was created. Try the demo Visa or Mastercard.";
  return "";
}
