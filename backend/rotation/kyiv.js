"use strict";

const TZ = "Europe/Kyiv";

function kyivDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(date);
}

function previousKyivDateKey(date = new Date()) {
  const key = kyivDateKey(date);
  const [y, m, d] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d - 1));
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(utc);
}

/** Seconds until next midnight in Europe/Kyiv (minimum 60). */
function secondsUntilKyivMidnight(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  const s = Number(parts.find((p) => p.type === "second")?.value || 0);
  const elapsed = h * 3600 + m * 60 + s;
  return Math.max(60, 24 * 3600 - elapsed + 1);
}

module.exports = { TZ, kyivDateKey, previousKyivDateKey, secondsUntilKyivMidnight };