import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../auth/AuthContext";
import useNotifications from "../hooks/useNotifications";
import useDocumentMeta from "../hooks/useDocumentMeta";
import "../styles/notifications.css";

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "order", label: "Orders" },
  { id: "payment", label: "Payments" },
  { id: "price", label: "Price drops" },
  { id: "arrival", label: "Arrivals" },
  { id: "promo", label: "Promos" },
  { id: "gift", label: "Gift cards" },
  { id: "security", label: "Security" },
];

const ICONS = {
  package: "📦",
  wallet: "💳",
  tag: "🏷",
  spark: "✦",
  gift: "🎁",
  shield: "🛡",
  bell: "🔔",
};

function timeAgo(iso) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr > 1 ? "s" : ""} ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationsPage() {
  useDocumentMeta({ title: "Notifications", noindex: true });
  const { getToken } = useAuth();
  const reduceMotion = useReducedMotion();
  const [filter, setFilter] = useState("all");
  const { items, unreadCount, loading, markRead, markAllRead, remove, live } = useNotifications({ getToken });

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((n) => n.category === filter);
  }, [items, filter]);

  return (
    <main className="notif-page" id="main-content">
      <motion.div
        className="notif-page-inner glass-panel"
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="notif-page-head">
          <motion.div layout={!reduceMotion}>
            <h1>
              Notifications<span className="dot">.</span>
            </h1>
            <p className="notif-page-sub">
              Black &amp; lime alerts for orders, drops, and account activity.
              <span className={`notif-live ${live ? "is-live" : ""}`}>{live ? " Real-time" : " Polling fallback"}</span>
            </p>
          </motion.div>
          <div className="notif-page-actions">
            {unreadCount > 0 ? <span className="notif-pill">{unreadCount} new</span> : null}
            <button type="button" className="notif-mark-all" onClick={markAllRead} disabled={!unreadCount}>
              Mark all as read
            </button>
          </div>
        </header>

        <nav className="notif-filters" aria-label="Notification categories">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={filter === c.id ? "is-active" : undefined}
              onClick={() => setFilter(c.id)}
            >
              {c.label}
            </button>
          ))}
        </nav>

        {loading && !items.length ? (
          <p className="notif-loading" role="status">
            Loading…
          </p>
        ) : null}

        <ul className="notif-page-list">
          {filtered.length === 0 ? (
            <li className="notif-empty">No notifications in this category.</li>
          ) : (
            filtered.map((n, i) => (
              <motion.li
                key={n.id}
                className={`notif-card notif-card-page${n.read ? " is-read" : ""}`}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.04, 0.3) }}
              >
                <span className="notif-card-icon" aria-hidden="true">
                  {ICONS[n.icon] || ICONS.bell}
                </span>
                <div className="notif-card-body">
                  <strong>{n.title}</strong>
                  <p>{n.body}</p>
                  <small>{timeAgo(n.createdAt)}</small>
                </div>
                <div className="notif-card-actions">
                  {!n.read ? (
                    <button type="button" onClick={() => markRead(n.id)}>
                      Mark read
                    </button>
                  ) : null}
                  <button type="button" className="danger" onClick={() => remove(n.id)}>
                    Delete
                  </button>
                </div>
              </motion.li>
            ))
          )}
        </ul>
      </motion.div>
    </main>
  );
}