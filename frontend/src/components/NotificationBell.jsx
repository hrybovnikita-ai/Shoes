import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import useNotifications from "../hooks/useNotifications";
import "../styles/notifications.css";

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

export default function NotificationBell() {
  const { user, getToken } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const reduceMotion = useReducedMotion();
  const { items, unreadCount, markRead, markAllRead, remove, live } = useNotifications({
    getToken,
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!user) return null;

  const preview = items.slice(0, 5);

  return (
    <div className="notif-bell-wrap" ref={ref}>
      <button
        type="button"
        className="icon-btn notif-bell-trigger"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        data-testid="notification-bell"
        onClick={() => setOpen((o) => !o)}
      >
        <Bell className="notif-bell-icon" size={20} strokeWidth={1.8} aria-hidden />
        {unreadCount > 0 ? <span className="notif-bell-badge">{unreadCount > 9 ? "9+" : unreadCount}</span> : null}
        <span className="sr-only">Notifications</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="notif-dropdown glass-panel"
            role="dialog"
            aria-label="Notifications"
            initial={reduceMotion ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
          >
            <motion.div layout={!reduceMotion} className="notif-dropdown-head">
              <h2>Notifications</h2>
              <div className="notif-dropdown-meta">
                {unreadCount > 0 ? <span className="notif-pill">{unreadCount} new</span> : null}
                <span className={`notif-live ${live ? "is-live" : ""}`} title={live ? "Real-time" : "Polling"}>
                  {live ? "● Live" : "↻ Poll"}
                </span>
              </div>
            </motion.div>
            <button type="button" className="notif-mark-all" onClick={() => markAllRead()} disabled={!unreadCount}>
              Mark all as read
            </button>

            <ul className="notif-list">
              {preview.length === 0 ? (
                <li className="notif-empty">You&apos;re all caught up.</li>
              ) : (
                preview.map((n) => (
                  <motion.li
                    layout={!reduceMotion}
                    key={n.id}
                    className={`notif-card${n.read ? " is-read" : ""}`}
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
                        <button type="button" onClick={() => markRead(n.id)} aria-label="Mark read">
                          ✓
                        </button>
                      ) : null}
                      <button type="button" onClick={() => remove(n.id)} aria-label="Delete">
                        ✕
                      </button>
                    </div>
                  </motion.li>
                ))
              )}
            </ul>

            <button
              type="button"
              className="notif-view-all"
              onClick={() => {
                setOpen(false);
                navigate("/notifications");
              }}
            >
              View all notifications →
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}