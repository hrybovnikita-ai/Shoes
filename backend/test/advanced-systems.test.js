"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { SQL_PROBE } = require("../lib/validation");
const { scoreFlags } = require("../fraud/service");
const loyalty = require("../loyalty/service");

test("SQL probe pattern blocks injection-like input", () => {
  assert.match("q=1; DROP TABLE shoes_users", SQL_PROBE);
  assert.doesNotMatch("nike air max", SQL_PROBE);
});

test("fraud score increases with severity", () => {
  const low = scoreFlags([{ severity: "info" }]);
  const high = scoreFlags([{ severity: "high" }, { severity: "warn" }]);
  assert.ok(high > low);
  assert.ok(high <= 100);
});

test("loyalty tiers are ordered", () => {
  assert.equal(loyalty.TIERS[0].name, "bronze");
  assert.ok(loyalty.TIERS[loyalty.TIERS.length - 1].min > loyalty.TIERS[0].min);
});