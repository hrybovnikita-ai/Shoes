#!/usr/bin/env node
"use strict";
/**
 * Build transparent -hero.webp cutouts for catalog product photos (studio white/grey bg).
 * Preserves sneaker pixels; only knocks out flat light backgrounds.
 */
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const PRODUCTS_DIR = path.resolve(__dirname, "../../frontend/public/images/products");

function alphaFromLightBg(data, channels) {
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const lum = (r + g + b) / 3;
    let a = data[i + 3];
    if (lum > 244 && sat < 0.07) {
      a = 0;
    } else if (lum > 218 && sat < 0.14) {
      const t = (lum - 218) / (244 - 218);
      a = Math.min(a, Math.round(255 * (1 - t * 0.95)));
    }
    data[i + 3] = a;
  }
}

async function cutoutFile(filePath) {
  const { data, info } = await sharp(filePath)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  alphaFromLightBg(data, info.channels);
  const out = filePath.replace(/\.webp$/, "-hero.webp");
  await sharp(data, { raw: info }).webp({ quality: 86, alphaQuality: 100, effort: 4 }).toFile(out);
  return out;
}

async function main() {
  const files = fs.readdirSync(PRODUCTS_DIR).filter((f) => f.endsWith(".webp") && !/-\d+\.webp$/.test(f) && !f.endsWith("-hero.webp"));
  let n = 0;
  for (const f of files) {
    await cutoutFile(path.join(PRODUCTS_DIR, f));
    n += 1;
  }
  const fallback = path.resolve(__dirname, "../../frontend/public/images/hero-sneaker-1200.webp");
  if (fs.existsSync(fallback)) {
    const heroOut = fallback.replace(/\.webp$/, "-hero.webp");
    await cutoutFile(fallback);
    fs.copyFileSync(heroOut, path.join(PRODUCTS_DIR, "hero-sneaker-1200-hero.webp"));
  }
  console.log(`hero cutouts — ${n} product images`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});