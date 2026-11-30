/** Never throw. Analytics must not crash the storefront. */
export function trackAnalyticsSafe(api, event) {
  try {
    const fn = api?.trackAnalytics;
    if (typeof fn !== "function") return Promise.resolve({ recorded: false, skipped: true });
    const result = fn.call(api, event);
    if (result && typeof result.then === "function") {
      return result.catch(() => ({ recorded: false }));
    }
    return Promise.resolve(result ?? { recorded: false });
  } catch {
    return Promise.resolve({ recorded: false });
  }
}