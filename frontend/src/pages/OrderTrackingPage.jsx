import { motion } from "framer-motion";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { LinesSkeleton } from "../components/Skeleton";
import useDocumentMeta from "../hooks/useDocumentMeta";
import OrderTrackingTimeline from "../tracking/OrderTrackingTimeline";
import useOrderTracking from "../tracking/useOrderTracking";
import "../tracking/tracking.css";

const stepMotion = {
  hidden: { opacity: 0, x: -12 },
  show: (i) => ({
    opacity: 1,
    x: 0,
    transition: { delay: i * 0.06, type: "spring", stiffness: 280, damping: 24 },
  }),
};

export default function OrderTrackingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, getToken } = useAuth();
  const { tracking, error, live, refresh } = useOrderTracking(id, {
    getToken: user ? getToken : undefined,
    enabled: Boolean(id),
  });

  useDocumentMeta({ title: id ? `Tracking ${id}` : "Order tracking", noindex: true });

  if (!tracking && !error) {
    return (
      <main className="container tracking-page" id="main-content">
        <LinesSkeleton lines={5} />
      </main>
    );
  }

  if (error) {
    return (
      <main className="container tracking-page empty-state" id="main-content">
        <h1>Tracking unavailable</h1>
        <p role="alert">{error}</p>
        <button type="button" className="primary" onClick={() => navigate(user ? "/account" : "/shop")}>
          {user ? "Go to account" : "Back to shop"}
        </button>
      </main>
    );
  }

  const latest = tracking.events?.at(-1);

  return (
    <main className="container tracking-page" id="main-content">
      <button
        type="button"
        className="text-link"
        onClick={() => navigate(user ? "/account#orders" : `/success?order=${encodeURIComponent(tracking.orderId)}`)}
      >
        ← {user ? "My orders" : "Order confirmation"}
      </button>
      <motion.header
        className="tracking-hero"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        <div>
          <div className="eyebrow">ORDER TRACKING</div>
          <h1>{tracking.orderId}</h1>
          <p className="muted">{latest?.message || "We will notify you as your order moves forward."}</p>
        </div>
        <div>
          <span className={`tracking-live ${live ? "live" : ""}`}>
            {live ? "Live updates" : "Polling updates every 20s"}
          </span>
          <button type="button" className="account-secondary" onClick={refresh}>
            Refresh
          </button>
        </div>
      </motion.header>

      <OrderTrackingTimeline fulfillmentStatus={tracking.fulfillmentStatus} className="tracking-compact" />

      <motion.p
        className="tracking-status-pill"
        role="status"
        layout
        transition={{ type: "spring", stiffness: 400, damping: 30 }}
      >
        Current status: <strong>{tracking.timeline.find((t) => t.current)?.label || "—"}</strong>
      </motion.p>

      {tracking.trackingNumber && (
        <p>
          Tracking number: <strong>{tracking.trackingNumber}</strong>
          {tracking.carrier ? ` · ${tracking.carrier}` : ""}
          {tracking.trackingSimulated && (
            <span className="muted"> · Store-entered reference (not carrier API data)</span>
          )}
        </p>
      )}
      {tracking.estimatedDeliveryAt && (
        <p>Estimated delivery: {new Date(tracking.estimatedDeliveryAt).toLocaleString("en-US")}</p>
      )}

      <motion.ol
        className="tracking-timeline"
        aria-label="Delivery progress"
        initial="hidden"
        animate="show"
      >
        {tracking.timeline.map((step, index) => (
          <motion.li
            key={step.status}
            custom={index}
            variants={stepMotion}
            className={`tracking-step ${step.complete ? "complete" : ""} ${step.current ? "current" : ""}`}
            layout
          >
            <motion.span
              className="tracking-dot"
              aria-hidden="true"
              animate={step.current ? { scale: [1, 1.25, 1] } : { scale: 1 }}
              transition={step.current ? { repeat: Infinity, duration: 2.2 } : {}}
            />
            <div>
              <strong>{step.label}</strong>
              {step.current && <p className="muted">In progress</p>}
            </div>
          </motion.li>
        ))}
      </motion.ol>

      <section className="tracking-events" aria-labelledby="events-title">
        <h2 id="events-title">Updates</h2>
        <ul>
          {tracking.events.map((e) => (
            <motion.li
              key={e.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <strong>{e.label}</strong> · {new Date(e.at).toLocaleString("en-US")}
              {e.message ? <p className="muted">{e.message}</p> : null}
            </motion.li>
          ))}
        </ul>
      </section>
    </main>
  );
}