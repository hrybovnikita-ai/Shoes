"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { products } = require("../data/catalog");

test("catalog has 82 unique demo products", () => {
  assert.equal(products.length, 82);
  const ids = new Set(products.map((p) => p.id));
  const slugs = new Set(products.map((p) => p.slug));
  const skus = new Set(products.map((p) => p.sku));
  const brands = new Set(products.map((p) => p.brand));
  assert.equal(ids.size, 82);
  assert.equal(slugs.size, 82);
  assert.equal(skus.size, 82);
  assert.ok(brands.size >= 10);
  assert.ok(products.every((p) => p.image && p.description && p.materials && p.sizeEu.length));
  assert.ok(products.every((p) => Array.isArray(p.sizeEu) && p.sizeEu.includes(36) && p.sizeEu.includes(46)));
  assert.ok(products.every((p) => /^SHOES-\d{4}$/.test(p.sku)));
});

test("catalog display names are unique per brand+colorway", () => {
  const keys = products.map((p) => `${p.brand}::${p.name}::${p.color}`.toLowerCase());
  assert.equal(new Set(keys).size, keys.length);
  const nike = products.filter((p) => p.brand === "Nike");
  assert.equal(nike.length, 25);
  assert.ok(nike.every((p) => p.price > 0 && p.oldPrice >= p.price));
});