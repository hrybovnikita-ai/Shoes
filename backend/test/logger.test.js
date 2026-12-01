"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { redact } = require("../lib/logger");

test("redacts card, cvc, pan and other secrets", () => {
  const out = redact({
    authorization: "Bearer secret",
    cvc: "123",
    cvv: "999",
    pan: "4242424242424242",
    cardNumber: "5555555555554444",
    nested: { stripeSignature: "t=1,v1=abc" },
  });
  assert.equal(out.authorization, "[redacted]");
  assert.equal(out.cvc, "[redacted]");
  assert.equal(out.cvv, "[redacted]");
  assert.equal(out.pan, "[redacted]");
  assert.equal(out.cardNumber, "[redacted]");
  assert.equal(out.nested.stripeSignature, "[redacted]");
});

test("truncates deep objects instead of leaking nested payloads", () => {
  const deep = { a: { b: { c: { d: { e: { secret: "nope" } } } } } };
  const out = redact(deep);
  assert.equal(out.a.b.c.d.e, "[truncated]");
});
