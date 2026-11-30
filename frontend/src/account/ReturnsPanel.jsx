import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import ReturnTrackingTimeline from "../returns/ReturnTrackingTimeline";
import { normalizeReturnStatus } from "../returns/returnSteps";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { formatDate, money } from "../lib/format";
import "./returns-glass.css";

const REASONS = [
  ["wrong_size", "Wrong size"],
  ["damaged", "Damaged on arrival"],
  ["not_as_described", "Not as described"],
  ["changed_mind", "Changed my mind"],
  ["exchange_color", "Exchange for another color"],
  ["other", "Other"],
];

const STATUS_TONE = {
  pending: "warn",
  under_review: "warn",
  approved: "ok",
  processing: "ok",
  completed: "ok",
  requested: "warn",
  received: "ok",
  refunded: "ok",
  rejected: "off",
  cancelled: "off",
};

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function ReturnsPanel({ orders = [] }) {
  const { getToken } = useAuth();
  const { notify } = useToast();
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOrderId, setFormOrderId] = useState("");
  const [eligibility, setEligibility] = useState(null);
  const [type, setType] = useState("return");
  const [reason, setReason] = useState("wrong_size");
  const [description, setDescription] = useState("");
  const [selectedLines, setSelectedLines] = useState({});
  const [photos, setPhotos] = useState([]);
  const [exchangeSize, setExchangeSize] = useState(42);
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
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
  }, [getToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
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
    return () => {
      cancelled = true;
    };
  }, [getToken]);

  useEffect(() => {
    if (!formOrderId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const data = await shoesAPI.returnEligibility(formOrderId, token);
        if (!cancelled) {
          setEligibility(data);
          const next = {};
          (data.order?.items || []).forEach((_, i) => {
            next[i] = true;
          });
          setSelectedLines(next);
        }
      } catch (err) {
        if (!cancelled) setEligibility({ eligible: false, reason: err.message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [formOrderId, getToken]);

  async function onPhotoChange(e) {
    const files = [...(e.target.files || [])].slice(0, 3);
    const encoded = [];
    for (const file of files) {
      if (file.size > 120000) {
        notify("Each photo must be under 120 KB in this demo", { type: "error" });
        continue;
      }
      encoded.push(await fileToDataUrl(file));
    }
    setPhotos(encoded);
  }

  async function submitReturn(e) {
    e.preventDefault();
    if (!formOrderId || !eligibility?.eligible) return;
    setBusy("create");
    try {
      const token = await getToken();
      const items = Object.entries(selectedLines)
        .filter(([, on]) => on)
        .map(([index]) => ({ index: Number(index), quantity: 1 }));
      if (!items.length) throw new Error("Select at least one item");
      await shoesAPI.createReturn(
        {
          orderId: formOrderId,
          type,
          reason,
          description,
          items,
          photos,
          ...(type === "exchange" ? { exchangeSize: Number(exchangeSize) } : {}),
        },
        token
      );
      notify("Return request submitted", { type: "success" });
      setFormOrderId("");
      setPhotos([]);
      setDescription("");
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function cancelReturn(id) {
    setBusy(id);
    try {
      const token = await getToken();
      await shoesAPI.cancelReturn(id, token);
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  const eligibleOrders = orders.filter((o) => ["DEMO_CONFIRMED", "PAID"].includes(o.status));

  return (
    <section className="account-panel wide returns-panel-glass" id="returns">
      <div className="panel-head">
        <h2>Returns &amp; refunds</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="account-secondary" to="/returns">
            Returns hub
          </Link>
          <button type="button" className="account-secondary" onClick={refresh} disabled={loading}>
            {loading ? "Loading…" : "↻ Refresh"}
          </button>
        </div>
      </div>
      <p className="account-note returns-demo-note">Demo returns only — refunds are simulated. Requests must be within 30 days of purchase.</p>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}

      <form className="returns-form-glass" onSubmit={submitReturn}>
        <h3>Start a return or exchange</h3>
        <label htmlFor="return-order">Order</label>
        <select
          id="return-order"
          value={formOrderId}
          onChange={(e) => {
            setFormOrderId(e.target.value);
            setEligibility(null);
          }}
        >
          <option value="">Select an order…</option>
          {eligibleOrders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.id} · {formatDate(o.date)} · {money(o.total)}
            </option>
          ))}
        </select>
        {eligibility && !eligibility.eligible && (
          <p className="account-note" role="status">
            {eligibility.reason}
          </p>
        )}
        {eligibility?.eligible && (
          <>
            <div className="returns-type-row">
              <label>
                <input type="radio" name="return-type" checked={type === "return"} onChange={() => setType("return")} />
                Return (simulated refund)
              </label>
              <label>
                <input type="radio" name="return-type" checked={type === "exchange"} onChange={() => setType("exchange")} />
                Exchange
              </label>
            </div>
            <fieldset className="returns-lines">
              <legend>Items</legend>
              {(eligibility.order.items || []).map((item, index) => (
                <label key={`${item.id}-${index}`} className="returns-line">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedLines[index])}
                    onChange={(e) => setSelectedLines((s) => ({ ...s, [index]: e.target.checked }))}
                  />
                  <span>
                    {item.name} · EU {item.size} · Qty {item.quantity || 1}
                  </span>
                </label>
              ))}
            </fieldset>
            {type === "exchange" && (
              <>
                <label htmlFor="exchange-size">Requested EU size</label>
                <select id="exchange-size" value={exchangeSize} onChange={(e) => setExchangeSize(e.target.value)}>
                  {[40, 41, 42, 43, 44, 45, 46].map((s) => (
                    <option key={s} value={s}>
                      EU {s}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label htmlFor="return-reason">Reason</label>
            <select id="return-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor="return-description">Description</label>
            <textarea
              id="return-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Tell us what happened (optional)"
            />
            <label htmlFor="return-photos">Photos (demo, max 3)</label>
            <input id="return-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onPhotoChange} />
            <button type="submit" className="account-primary" disabled={busy === "create"} data-testid="return-submit">
              {busy === "create" ? "Submitting…" : "Submit return request"}
            </button>
          </>
        )}
      </form>

      <div className="returns-list" data-testid="returns-list">
        <h3>Your requests</h3>
        {loading && !returns.length ? (
          <p className="muted">Loading…</p>
        ) : !returns.length ? (
          <p className="muted">No return requests yet.</p>
        ) : (
          <AnimatePresence>
            {returns.map((r) => (
              <motion.article
                key={r.id}
                className="returns-card-glass"
                data-testid="return-card"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <motion.div layout layoutId={`return-${r.id}`} className="returns-card-top">
                  <div>
                    <strong>{r.id}</strong>
                    <small>
                      Order {r.orderId} · {formatDate(r.createdAt)}
                    </small>
                  </div>
                  <span className={`account-order-status tone-${STATUS_TONE[normalizeReturnStatus(r.status)] || "off"}`}>
                    {normalizeReturnStatus(r.status).replaceAll("_", " ")}
                  </span>
                </motion.div>
                <p className="muted">
                  {r.type === "exchange" ? "Exchange" : "Return"} · {REASONS.find(([id]) => id === r.reason)?.[1] || r.reason}
                  {r.exchangeMeta?.targetSize ? ` · EU ${r.exchangeMeta.targetSize}` : ""}
                  {r.refundAmount > 0 ? ` · ${money(r.refundAmount)} simulated refund` : ""}
                </p>
                <ReturnTrackingTimeline status={normalizeReturnStatus(r.status)} timeline={r.timeline} layout="horizontal" />
                <ol className="returns-timeline">
                  {r.timeline.map((step) => (
                    <li key={`${r.id}-${step.at}-${step.status}`}>
                      <strong>{step.status.replaceAll("_", " ")}</strong>
                      <span>{step.message || formatDate(step.at)}</span>
                    </li>
                  ))}
                </ol>
                {["pending", "requested", "approved", "under_review"].includes(normalizeReturnStatus(r.status)) && (
                  <button type="button" className="account-secondary danger" disabled={busy === r.id} onClick={() => cancelReturn(r.id)}>
                    Cancel request
                  </button>
                )}
              </motion.article>
            ))}
          </AnimatePresence>
        )}
      </div>
    </section>
  );
}