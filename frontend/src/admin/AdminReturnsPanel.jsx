import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { formatDate, money } from "../lib/format";
import { normalizeReturnStatus } from "../returns/returnSteps";
import ReturnTrackingTimeline from "../returns/ReturnTrackingTimeline";
import "../account/returns-glass.css";

export default function AdminReturnsPanel() {
  const { getToken } = useAuth();
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      const data = await shoesAPI.adminReturns(token);
      setReturns(data.returns || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const token = await getToken();
        const data = await shoesAPI.adminReturns(token);
        if (!cancelled) setReturns(data.returns || []);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken]);

  async function act(id, action) {
    setBusy(`${id}-${action}`);
    try {
      const token = await getToken();
      await shoesAPI.adminReturnAction(id, { action, note }, token);
      setNote("");
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel returns-panel-glass">
      <div className="panel-head">
        <h2>Returns queue</h2>
        <button type="button" className="admin-btn" onClick={refresh} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      <label>
        Admin note (optional, sent to customer e-mail)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Message for the customer" />
      </label>
      {loading && !returns.length ? (
        <p className="muted">Loading returns…</p>
      ) : !returns.length ? (
        <p className="muted">No return requests.</p>
      ) : (
        returns.map((r) => (
          <motion.article
            key={r.id}
            className="returns-card-glass"
            data-testid="admin-return-card"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <motion.div layout layoutId={`admin-return-${r.id}`} className="returns-card-top">
              <div>
                <strong>{r.id}</strong>
                <small>
                  {r.customerName} · {r.customerEmail}
                </small>
                <small>
                  Order {r.orderId} · {formatDate(r.createdAt)}
                </small>
              </div>
              <span>{normalizeReturnStatus(r.status)}</span>
            </motion.div>
            <p className="muted">
              {r.type} · {r.reason}
              {r.refundAmount > 0 ? ` · ${money(r.refundAmount)}` : ""}
            </p>
            <ReturnTrackingTimeline status={normalizeReturnStatus(r.status)} timeline={r.timeline} layout="horizontal" />
            <motion.div layout className="admin-return-actions">
              {["pending", "requested"].includes(r.rawStatus || r.status) && (
                <button type="button" className="admin-btn" disabled={!!busy} onClick={() => act(r.id, "review")}>
                  Under review
                </button>
              )}
              {["pending", "requested", "under_review"].includes(r.rawStatus || r.status) && (
                <>
                  <button type="button" className="admin-btn" disabled={!!busy} onClick={() => act(r.id, "approve")}>
                    Approve
                  </button>
                  <button type="button" className="admin-btn danger" disabled={!!busy} onClick={() => act(r.id, "reject")}>
                    Reject
                  </button>
                </>
              )}
              {["approved", "under_review", "requested"].includes(r.rawStatus || r.status) && (
                <button type="button" className="admin-btn" disabled={!!busy} onClick={() => act(r.id, "mark_processing")}>
                  Mark processing
                </button>
              )}
              {["processing", "received", "approved"].includes(r.rawStatus || r.status) && (
                <button type="button" className="admin-btn" disabled={!!busy} onClick={() => act(r.id, "complete")}>
                  Complete (demo)
                </button>
              )}
            </motion.div>
          </motion.article>
        ))
      )}
    </section>
  );
}