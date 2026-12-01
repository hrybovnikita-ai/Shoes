import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { money } from "../lib/format";

const TIER_LABEL = { bronze: "Bronze", silver: "Silver", gold: "Gold", diamond: "Diamond" };

export default function RewardsPanel() {
  const { getToken } = useAuth();
  const [account, setAccount] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [redeemPoints, setRedeemPoints] = useState(100);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      const data = await shoesAPI.getLoyalty(token);
      setAccount(data.account);
      setLedger(data.ledger || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = await getToken();
      const data = await shoesAPI.getLoyalty(token);
      if (!cancelled) setAccount(data.account);
      if (!cancelled) setLedger(data.ledger || []);
    } catch (e) {
      if (!cancelled) setError(e.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  async function redeem() {
    setBusy(true);
    setMessage("");
    try {
      const token = await getToken();
      const result = await shoesAPI.redeemLoyaltyPoints(token, redeemPoints);
      setMessage(`Redeemed ${result.pointsRedeemed} points → ${money(result.storeCreditCents / 100)} store credit.`);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p role="status">Loading rewards…</p>;
  if (error && !account) {
    return (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={load}>
          Retry
        </button>
      </p>
    );
  }
  if (!account) return <p className="muted">Rewards are not available yet.</p>;

  const tierName = TIER_LABEL[account.computedTier] || account.tier;

  return (
    <div className="rewards-panel">
      <h2 id="rewards-title">Rewards</h2>
      <motion.div className="account-rewards-grid" data-reveal initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <div className="account-glass-card rewards-tier">
          <p className="eyebrow">Membership</p>
          <strong className="rewards-tier-name">{tierName}</strong>
          <p className="muted">Personal discount up to {account.discountPercent}%</p>
        </div>
        <div className="account-glass-card">
          <p className="eyebrow">Points balance</p>
          <strong>{account.points}</strong>
          <p className="muted">Lifetime {account.lifetimePoints}</p>
        </div>
        <div className="account-glass-card rewards-redeem">
          <p className="eyebrow">Redeem</p>
          <label>
            Points (min 50)
            <input
              type="number"
              min={50}
              step={10}
              value={redeemPoints}
              onChange={(e) => setRedeemPoints(Number(e.target.value) || 50)}
            />
          </label>
          <button type="button" className="primary" disabled={busy || redeemPoints < 50} onClick={redeem}>
            {busy ? "Redeeming…" : "Redeem for store credit"}
          </button>
          {message && <p role="status">{message}</p>}
        </div>

        <h3>Points history</h3>
        <ul className="commerce-list">
          {ledger.length === 0 ? (
            <li>Complete a purchase to earn points.</li>
          ) : (
            ledger.map((row) => (
              <li key={row.id}>
                <strong>{row.delta > 0 ? `+${row.delta}` : row.delta}</strong> {row.reason}
                {row.orderId ? ` · #${row.orderId}` : ""} · {new Date(row.createdAt).toLocaleDateString()}
              </li>
            ))
          )}
        </ul>
      </motion.div>
    </div>
  );
}