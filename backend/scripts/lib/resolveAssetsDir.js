"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../../..");

/**
 * Local image import scripts may read from CURSOR_ASSETS_DIR, repo /assets,
 * or the Cursor agent store for this workspace (any drive letter).
 */
function resolveAssetsDir() {
  if (process.env.CURSOR_ASSETS_DIR) {
    return path.resolve(process.env.CURSOR_ASSETS_DIR);
  }

  const repoAssets = path.join(REPO_ROOT, "assets");
  if (fs.existsSync(repoAssets)) {
    return repoAssets;
  }

  const home = process.env.USERPROFILE || process.env.HOME;
  if (!home) {
    return repoAssets;
  }

  const projectsDir = path.join(home, ".cursor", "projects");
  try {
    const matches = fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /desktop-shoes$/i.test(d.name))
      .map((d) => path.join(projectsDir, d.name, "assets"))
      .filter((dir) => fs.existsSync(dir));
    if (matches.length > 0) {
      return matches[0];
    }
  } catch {
    /* fallback below */
  }

  return path.join(projectsDir, "c-Users-Desktop-Shoes", "assets");
}

module.exports = { REPO_ROOT, resolveAssetsDir };