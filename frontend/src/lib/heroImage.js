import { productImageSrc } from "./format";

/** Prefer transparent hero cutout when generated alongside catalog WebP. */
export function heroProductImageSrc(imageUrl) {
  const base = productImageSrc(imageUrl);
  if (base.startsWith("http://") || base.startsWith("https://")) return base;
  if (!base.includes("/images/products/") || !base.endsWith(".webp")) return base;
  if (base.includes("-hero.webp")) return base;
  return base.replace(/\.webp$/, "-hero.webp");
}

/** PDP / gallery display — prefer transparent cutouts for catalog WebP. */
export function galleryDisplaySrc(imageUrl) {
  const base = productImageSrc(imageUrl);
  if (base.startsWith("http://") || base.startsWith("https://")) return base;
  if (base.includes("/images/products/") && base.endsWith(".webp") && !/-hero\.webp$/.test(base) && !/-\d+\.webp$/.test(base)) {
    return base.replace(/\.webp$/, "-hero.webp");
  }
  return base;
}