import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { OPEN_SUPPORT_EVENT } from "./openLiveSupport";
import useLiveSupport from "./useLiveSupport";
import "./support.css";

export default function LiveSupportWidget() {
  const { user, getToken } = useAuth();
  const support = useLiveSupport({ user, getToken });
  const supportRef = useRef(support);
  useEffect(() => {
    supportRef.current = support;
  });
  const [draft, setDraft] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");

  const openChat = useCallback(async () => {
    const s = supportRef.current;
    s.setOpen(true);
    if (!s.thread) {
      if (user) await s.ensureThread();
    } else {
      await s.refreshMessages();
    }
  }, [user]);

  useEffect(() => {
    const onOpen = () => {
      void openChat();
    };
    window.addEventListener(OPEN_SUPPORT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SUPPORT_EVENT, onOpen);
  }, [openChat]);

  async function startGuest() {
    await support.ensureThread({ guestName, guestEmail });
  }

  return (
    <>
      <motion.button
        type="button"
        className="support-fab"
        aria-expanded={support.open}
        aria-controls="shoes-live-support"
        onClick={() => (support.open ? support.setOpen(false) : openChat())}
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.98 }}
      >
        <span>Live support</span>
        {support.unread > 0 && (
          <span className="support-fab__badge" aria-label={`${support.unread} unread`}>
            {support.unread}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {support.open && (
          <motion.section
            id="shoes-live-support"
            className="support-panel"
            role="dialog"
            aria-label="SHOES live support"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
          >
            <header className="support-panel__head">
              <div>
                <div className="eyebrow">SHOES LIVE</div>
                <h2 style={{ margin: 0 }}>Support</h2>
                <p className={`support-status ${support.agentsOnline ? "online" : ""}`}>
                  {support.agentsOnline ? "Team online" : "Team offline — we still reply by chat"}
                  {support.live ? " · Live" : " · Syncing every 20s"}
                </p>
              </div>
              <button type="button" className="account-secondary" onClick={() => support.setOpen(false)}>
                Close
              </button>
            </header>

            {!support.thread && !user && (
              <div className="support-guest-fields">
                <p className="muted">Start as guest or sign in for saved history.</p>
                <label>
                  Name
                  <input value={guestName} onChange={(e) => setGuestName(e.target.value)} autoComplete="name" />
                </label>
                <label>
                  Email
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    autoComplete="email"
                  />
                </label>
                <button type="button" className="primary" disabled={support.busy} onClick={startGuest}>
                  Start chat
                </button>
              </div>
            )}

            {!support.thread && user && (
              <motion.div className="support-guest-fields" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <p className="muted">Opening your conversation…</p>
                <button type="button" className="primary" disabled={support.busy} onClick={() => support.ensureThread()}>
                  Continue
                </button>
              </motion.div>
            )}

            {support.thread && (
              <>
                <div className="support-messages" aria-live="polite">
                  {support.messages.map((m) => (
                    <motion.div
                      key={m.id}
                      className={`support-bubble ${m.role}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                    >
                      {m.body}
                      <small>{new Date(m.at).toLocaleString("en-US")}</small>
                    </motion.div>
                  ))}
                </div>
                <form
                  className="support-compose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void support.sendMessage(draft).then(() => setDraft(""));
                  }}
                >
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Type your message…"
                    maxLength={2000}
                    aria-label="Message"
                  />
                  <button type="submit" className="primary" disabled={support.busy || !draft.trim()}>
                    Send
                  </button>
                </form>
              </>
            )}

            {support.error && (
              <p role="alert" className="form-error" style={{ padding: "0 14px 12px" }}>
                {support.error}
              </p>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}