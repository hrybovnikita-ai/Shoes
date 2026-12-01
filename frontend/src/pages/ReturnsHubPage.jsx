import { AnimatePresence, motion } from "framer-motion";
import { Package, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import ReturnTrackingTimeline from "../returns/ReturnTrackingTimeline";
import { normalizeReturnStatus } from "../returns/returnSteps";
import { formatDate, money } from "../lib/format";
import "../styles/returns-hub.css";
import "../account/returns-glass.css";

const STATUS_TONE = {
  pending: "warn",
  under_review: "warn",
  approved: "ok",
  processing: "ok",
  completed: "ok",
  rejected: "off",
  cancelled: "off",
};

export default function ReturnsHubPage() {
  const { isSignedIn, getToken } = useAuth();
  const navigate = useNavigate();
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useDocumentMeta({
    title: "Returns & Exchange Center",
    description: "Request returns or size exchanges, track status, and manage demo refunds on SHOES.",
  });

  const refresh = useCallback(async () => {
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      const data = await shoesAPI.getReturns(token);
      setReturns(data.returns || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    if (!isSignedIn) {
      if (!cancelled) setLoading(false);
      return;
    }
    try {
      const token = await getToken();
      const data = await shoesAPI.getReturns(token);
      if (!cancelled) setReturns(data.returns || []);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, isSignedIn]);

  return (
    <main className="returns-hub-page" id="main-content">
      <header className="returns-hub-hero">
        <p className="eyebrow">ADVANCED RETURNS</p>
        <h1>Returns &amp; exchange center</h1>
        <p className="muted">
          Start a return or size exchange from your order history, upload photos, and follow an animated tracking
          timeline. Refunds are simulated — no real payment provider is touched.
        </p>
        <motion.div layout className="returns-hub-actions">
          {isSignedIn ? (
            <>
              <button type="button" className="account-primary" onClick={() => navigate("/account#returns")}>
                <Package size={16} aria-hidden="true" /> Start request in My Account
              </button>
              <button type="button" className="account-secondary" onClick={refresh} disabled={loading}>
                <RefreshCw size={16} aria-hidden="true" /> {loading ? "Loading…" : "Refresh"}
              </button>
            </>
          ) : (
            <>
              <Link className="account-primary" to="/login">
                Sign in to manage returns
              </Link>
              <Link className="account-secondary" to="/help">
                Help center
              </Link>
            </>
          )}
        </motion.div>
        <p className="returns-hub-demo">
          Demo mode: inventory restocks after completed returns; duplicate active returns are blocked; fraud and audit
          hooks record sensitive actions.
        </p>
      </header>

      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}

      {!isSignedIn ? (
        <p className="muted">Sign in to see your return and exchange requests here.</p>
      ) : loading && !returns.length ? (
        <p className="muted">Loading your requests…</p>
      ) : !returns.length ? (
        <p className="muted">No requests yet. Open My Account → Returns to submit one.</p>
      ) : (
        <AnimatePresence>
          {returns.map((r) => {
            const status = normalizeReturnStatus(r.status);
            return (
              <motion.article
                key={r.id}
                className="returns-hub-card"
                data-testid="returns-hub-card"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <motion.div layout layoutId={`returns-hub-${r.id}`} className="returns-hub-card-top">
                  <div>
                    <strong>{r.id}</strong>
                    <div className="muted small">
                      Order {r.orderId} · {formatDate(r.createdAt)}
                    </div>
                  </div>
                  <span className={`account-order-status tone-${STATUS_TONE[status] || "off"}`}>
                    {status.replaceAll("_", " ")}
                  </span>
                </motion.div>
                <p className="muted">
                  {r.type === "exchange" ? "Exchange" : "Return"}
                  {r.exchangeMeta?.targetSize ? ` → EU ${r.exchangeMeta.targetSize}` : ""}
                  {r.refundAmount > 0 ? ` · ${money(r.refundAmount)} simulated refund` : ""}
                </p>
                <ReturnTrackingTimeline status={status} timeline={r.timeline} layout="horizontal" />
                <ol className="returns-timeline">
                  {r.timeline.map((step) => (
                    <li key={`${r.id}-${step.at}-${step.status}`}>
                      <strong>{step.status.replaceAll("_", " ")}</strong>
                      <span>{step.message || formatDate(step.at)}</span>
                    </li>
                  ))}
                </ol>
              </motion.article>
            );
          })}
        </AnimatePresence>
      )}
    </main>
  );
}