#!/usr/bin/env node
"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");

const ASSETS = process.env.CURSOR_ASSETS_DIR
  ? path.resolve(process.env.CURSOR_ASSETS_DIR)
  : path.resolve(
      process.env.USERPROFILE || process.env.HOME,
      ".cursor/projects/c-Users-Desktop-Shoes/assets"
    );
const OUT = path.resolve(__dirname, "../../frontend/public/images/product-sources");

/** Cursor assets UUID → repo filename (see localProductPhotos.js). */
const COPY_MAP = [
  ["image-b55b3255-c644-4473-a349-e253370121eb.png", "nike-air-max-270.png"],
  ["image-7058c9fc-64f6-452e-b40c-874b5b146c1c.png", "nike-air-force-1.png"],
  ["image-fd8b7882-df48-49ff-900c-d83e03d97504.png", "nike-air-max-90.png"],
  ["image-f3f198d4-35b8-4953-a597-e005c7a57184.png", "nike-dunk-low-panda.png"],
  ["image-241bcd15-182a-4401-bc51-9f0d7dbf3955.png", "nike-blazer-mid.png"],
  ["image-89a98771-7aca-468d-858f-5a9d9896015c.png", "nike-lebron.png"],
  ["image-1884ab31-7ef8-4719-b2e8-c323e3011948.png", "jordan-1-chicago.png"],
  ["image-988d9e78-4b45-4d2e-8743-6ff78566678f.png", "jordan-4-military-blue.png"],
  ["image-8ae2c069-51a6-49f0-82b2-b4d074c93829.png", "jordan-11-bred-low.png"],
  ["image-8d9f0e19-c006-4d54-8485-51ddc4b01dc1.png", "nike-pegasus-42.png"],
  ["image-b593efd9-7155-4886-a697-82e971545f88.png", "nike-air-max-dn8-black-green.png"],
  ["image-b8fb7912-140a-41c4-af9e-2522c0449a3d.png", "nike-vomero-plus-vivid-purple.png"],
  ["image-8e4cf53e-bb37-4803-bfb6-592a365b0596.png", "nike-vomero-plus-vivid-purple-side.png"],
  ["image-82764c48-86f6-45bb-8db6-5140e7cdb617.png", "nike-vomero-plus-vivid-purple-top.png"],
  ["image-06bb62a4-cdf6-48db-ae11-b41918660ddc.png", "nike-vomero-plus-vivid-purple-front.png"],
  ["image-53ceeb13-82a1-4a16-98a7-a75519de5dcf.png", "nike-vomero-plus-vivid-purple-three-quarter.png"],
  ["image-91d6d057-fe69-4b84-ba09-126035235f23.png", "nike-vomero-plus-vivid-purple-detail.png"],
  ["image-9de096ff-a65f-45e0-b78c-36f061df31aa.png", "nike-alphafly-4.png"],
  ["image-7d5342ee-e54d-4a90-aa59-aba649be7b23.png", "nike-vomero-premium.png"],
  ["image-ca1e80c8-21d1-4da9-ad7c-e106157612d2.png", "nike-pegasus-plus-2.png"],
];

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  for (const [src, dest] of COPY_MAP) {
    const from = path.join(ASSETS, src);
    const to = path.join(OUT, dest);
    try {
      await fs.copyFile(from, to);
      console.log("✓", dest);
    } catch (e) {
      console.error("✗", dest, e.message);
    }
  }
}

main();