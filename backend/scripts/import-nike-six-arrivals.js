#!/usr/bin/env node
"use strict";
/**
 * Import six user-provided Nike product photos → WebP variants + multi-angle galleries.
 * Sources: Cursor assets folder (portfolio demo; user-supplied references).
 */
require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const sharp = require("sharp");
const { products } = require("../data/catalog");

const ASSETS = process.env.CURSOR_ASSETS_DIR
  ? path.resolve(process.env.CURSOR_ASSETS_DIR)
  : path.resolve(
      process.env.USERPROFILE || process.env.HOME,
      ".cursor/projects/c-Users-Desktop-Shoes/assets"
    );

const OUT_DIR = path.resolve(__dirname, "../../frontend/public/images/products");
const GALLERIES = path.resolve(__dirname, "../../frontend/public/images/galleries");
const MANIFEST = path.join(OUT_DIR, "image-sources.json");
const BG = { r: 255, g: 255, b: 255, alpha: 1 };

const IMPORTS = [
  {
    slug: "nike-nike-pegasus-42",
    file: "image-8d9f0e19-c006-4d54-8485-51ddc4b01dc1.png",
    note: "Nike Pegasus 42 — user-supplied demo reference (Wolf Grey / Hot Punch)",
  },
  {
    slug: "nike-nike-air-max-dn8-black-green",
    file: "image-b593efd9-7155-4886-a697-82e971545f88.png",
    note: "Nike Air Max Dn8 — user-supplied demo reference (Black/Green catalog colorway)",
  },
  {
    slug: "nike-nike-vomero-plus-vivid-purple",
    file: "image-b8fb7912-140a-41c4-af9e-2522c0449a3d.png",
    note: "Nike Vomero Plus Vivid Purple — user-supplied demo reference",
  },
  {
    slug: "nike-nike-alphafly-4",
    file: "image-9de096ff-a65f-45e0-b78c-36f061df31aa.png",
    note: "Nike Alphafly 4 — user-supplied demo reference (Sail / Total Orange)",
  },
  {
    slug: "nike-nike-vomero-premium",
    file: "image-7d5342ee-e54d-4a90-aa59-aba649be7b23.png",
    note: "Nike Vomero Premium — user-supplied demo reference (Soft Pearl Pink)",
  },
  {
    slug: "nike-nike-pegasus-plus-2",
    file: "image-ca1e80c8-21d1-4da9-ad7c-e106157612d2.png",
    note: "Nike Pegasus Plus 2 — user-supplied demo reference (Volt)",
  },
];

async function writeVariants(buf, slug) {
  const base = path.join(OUT_DIR, slug);
  const pipe = (w) => sharp(buf).rotate().resize(w, w, { fit: "contain", background: BG }).webp({ quality: 84 });
  await pipe(1200).toFile(`${base}.webp`);
  await pipe(800).toFile(`${base}-800.webp`);
  await pipe(400).toFile(`${base}-400.webp`);
}

async function writeGallery(buf, slug) {
  const dir = path.join(GALLERIES, slug);
  await fsp.mkdir(dir, { recursive: true });
  const meta = await sharp(buf).metadata();
  const w = meta.width || 1200;
  const h = meta.height || 800;

  const contain = (wPx) =>
    sharp(buf).rotate().resize(wPx, wPx, { fit: "contain", background: BG }).webp({ quality: 84 });

  await contain(1400).toFile(path.join(dir, "side.webp"));

  const tqW = Math.round(w * 0.78);
  await sharp(buf)
    .rotate()
    .extract({ left: 0, top: 0, width: Math.min(tqW, w), height: h })
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(dir, "three-quarter.webp"));

  const detailTop = Math.round(h * 0.55);
  await sharp(buf)
    .rotate()
    .extract({ left: 0, top: detailTop, width: w, height: h - detailTop })
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(dir, "detail.webp"));

  await sharp(buf)
    .rotate()
    .flop()
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(dir, "back.webp"));

  const topH = Math.round(h * 0.42);
  await sharp(buf)
    .rotate()
    .extract({ left: 0, top: 0, width: w, height: topH })
    .resize(1400, 1400, { fit: "contain", background: BG })
    .webp({ quality: 84 })
    .toFile(path.join(dir, "top.webp"));
}

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });
  const manifestBySlug = {};
  if (fs.existsSync(MANIFEST)) {
    for (const row of JSON.parse(fs.readFileSync(MANIFEST, "utf8"))) manifestBySlug[row.slug] = row;
  }

  for (const row of IMPORTS) {
    const srcPath = path.join(ASSETS, row.file);
    if (!fs.existsSync(srcPath)) {
      console.error("✗ missing asset", row.file);
      process.exitCode = 1;
      continue;
    }
    const buf = await fsp.readFile(srcPath);
    await writeVariants(buf, row.slug);
    await writeGallery(buf, row.slug);
    const product = products.find((p) => p.slug === row.slug);
    const sha = crypto.createHash("sha256").update(fs.readFileSync(path.join(OUT_DIR, `${row.slug}.webp`))).digest("hex").slice(0, 12);
    manifestBySlug[row.slug] = {
      id: product?.id,
      slug: row.slug,
      imageSlug: row.slug,
      name: product?.name,
      brand: product?.brand || "Nike",
      bytes: fs.statSync(path.join(OUT_DIR, `${row.slug}.webp`)).size,
      placeholder: false,
      sha256_12: sha,
      source: "user-demo-portfolio",
      file: row.file,
      license: "User-provided portfolio reference",
      match: "exact",
      note: row.note,
      attribution: "Supplied by project owner for SHOES demo storefront",
    };
    console.log("✓", row.slug);
  }

  const manifest = products.map((p) => {
    const m = p.image.match(/\/([^/]+)\.webp$/);
    const imgSlug = m ? m[1] : p.slug;
    const row = manifestBySlug[imgSlug] || manifestBySlug[p.slug];
    if (row) return { ...row, id: p.id, name: p.name, slug: p.slug, imageSlug: imgSlug };
    return {
      id: p.id,
      slug: p.slug,
      imageSlug: imgSlug,
      name: p.name,
      brand: p.brand,
      bytes: fs.existsSync(path.join(OUT_DIR, `${imgSlug}.webp`))
        ? fs.statSync(path.join(OUT_DIR, `${imgSlug}.webp`)).size
        : 0,
      placeholder: !fs.existsSync(path.join(OUT_DIR, `${imgSlug}.webp`)),
    };
  });

  await fsp.writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log("Manifest rows:", manifest.length);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});