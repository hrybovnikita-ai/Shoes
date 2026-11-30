"use strict";

const crypto = require("node:crypto");

const GUEST = "shoes_guest";
const CSRF = "shoes_csrf";
const MAX_AGE = 60 * 60 * 24 * 30;

function cookieSecure() {
  return process.env.NODE_ENV === "production";
}

function serialize(name, value, { httpOnly, maxAge = MAX_AGE }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "SameSite=Lax",
  ];
  if (httpOnly) parts.push("HttpOnly");
  if (cookieSecure()) parts.push("Secure");
  return parts.join("; ");
}

function readCookies(req) {
  const header = req.headers?.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function guestCookie(req, res, next) {
  const cookies = readCookies(req);
  const existing = cookies[GUEST];
  const guestId = /^[a-f0-9]{32}$/.test(existing || "") ? existing : crypto.randomBytes(16).toString("hex");
  req.guestId = guestId;
  if (!existing || existing !== guestId) {
    res.append("Set-Cookie", serialize(GUEST, guestId, { httpOnly: true }));
  }
  if (!cookies[CSRF] || cookies[CSRF].length < 16) {
    res.append("Set-Cookie", serialize(CSRF, crypto.randomBytes(16).toString("hex"), { httpOnly: false }));
  }
  const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  const bearer = /^Bearer\s+\S+/i.test(req.get("authorization") || "");
  if (mutating && cookies[GUEST] && !bearer) {
    const sent = req.get("x-shoes-csrf") || "";
    if (!cookies[CSRF] || sent !== cookies[CSRF]) {
      return res.status(403).json({ success: false, message: "CSRF check failed" });
    }
  }
  next();
}

module.exports = { guestCookie, readCookies, GUEST, CSRF };