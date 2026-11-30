import { motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { saveBlob, shoesAPI } from "./api";
import { useAuth } from "./auth/AuthContext";
import ProductImage from "./components/ProductImage";
import { LinesSkeleton } from "./components/Skeleton";
import useDocumentMeta from "./hooks/useDocumentMeta";
import { formatDate, money } from "./lib/format";
import OrderTrackingTimeline from "./tracking/OrderTrackingTimeline";
import useOrderTracking from "./tracking/useOrderTracking";
import "./CheckoutPage.css";
import "./checkout/payment.css";
import "./checkout/success-order.css";

function readSession(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function readSavedOrder() {
  try {
    return JSON.parse(readSession("shoes-last-order") || "null");
  } catch {
    return null;
  }
}

const POLL_MS = 2000;
const POLL_LIMIT = 30;

function paymentLabel(order) {
  if (!order) return "";
  if (order.paymentProvider === "demo") return "Demo — no real payment";
  return (
    {
      paid: "Paid (Stripe test mode)",
      unpaid: "Awaiting payment confirmation",
      failed: "Payment failed",
      expired: "Payment expired",
    }[order.paymentStatus] || order.paymentStatus
  );
}

function orderKindLabel(order) {
  if (!order) return "";
  if (order.paymentProvider === "demo") return "Demo order";
  if (order.paymentProvider === "stripe") return "Stripe order";
  return "Order";
}

export default function SuccessPage({ onComplete }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, getToken } = useAuth();
  const params = new URLSearchParams(location.search);
  useDocumentMeta({ title: "Order confirmation", noindex: true });

  const [initial] = useState(() => {
    const saved = readSavedOrder();
    const id = location.state?.order?.id || params.get("order") || saved?.id || null;
    return {
      id,
      order: location.state?.order || (saved?.id === id ? saved : null),
      token: location.state?.receiptToken || readSession("shoes-receipt-token"),
      clearCart: location.state?.clearCart !== false,
    };
  });

  const [order, setOrder] = useState(initial.order);
  const [loading, setLoading] = useState(Boolean(initial.id && initial.token));
  const [error, setError] = useState("");
  const [polls, setPolls] = useState(0);
  const [busy, setBusy] = useState("");
  const cleared = useRef(false);

  const trackingReady = Boolean(order && initial.id && initial.token && !loading);
  const { tracking, live, refresh } = useOrderTracking(initial.id, {
    getToken: user ? getToken : undefined,
    enabled: trackingReady,
  });

  const fetchOrder = useCallback(async () => {
    const token = user ? await getToken() : null;
    const r = await shoesAPI.getReceipt(initial.id, initial.token, token);
    return r.receipt;
  }, [initial.id, initial.token, user, getToken]);

  useEffect(() => {
    if (!initial.id || !initial.token) return undefined;
    let cancelled = false;
    let timer;
    let count = 0;
    const tick = async () => {
      try {
        const receipt = await fetchOrder();
        if (cancelled) return;
        setOrder(receipt);
        setError("");
        setLoading(false);
        count += 1;
        setPolls(count);
        if (receipt.paymentProvider === "stripe" && receipt.paymentStatus === "unpaid" && count < POLL_LIMIT) {
          timer = setTimeout(tick, POLL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err.message || "Could not verify the order with the server.");
        setLoading(false);
      }
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [initial.id, initial.token, fetchOrder]);

  useEffect(() => {
    if (cleared.current || !order || !initial.clearCart) return;
    const done = order.paymentProvider === "demo" ? order.status === "DEMO_CONFIRMED" : order.paymentStatus === "paid";
    if (done) {
      cleared.current = true;
      onComplete?.();
    }
  }, [order, initial.clearCart, onComplete]);

  async function downloadPDF() {
    setBusy("pdf");
    try {
      const token = user ? await getToken() : null;
      const blob = await shoesAPI.downloadReceipt(order.id, { receiptToken: initial.token, token });
      saveBlob(blob, `SHOES-${order.id}.pdf`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  if (!initial.id || !initial.token) {
    return (
      <main className="checkout-page" id="main-content">
        <div className="checkout-empty empty-state">
          <h1>No Receipt Found</h1>
          <p>Complete an order to view your receipt{user ? ", or open My Orders" : ""}.</p>
          <button type="button" onClick={() => navigate(user ? "/account#orders" : "/shop")}>
            {user ? "Go to My Orders →" : "Back to Shop →"}
          </button>
        </div>
      </main>
    );
  }

  const waiting = order?.paymentProvider === "stripe" && order?.paymentStatus === "unpaid";
  const paid = order?.paymentStatus === "paid";
  const cancelled = /CANCELLED|EXPIRED/.test(order?.status || "");
  const fulfillmentStatus = tracking?.fulfillmentStatus || order?.fulfillmentStatus || "order_confirmed";
  const firstProductId = order?.items?.[0]?.id;

  const headline = cancelled
    ? "Order cancelled"
    : waiting
      ? "Confirming payment"
      : paid
        ? "Payment received"
        : "Order confirmed";

  return (
    <main className="checkout-page success-motion-root" id="main-content">
      <div className="checkout-container success-container">
        {loading && <LinesSkeleton lines={4} />}
        {error && (
          <p className="checkout-error" role="alert">
            {error}
          </p>
        )}

        {waiting && (
          <div className="checkout-demo-notice" role="status">
            <span className="spinner" aria-hidden="true" /> Waiting for Stripe to confirm your test payment… This page
            updates automatically.
            {polls >= POLL_LIMIT && " Still pending — refresh later or check My Orders."}
          </div>
        )}

        {order && !loading && (
          <motion.section
            className="success-order-card"
            aria-label="Order confirmation"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="success-order-head">
              <h1>
                <span className="success-check-icon" aria-hidden="true">
                  ✓
                </span>
                {headline}.
              </h1>
              <p className="success-order-meta">
                Order <strong data-testid="order-number">#{order.id}</strong>
                <span className={`success-kind-badge ${order.paymentProvider === "demo" ? "demo" : "stripe"}`}>
                  {orderKindLabel(order)}
                </span>
              </p>
              <p className="success-order-meta" data-testid="payment-status">
                {paymentLabel(order)}
                {order.date ? ` · ${formatDate(order.date)}` : ""}
              </p>
            </header>

            <div className="success-line-items">
              {order.items?.map((item, i) => (
                <article className="success-line-item" key={`${item.id}-${i}`}>
                  <div className="success-line-thumb">
                    {item.image ? (
                      <ProductImage src={item.image} alt="" width="64" height="64" />
                    ) : (
                      <span aria-hidden="true">👟</span>
                    )}
                  </div>
                  <div className="success-line-info">
                    <strong>{item.name}</strong>
                    <small>
                      EU {item.size}
                      {item.color ? ` · ${item.color}` : ""} · Qty {item.quantity}
                    </small>
                  </div>
                  <span className="success-line-price">{money(item.price * item.quantity)}</span>
                </article>
              ))}
            </div>

            <div className="success-totals-compact">
              <span>Total</span>
              <span className="grand">{money(order.total)}</span>
            </div>

            <OrderTrackingTimeline fulfillmentStatus={fulfillmentStatus} />
            {live ? (
              <p className="success-order-meta" role="status">
                Live fulfillment updates enabled
              </p>
            ) : (
              <p className="success-order-meta">
                Tracking refreshes automatically{!user ? " (sign in for live socket updates)" : ""}.
              </p>
            )}

            <div className="success-order-actions">
              <button
                type="button"
                className="track-primary"
                onClick={() => navigate(`/orders/${encodeURIComponent(order.id)}/tracking`)}
              >
                Track my order
              </button>
              <div className="track-row">
                <button
                  type="button"
                  className="track-secondary"
                  onClick={() => navigate(`/product/${firstProductId}`)}
                  disabled={!firstProductId}
                >
                  View product
                </button>
                <button type="button" className="track-secondary" onClick={downloadPDF} disabled={busy === "pdf"}>
                  {busy === "pdf" ? "Preparing…" : "Download receipt"}
                </button>
              </div>
              <button type="button" className="track-secondary" onClick={refresh}>
                Refresh tracking
              </button>
              {order.notice && <p className="checkout-disclaimer">{order.notice}</p>}
            </div>
          </motion.section>
        )}
      </div>
    </main>
  );
}