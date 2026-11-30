import test from "node:test";
import assert from "node:assert/strict";
import { getSocialLinks, normalizeSocialUrl } from "../src/data/socialLinks.js";

test("getSocialLinks always exposes four official networks", () => {
  const links = getSocialLinks();
  assert.equal(links.length, 4);
  assert.deepEqual(
    links.map((l) => l.id),
    ["instagram", "youtube", "facebook", "tiktok"],
  );
  for (const link of links) {
    assert.equal(typeof link.href, "string");
    assert.match(link.label, /^Follow SHOES on /);
  }
});

test("normalizeSocialUrl rejects invalid URLs and accepts https links", () => {
  assert.equal(normalizeSocialUrl(""), "");
  assert.equal(normalizeSocialUrl("not-a-url"), "");
  assert.equal(normalizeSocialUrl("javascript:alert(1)"), "");
  assert.equal(normalizeSocialUrl("https://www.instagram.com/shoes"), "https://www.instagram.com/shoes");
});