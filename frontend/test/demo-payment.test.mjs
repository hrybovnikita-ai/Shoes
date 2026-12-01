import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_CARDS, validateDemoCard } from "../src/checkout/demoPayment.js";

const future = { name: "Test Shopper", expiry: "12/34", cvc: "123" };

test("accepts published Visa and Mastercard demo numbers only", () => {
  assert.equal(validateDemoCard({ ...future, number: "4242 4242 4242 4242" }, new Date("2026-12-01")), "");
  assert.equal(validateDemoCard({ ...future, number: DEMO_CARDS.mastercard }, new Date("2026-12-01")), "");
});

test("rejects real-looking cards, expired dates, wrong CVC, and the decline card", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  assert.match(validateDemoCard({ ...future, number: "4111111111111111" }, now), /demo card/i);
  assert.match(validateDemoCard({ ...future, number: DEMO_CARDS.visa, name: " " }, now), /name/i);
  assert.match(validateDemoCard({ ...future, number: DEMO_CARDS.visa, expiry: "11/26" }, now), /expiry/i);
  assert.match(validateDemoCard({ ...future, number: DEMO_CARDS.visa, cvc: "999" }, now), /123/);
  assert.match(validateDemoCard({ ...future, number: DEMO_CARDS.decline }, now), /declined/i);
});

test("December demo expiry stays valid through the end of that month", () => {
  assert.equal(
    validateDemoCard({ ...future, number: DEMO_CARDS.visa, expiry: "12/26" }, new Date("2026-12-31T23:00:00")),
    "",
  );
  assert.match(
    validateDemoCard({ ...future, number: DEMO_CARDS.visa, expiry: "12/26" }, new Date("2027-01-01T00:00:01")),
    /expiry/i,
  );
});
