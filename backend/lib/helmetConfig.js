"use strict";

/** Helmet when installed; otherwise keep existing manual headers in app.js. */
function applyHelmet(app) {
  try {
    const helmet = require("helmet");
    app.use(
      helmet({
        contentSecurityPolicy: false,
        crossOriginEmbedderPolicy: false,
      })
    );
    return true;
  } catch {
    return false;
  }
}

module.exports = { applyHelmet };