import { useState } from "react";
import { detectEmbeddedBrowser, externalOpenUrl, preferredBrowserLabel } from "./embeddedBrowser";

export default function OpenInBrowserModal({ open, onClose }) {
  const [copied, setCopied] = useState(false);
  if (!open) return null;
  const { name } = detectEmbeddedBrowser();
  const browser = preferredBrowserLabel();
  const pageUrl = typeof location !== "undefined" ? location.href : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function openOutside() {
    const next = externalOpenUrl(pageUrl);
    if (next.startsWith("intent:")) {
      window.location.href = next;
      return;
    }
    copyLink();
  }

  return (
    <div className="oauth-bridge" role="presentation" onClick={onClose}>
      <div
        className="oauth-bridge-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="oauth-bridge-title"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="oauth-bridge-kicker">Google sign-in</p>
        <h2 id="oauth-bridge-title">Open SHOES in {browser}</h2>
        <p>
          {name || "This in-app browser"} blocks Google sign-in. Email and password still work on this page.
          For Google, open the same link in {browser}.
        </p>
        <ol>
          <li>Tap the menu (···) in {name === "Telegram" ? "Telegram" : "this app"}.</li>
          <li>Choose Open in {browser}.</li>
          <li>Tap Continue with Google again.</li>
        </ol>
        <div className="oauth-bridge-actions">
          <button type="button" className="auth-submit" onClick={openOutside}>
            {browser === "Chrome" ? "Open in Chrome" : `Copy link for ${browser}`}
          </button>
          <button type="button" className="auth-google" onClick={copyLink}>
            {copied ? "Link copied" : "Copy page link"}
          </button>
          <button type="button" className="auth-link" onClick={onClose}>
            Continue with email
          </button>
        </div>
      </div>
    </div>
  );
}
