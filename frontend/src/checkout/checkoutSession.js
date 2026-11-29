const KEY = "shoes-checkout-session-v1";

export function saveCheckoutSession(payload) {
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        savedAt: new Date().toISOString(),
        ...payload,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function readCheckoutSession() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.form || !Array.isArray(data.items) || !data.items.length) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearCheckoutSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}