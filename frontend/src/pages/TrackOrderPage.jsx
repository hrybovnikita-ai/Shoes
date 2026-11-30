import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import "./support-pages.css";

const ORDER_ID_RE = /^SH-[0-9a-f-]{36}$/i;

export default function TrackOrderPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");

  useDocumentMeta({
    title: "Track Your Order",
    description: "Look up a SHOES order by order number and follow delivery progress.",
  });

  function submit(e) {
    e.preventDefault();
    const id = orderId.trim();
    if (!ORDER_ID_RE.test(id)) {
      setError("Enter a valid order number (SH-…).");
      return;
    }
    setError("");
    navigate(`/orders/${encodeURIComponent(id)}/tracking`);
  }

  return (
    <main className="support-page" id="main-content">
      <p className="eyebrow">CUSTOMER SUPPORT</p>
      <h1>Track your order</h1>
      <p className="support-lead">
        Enter the order number from your confirmation email. Signed-in shoppers can also open tracking from My
        Orders.
      </p>

      <section className="support-glass">
        <form className="support-form" onSubmit={submit}>
          <label>
            Order number
            <input
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
                setError("");
              }}
              placeholder="SH-…"
              autoComplete="off"
              aria-invalid={error ? "true" : undefined}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="support-actions">
            <button type="submit" className="primary">
              View tracking
            </button>
            <button
              type="button"
              className="account-secondary"
              onClick={() => navigate(user ? "/account#orders" : "/login")}
            >
              {user ? "My orders" : "Sign in"}
            </button>
          </div>
        </form>
        <p className="muted small" style={{ marginTop: 16 }}>
          Guest checkouts use the tracking link in the confirmation email. This is a demo store — no real shipments
          are sent.
        </p>
      </section>
    </main>
  );
}
