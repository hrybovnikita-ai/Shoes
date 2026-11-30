#!/usr/bin/env node
"use strict";
require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const sharp = require("sharp");
const { products } = require("../data/catalog");

const SLUG = "nike-nike-book-1-be-legendary";
const ASSETS = process.env.CURSOR_ASSETS_DIR
  ? path.resolve(process.env.CURSOR_ASSETS_DIR)
  : path.resolve(process.env.USERPROFILE || process.env.HOME, ".cursor/projects/c-Users-Desktop-Shoes/assets");
const OUT_DIR = path.resolve(__dirname, "../../frontend/public/images/products");
const GALLERIES = path.resolve(__dirname, "../../frontend/public/images/galleries");
const MANIFEST = path.join(OUT_DIR, "image-sources.json");
const BG = { r: 255, g: 255, b: 255, alpha: 1 };

const GALLERY = {
  side: "image-62e1a681-816a-4eda-9d19-58e8c22551a4.png",
  "three-quarter": "image-ef022acd-7730-4cfe-9680-6a25d6fa2e35.png",
  detail: "image-ba4a9960-9ccb-439f-9985-5c383080847d.png",
};

async function writeVariants(buf) {
  const base = path.join(OUT_DIR, SLUG);
  const pipe = (w) => sharp(buf).rotate().resize(w, w, { fit: "contain", background: BG }).webp({ quality: 84 });
  await pipe(1200).toFile(`${base}.webp`);
  await pipe(800).toFile(`${base}-800.webp`);
  await pipe(400).toFile(`${base}-400.webp`);
}

async function writeGalleryFile(srcFile, angle) {
  await sharp(await fsp.readFile(path.join(ASSETS, srcFile)))
    .rotate()
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(GALLERIES, SLUG, `${angle}.webp`));
}

async function main() {
  await fsp.mkdir(path.join(GALLERIES, SLUG), { recursive: true });
  const primary = path.join(ASSETS, GALLERY.side);
  if (!fs.existsSync(primary)) {
    console.error("Missing", GALLERY.side);
    process.exit(1);
  }
  await writeVariants(await fsp.readFile(primary));
  for (const [angle, file] of Object.entries(GALLERY)) {
    if (!fs.existsSync(path.join(ASSETS, file))) {
      console.error("Missing", file);
      process.exit(1);
    }
    await writeGalleryFile(file, angle);
  }
  const product = products.find((p) => p.slug === SLUG);
  const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : [];
  const row = {
    id: product?.id,
    slug: SLUG,
    imageSlug: SLUG,
    name: product?.name,
    brand: "Nike",
    bytes: fs.statSync(path.join(OUT_DIR, `${SLUG}.webp`)).size,
    placeholder: false,
    sha256_12: crypto.createHash("sha256").update(fs.readFileSync(path.join(OUT_DIR, `${SLUG}.webp`))).digest("hex").slice(0, 12),
    source: "user-demo-portfolio",
    license: "User-provided portfolio reference",
    match: "exact",
    note: "Nike Book 1 Be Legendary — user-supplied demo references",
  };
  const idx = manifest.findIndex((m) => m.slug === SLUG);
  if (idx >= 0) manifest[idx] = { ...manifest[idx], ...row };
  else manifest.push(row);
  await fsp.writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log("✓", SLUG);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});