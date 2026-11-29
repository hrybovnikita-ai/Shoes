/** Local E2E storefront URL (Vite dev). */
export const DEFAULT_E2E_FRONTEND = "http://shoes.localhost:5173";

/** @param {string} base full URL */
export function assertLocalE2eBase(base) {
  const host = new URL(base).hostname.toLowerCase();
  const ok = host === "127.0.0.1" || host === "localhost" || host.endsWith(".localhost");
  if (!ok) throw new Error("E2E only runs against local dev hosts");
}