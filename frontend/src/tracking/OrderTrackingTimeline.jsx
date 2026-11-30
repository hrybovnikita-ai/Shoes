import { motion } from "framer-motion";
import { successTimeline } from "./orderSteps";
import "./order-timeline.css";

function StepNode({ step }) {
  return (
    <li
      className={`order-step-node ${step.complete ? "complete" : ""} ${step.current ? "current" : ""}`}
      aria-current={step.current ? "step" : undefined}
    >
      <motion.span
        className="order-step-dot"
        aria-hidden="true"
        animate={step.current ? { scale: [1, 1.12, 1] } : { scale: 1 }}
        transition={step.current ? { repeat: Infinity, duration: 2.4, ease: "easeInOut" } : {}}
      >
        {step.complete ? "✓" : ""}
      </motion.span>
      <span className="order-step-label">{step.label}</span>
    </li>
  );
}

/** Horizontal Confirmed → Processing → Shipped → Delivered (from Postgres fulfillment status). */
export default function OrderTrackingTimeline({ fulfillmentStatus, className = "", layout = "horizontal" }) {
  const steps = successTimeline(fulfillmentStatus);
  return (
    <div className={`order-timeline-wrap ${layout} ${className}`.trim()} role="group" aria-label="Order tracking">
      <h3 className="order-timeline-title">Order Tracking</h3>
      <ol className="order-timeline-bar" aria-label="Delivery progress">
        {steps.map((step) => (
          <StepNode key={step.id} step={step} />
        ))}
      </ol>
    </div>
  );
}