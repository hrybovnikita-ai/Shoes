import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { shoesAPI } from "../api";

const STORAGE_KEY = "shoes-support-thread";

function socketUrl() {
  if (import.meta.env.VITE_SOCKET_URL) return import.meta.env.VITE_SOCKET_URL;
  const fromApi = import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, "");
  if (fromApi) return fromApi;
  if (import.meta.env.DEV) return "http://localhost:5000";
  return typeof window !== "undefined" ? window.location.origin : "";
}

function readStored() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function writeStored(data) {
  try {
    if (data) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export default function useLiveSupport({ user, getToken }) {
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState(() => {
    if (typeof window === "undefined") return null;
    const stored = readStored();
    return stored?.id ? { id: stored.id, guestToken: stored.guestToken } : null;
  });
  const [messages, setMessages] = useState([]);
  const [agentsOnline, setAgentsOnline] = useState(false);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const socketRef = useRef(null);

  const guestToken = thread?.guestToken || readStored()?.guestToken;

  const refreshMessages = useCallback(async () => {
    if (!thread?.id) return;
    const token = user ? await getToken?.().catch(() => null) : null;
    const r = await shoesAPI.supportMessages(thread.id, { token, guestToken });
    setMessages(r.messages || []);
    await shoesAPI.supportMarkRead(thread.id, { token, guestToken }).catch(() => {});
    setUnread(0);
  }, [thread, user, getToken, guestToken]);

  useEffect(() => {
    let active = true;
    shoesAPI.supportStatus().then((r) => {
      if (active) setAgentsOnline(Boolean(r.online));
    });
    const poll = setInterval(() => {
      shoesAPI.supportStatus().then((r) => active && setAgentsOnline(Boolean(r.online)));
    }, 30000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    (async () => {
      try {
        const token = await getToken();
        const summary = await shoesAPI.supportSummary(token);
        if (active && summary.unread) setUnread(summary.unread);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      active = false;
    };
  }, [user, getToken, messages.length]);

  useEffect(() => {
    if (!open) return undefined;
    const kick = setTimeout(() => {
      void refreshMessages();
    }, 0);
    const poll = setInterval(() => {
      void refreshMessages();
    }, 20000);
    return () => {
      clearTimeout(kick);
      clearInterval(poll);
    };
  }, [open, refreshMessages]);

  useEffect(() => {
    if (!open || !thread?.id) return undefined;
    let active = true;
    (async () => {
      try {
        const token = user ? await getToken?.() : null;
        const socket = io(socketUrl(), {
          path: "/socket.io",
          transports: ["websocket", "polling"],
          auth: token ? { token } : {},
          reconnection: true,
          reconnectionAttempts: 6,
        });
        socketRef.current = socket;
        socket.on("connect", () => setLive(true));
        socket.on("disconnect", () => setLive(false));
        socket.emit("support:join", { threadId: thread.id, guestToken }, (ack) => {
          if (!ack?.ok) setLive(false);
        });
        socket.on("support:update", (payload) => {
          if (payload?.message && payload.threadId === thread.id) {
            setMessages((list) => [...list, payload.message]);
            if (!open) setUnread((n) => n + 1);
          }
          if (payload?.type === "presence") {
            shoesAPI.supportStatus().then((r) => setAgentsOnline(Boolean(r.online)));
          }
        });
      } catch {
        if (active) setLive(false);
      }
    })();
    return () => {
      active = false;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [open, thread?.id, user, getToken, guestToken]);

  async function ensureThread({ guestName, guestEmail } = {}) {
    setBusy(true);
    setError("");
    try {
      const token = user ? await getToken() : null;
      let next = null;
      if (user) {
        const current = await shoesAPI.supportCurrentThread(token);
        if (current.thread) next = current.thread;
        else next = (await shoesAPI.supportOpenThread(null, token)).thread;
      } else {
        next = (
          await shoesAPI.supportOpenThread({ guestName, guestEmail }, null)
        ).thread;
        writeStored({ id: next.id, guestToken: next.guestToken });
      }
      setThread(next);
      const loaded = await shoesAPI.supportMessages(next.id, {
        token,
        guestToken: next.guestToken,
      });
      setMessages(loaded.messages || []);
      return next;
    } catch (e) {
      setError(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(body) {
    if (!thread?.id || !body?.trim()) return;
    setBusy(true);
    setError("");
    try {
      const token = user ? await getToken?.().catch(() => null) : null;
      const message = (
        await shoesAPI.supportSend(
          thread.id,
          { body: body.trim() },
          { token, guestToken: thread.guestToken || guestToken }
        )
      ).message;
      setMessages((list) => (list.some((m) => m.id === message.id) ? list : [...list, message]));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return {
    open,
    setOpen,
    thread,
    setThread,
    messages,
    agentsOnline,
    unread,
    error,
    busy,
    live,
    ensureThread,
    sendMessage,
    refreshMessages,
  };
}