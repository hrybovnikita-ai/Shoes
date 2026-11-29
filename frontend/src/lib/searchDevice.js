const KEY = "shoes-search-device-v1";

export function getSearchDeviceKey() {
  try {
    let value = localStorage.getItem(KEY);
    if (value && /^[a-zA-Z0-9_-]{8,80}$/.test(value)) return value;
    value = `dev_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
    localStorage.setItem(KEY, value);
    return value;
  } catch {
    return "";
  }
}

export function searchHeaders() {
  const key = getSearchDeviceKey();
  return key ? { "x-shoes-device": key } : {};
}