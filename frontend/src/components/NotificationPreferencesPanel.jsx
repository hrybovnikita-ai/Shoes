import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useToast } from "./Toast";
import "../styles/notifications.css";

const LABELS = {
  order: "Orders",
  payment: "Payments",
  price: "Price drops",
  arrival: "New arrivals",
  promo: "Promotions & flash sales",
  gift: "Gift cards",
  security: "Account security",
};

export default function NotificationPreferencesPanel({ getToken }) {
  const { notify } = useToast();
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const token = await getToken();
      const data = await shoesAPI.getNotificationPreferences(token);
      setPrefs(data.preferences || {});
    } catch (err) {
      notify(err.message, { type: "error" });
    }
  }, [getToken, notify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function toggle(category, channel) {
    if (!prefs) return;
    const next = {
      ...prefs,
      [category]: {
        ...prefs[category],
        [channel]: !prefs[category]?.[channel],
      },
    };
    setPrefs(next);
    setBusy(true);
    try {
      const token = await getToken();
      const data = await shoesAPI.updateNotificationPreferences(next, token);
      setPrefs(data.preferences);
      notify("Notification preferences saved.");
    } catch (err) {
      notify(err.message, { type: "error" });
      load();
    } finally {
      setBusy(false);
    }
  }

  if (!prefs) return <p className="notif-prefs-loading">Loading notification preferences…</p>;

  return (
    <div className="notif-prefs" data-testid="notification-preferences">
      <h3>Notification preferences</h3>
      <p className="notif-prefs-hint">Choose how SHOES reaches you. In-app alerts always respect your account session.</p>
      <ul className="notif-prefs-grid">
        {Object.keys(LABELS).map((cat) => (
          <li key={cat} className="notif-prefs-row glass-panel">
            <span className="notif-prefs-label">{LABELS[cat]}</span>
            <label className="notif-pref-toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs[cat]?.inApp)}
                disabled={busy}
                onChange={() => toggle(cat, "inApp")}
              />
              In-app
            </label>
            <label className="notif-pref-toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs[cat]?.email)}
                disabled={busy}
                onChange={() => toggle(cat, "email")}
              />
              Email
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}