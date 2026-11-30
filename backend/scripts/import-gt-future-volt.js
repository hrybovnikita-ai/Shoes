#!/usr/bin/env node
"use strict";
/** Import Nike G.T. Future Volt assets (user-provided) into public WebP product + gallery paths. */
require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const sharp = require("sharp");
const { products } = require("../data/catalog");

const SLUG = "nike-nike-gt-future-volt";
const ASSETS = process.env.CURSOR_ASSETS_DIR
  ? path.resolve(process.env.CURSOR_ASSETS_DIR)
  : path.resolve(process.env.USERPROFILE || process.env.HOME, ".cursor/projects/c-Users-Desktop-Shoes/assets");
const OUT_DIR = path.resolve(__dirname, "../../frontend/public/images/products");
const GALLERIES = path.resolve(__dirname, "../../frontend/public/images/galleries");
const MANIFEST = path.join(OUT_DIR, "image-sources.json");
const BG = { r: 255, g: 255, b: 255, alpha: 1 };

const GALLERY = {
  side: "image-602e5d52-f612-4139-a78d-097d956cc228.png",
  top: "image-a6ca4740-ea0c-4a6e-96ca-1bf78241bac3.png",
  "three-quarter": "image-75e0b9fe-0507-4b4b-9b8f-9710e6b9d04f.png",
  detail: "image-66c2f082-5c5e-4e94-893c-9de8073ec568.png",
  back: "image-321932df-48f7-4a83-9b4c-8c831c0858a6.png",
};

async function writeVariants(buf) {
  const base = path.join(OUT_DIR, SLUG);
  const pipe = (w) => sharp(buf).rotate().resize(w, w, { fit: "contain", background: BG }).webp({ quality: 84 });
  await pipe(1200).toFile(`${base}.webp`);
  await pipe(800).toFile(`${base}-800.webp`);
  await pipe(400).toFile(`${base}-400.webp`);
}

async function writeGalleryFile(srcFile, angle) {
  const srcPath = path.join(ASSETS, srcFile);
  const dir = path.join(GALLERIES, SLUG);
  await fsp.mkdir(dir, { recursive: true });
  await sharp(await fsp.readFile(srcPath))
    .rotate()
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(dir, `${angle}.webp`));
}

async function main() {
  const primary = path.join(ASSETS, GALLERY.side);
  if (!fs.existsSync(primary)) {
    console.error("Missing primary asset", GALLERY.side);
    process.exit(1);
  }
  const buf = await fsp.readFile(primary);
  await writeVariants(buf);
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
    note: "Nike G.T. Future Volt — user-supplied demo references",
    attribution: "Supplied by project owner for SHOES demo storefront",
  };
  const idx = manifest.findIndex((m) => m.slug === SLUG || m.imageSlug === SLUG);
  if (idx >= 0) manifest[idx] = { ...manifest[idx], ...row };
  else manifest.push(row);
  await fsp.writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log("✓", SLUG, "product + gallery written");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});