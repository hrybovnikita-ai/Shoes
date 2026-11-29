import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { shoesAPI } from "../api";

function socketUrl() {
  if (import.meta.env.VITE_SOCKET_URL) return import.meta.env.VITE_SOCKET_URL;
  const fromApi = import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, "");
  if (fromApi) return fromApi;
  if (import.meta.env.DEV) return "http://localhost:5000";
  return typeof window !== "undefined" ? window.location.origin : "";
}

const POLL_MS = 25_000;

export default function useNotifications({ getToken, enabled = true } = {}) {
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);
  const socketRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const token = await getToken?.();
      if (!token) return;
      setLoading(true);
      const data = await shoesAPI.getNotifications(token, { limit: 50 });
      setItems(data.notifications || []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [enabled, getToken]);

  const applyUpdate = useCallback((payload) => {
    if (!payload) return;
    if (typeof payload.unreadDelta === "number" && payload.unreadDelta !== 0) {
      setUnreadCount((c) => Math.max(0, c + payload.unreadDelta));
    }
    if (payload.action === "created" && payload.notification) {
      setItems((prev) => {
        if (prev.some((n) => n.id === payload.notification.id)) return prev;
        return [payload.notification, ...prev].slice(0, 80);
      });
    }
    if (payload.action === "read" && payload.notification) {
      setItems((prev) => prev.map((n) => (n.id === payload.notification.id ? payload.notification : n)));
    }
    if (payload.action === "mark_all_read") {
      setItems((prev) => prev.map((n) => ({ ...n, read: true, readAt: n.readAt || new Date().toISOString() })));
      setUnreadCount(0);
    }
    if (payload.action === "deleted" && payload.id) {
      setItems((prev) => prev.filter((n) => n.id !== payload.id));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    const t = setTimeout(() => void refresh(), 0);
    const poll = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearTimeout(t);
      clearInterval(poll);
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !getToken) return undefined;
    let active = true;
    (async () => {
      try {
        const token = await getToken();
        if (!active || !token) return;
        const socket = io(socketUrl(), {
          path: "/socket.io",
          transports: ["websocket", "polling"],
          auth: { token },
          reconnection: true,
          reconnectionAttempts: 6,
        });
        socketRef.current = socket;
        socket.on("connect", () => setLive(true));
        socket.on("disconnect", () => setLive(false));
        socket.emit("notifications:subscribe", {}, (ack) => {
          if (!ack?.ok) setLive(false);
        });
        socket.on("notification:update", (payload) => applyUpdate(payload));
      } catch {
        setLive(false);
      }
    })();
    return () => {
      active = false;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [enabled, getToken, applyUpdate]);

  const markRead = useCallback(
    async (id) => {
      const token = await getToken?.();
      if (!token) return;
      const data = await shoesAPI.markNotificationRead(id, token);
      if (data.notification) applyUpdate({ action: "read", notification: data.notification, unreadDelta: 0 });
      await refresh();
    },
    [getToken, applyUpdate, refresh]
  );

  const markAllRead = useCallback(async () => {
    const token = await getToken?.();
    if (!token) return;
    await shoesAPI.markAllNotificationsRead(token);
    applyUpdate({ action: "mark_all_read", unreadDelta: 0 });
    setUnreadCount(0);
    await refresh();
  }, [getToken, applyUpdate, refresh]);

  const remove = useCallback(
    async (id) => {
      const token = await getToken?.();
      if (!token) return;
      const data = await shoesAPI.deleteNotification(id, token);
      applyUpdate({
        action: "deleted",
        id,
        unreadDelta: items.find((n) => n.id === id && !n.read) ? -1 : 0,
      });
      if (typeof data.unreadCount === "number") setUnreadCount(data.unreadCount);
    },
    [getToken, applyUpdate, items]
  );

  return {
    items,
    unreadCount,
    loading,
    live,
    refresh,
    markRead,
    markAllRead,
    remove,
  };
}