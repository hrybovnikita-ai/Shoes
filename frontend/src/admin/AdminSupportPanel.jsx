import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import "../support/support.css";

export default function AdminSupportPanel() {
  const { getToken } = useAuth();
  const [threads, setThreads] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [online, setOnline] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadThreads = useCallback(async () => {
    const token = await getToken();
    const [list, summary] = await Promise.all([
      shoesAPI.adminSupportThreads(token),
      shoesAPI.adminSupportSummary(token),
    ]);
    setThreads(list.threads || []);
    if (!activeId && list.threads?.length) {
      const first = list.threads[0].id;
      setActiveId(first);
      const token2 = await getToken();
      const r = await shoesAPI.adminSupportMessages(first, token2);
      setMessages(r.messages || []);
      await shoesAPI.adminSupportRead(first, token2);
    }
    if (summary.unread === 0 && activeId) {
      /* keep selection */
    }
  }, [getToken, activeId]);

  const loadMessages = useCallback(
    async (id) => {
      if (!id) return;
      const token = await getToken();
      const r = await shoesAPI.adminSupportMessages(id, token);
      setMessages(r.messages || []);
      await shoesAPI.adminSupportRead(id, token);
      await loadThreads();
    },
    [getToken, loadThreads]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadThreads();
        if (active) setOnline(true);
        const token = await getToken();
        await shoesAPI.adminSupportPresence(true, token);
      } catch (e) {
        if (active) setError(e.message);
      }
    })();
    const heartbeat = setInterval(() => {
      getToken()
        .then((token) => shoesAPI.adminSupportPresence(true, token))
        .catch(() => {});
    }, 120000);
    return () => {
      active = false;
      clearInterval(heartbeat);
      getToken()
        .then((token) => shoesAPI.adminSupportPresence(false, token))
        .catch(() => {});
    };
  }, [getToken, loadThreads]);

  useEffect(() => {
    const poll = setInterval(() => {
      void loadThreads();
      if (activeId) void loadMessages(activeId);
    }, 15000);
    return () => clearInterval(poll);
  }, [activeId, loadThreads, loadMessages]);

  async function send() {
    if (!activeId || !draft.trim()) return;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      const message = (await shoesAPI.adminSupportSend(activeId, { body: draft.trim() }, token)).message;
      setMessages((list) => [...list, message]);
      setDraft("");
      await loadThreads();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function closeThread() {
    if (!activeId) return;
    const token = await getToken();
    await shoesAPI.adminSupportClose(activeId, token);
    setActiveId(null);
    setMessages([]);
    await loadThreads();
  }

  const active = threads.find((t) => t.id === activeId);

  return (
    <div className="admin-panel support-admin">
      <div className="admin-panel-header">
        <h2>Live support</h2>
        <p className={`support-status ${online ? "online" : ""}`}>
          {online ? "You are shown as online to shoppers" : "Offline"}
        </p>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="support-admin__layout">
        <div>
          <h3>Open chats</h3>
          <ul className="support-thread-list">
            {threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className={t.id === activeId ? "active" : ""}
                  onClick={() => {
                    setActiveId(t.id);
                    void loadMessages(t.id);
                  }}
                >
                  <strong>{t.userName || t.guestName || "Guest"}</strong>
                  <div className="muted">{t.userEmail || t.guestEmail}</div>
                  {t.unread > 0 && <div className="unread">{t.unread} unread</div>}
                </button>
              </li>
            ))}
            {!threads.length && <li className="muted">No open conversations.</li>}
          </ul>
        </div>
        <div>
          {active ? (
            <>
              <h3>
                {active.userName || active.guestName}{" "}
                <button type="button" className="account-secondary" onClick={closeThread}>
                  Close chat
                </button>
              </h3>
              <div className="support-messages" style={{ maxHeight: 360, border: "1px solid #ffffff12", borderRadius: 16 }}>
                {messages.map((m) => (
                  <div key={m.id} className={`support-bubble ${m.role}`}>
                    {m.body}
                    <small>{new Date(m.at).toLocaleString("en-US")}</small>
                  </div>
                ))}
              </div>
              <form
                className="support-compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Reply to customer…" />
                <button type="submit" className="primary" disabled={busy || !draft.trim()}>
                  Send reply
                </button>
              </form>
            </>
          ) : (
            <p className="muted">Select a conversation.</p>
          )}
        </div>
      </div>
    </div>
  );
}