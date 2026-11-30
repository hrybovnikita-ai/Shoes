import { test } from "node:test";
import assert from "node:assert/strict";

function heroProductImageSrc(imageUrl) {
  if (typeof imageUrl !== "string" || !imageUrl.trim()) return "/images/products/placeholder.webp";
  const u = imageUrl.trim();
  const base = u.startsWith("/") || u.startsWith("http://") || u.startsWith("https://") ? u : `/${u}`;
  if (!base.includes("/images/products/") || !base.endsWith(".webp")) return base;
  if (base.includes("-hero.webp")) return base;
  return base.replace(/\.webp$/, "-hero.webp");
}

test("heroProductImageSrc appends -hero for catalog webp", () => {
  assert.equal(
    heroProductImageSrc("/images/products/nike-nike-air-max-270.webp"),
    "/images/products/nike-nike-air-max-270-hero.webp"
  );
});

test("heroProductImageSrc leaves non-catalog urls unchanged", () => {
  assert.equal(heroProductImageSrc("https://example.com/shoe.jpg"), "https://example.com/shoe.jpg");
});