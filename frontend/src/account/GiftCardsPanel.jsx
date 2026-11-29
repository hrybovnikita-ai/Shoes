import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { cents } from "../lib/format";
import "./platform-account-glass.css";

const AMOUNTS = [
  { cents: 2500, label: "$25" },
  { cents: 5000, label: "$50" },
  { cents: 10000, label: "$100" },
  { cents: 20000, label: "$200" },
];

export default function GiftCardsPanel() {
  const { getToken } = useAuth();
  const { notify } = useToast();
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [freshCode, setFreshCode] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      const data = await shoesAPI.getGiftCards(token);
      setCards(data.cards || []);
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setLoading(false);
    }
  }, [getToken, notify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function purchase(amountCents) {
    setBusy(String(amountCents));
    setFreshCode("");
    try {
      const token = await getToken();
      const data = await shoesAPI.purchaseGiftCard(amountCents, token);
      setFreshCode(data.card?.code || "");
      notify(data.card?.notice || "Demo gift card issued.", { type: "success" });
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  return (
    <motion.section
      className="account-panel wide platform-gift-panel"
      id="gift-cards"
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
    >
      <div className="panel-head">
        <h2>Gift cards</h2>
        <small>Demo only — no real payment</small>
      </div>

      <div className="gift-amount-row">
        {AMOUNTS.map((a) => (
          <button
            key={a.cents}
            type="button"
            className="gift-amount-btn"
            disabled={busy === String(a.cents)}
            onClick={() => purchase(a.cents)}
          >
            {a.label}
          </button>
        ))}
      </div>

      {freshCode ? (
        <p className="gift-fresh-code" data-testid="gift-fresh-code">
          New code (copy now): <strong>{freshCode}</strong>
        </p>
      ) : null}

      {loading ? (
        <p role="status">Loading gift cards…</p>
      ) : cards.length === 0 ? (
        <p>No gift cards yet. Purchase a demo card above.</p>
      ) : (
        <ul className="gift-card-list">
          {cards.map((c) => (
            <li key={c.id} className="gift-card-item">
              <motion.div layout className="gift-card-glass">
                <div>
                  <strong>•••• {c.last4}</strong>
                  <small>{c.status}</small>
                </div>
                <div>
                  <span>Balance {cents(c.balanceCents)}</span>
                  <span>of {cents(c.amountCents)}</span>
                </div>
              </motion.div>
            </li>
          ))}
        </ul>
      )}
    </motion.section>
  );
}