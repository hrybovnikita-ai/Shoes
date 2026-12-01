/**
 * In-app browsers (Telegram, Instagram, …) block Google OAuth
 * (disallowed_useragent). Email/password still works.
 */

const EMBEDDED = [
  [/Telegram/i, "Telegram"],
  [/Instagram/i, "Instagram"],
  [/\bFBAN|FBAV|FB_IAB|Facebook/i, "Facebook"],
  [/TikTok|musical_ly|Bytedance/i, "TikTok"],
  [/Line\//i, "LINE"],
  [/Snapchat/i, "Snapchat"],
  [/MicroMessenger|WeChat/i, "WeChat"],
  [/Twitter|X\/\d/i, "X"],
];

export function classifyUserAgent(ua = "") {
  const agent = String(ua || "");
  for (const [pattern, name] of EMBEDDED) {
    if (pattern.test(agent)) return { embedded: true, name };
  }
  const ios = /iPhone|iPad|iPod/i.test(agent);
  if (ios && /AppleWebKit/i.test(agent) && !/Safari/i.test(agent)) {
    return { embedded: true, name: "this in-app browser" };
  }
  if (/; wv\)|WebView/i.test(agent)) {
    return { embedded: true, name: "this in-app browser" };
  }
  return { embedded: false, name: "" };
}

export function detectEmbeddedBrowser() {
  if (typeof navigator === "undefined") return { embedded: false, name: "" };
  return classifyUserAgent(navigator.userAgent || "");
}

export function preferredBrowserLabel(ua = typeof navigator !== "undefined" ? navigator.userAgent : "") {
  if (/iPhone|iPad|iPod/i.test(ua)) return "Safari";
  if (/Android/i.test(ua)) return "Chrome";
  return "your browser";
}

/** Android Chrome intent. iOS has no reliable leave-webview URL, so return the https link. */
export function externalOpenUrl(href, ua = typeof navigator !== "undefined" ? navigator.userAgent : "") {
  const target = href || (typeof location !== "undefined" ? location.href : "https://shoes-red-alpha.vercel.app/");
  if (!/Android/i.test(ua)) return target;
  try {
    const url = new URL(target);
    const fallback = encodeURIComponent(target);
    return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return target;
  }
}
