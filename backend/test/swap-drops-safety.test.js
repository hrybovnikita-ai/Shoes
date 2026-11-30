"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const safety = require("../safety/service");

test("safety policy exposes demo rules", () => {
  const p = safety.policy();
  assert.ok(p.summary.includes("demo"));
  assert.ok(p.blocks.includes("swap"));
});