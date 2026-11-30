import { motion } from "framer-motion";
import { returnTimelineSteps } from "./returnSteps";
import "../tracking/order-timeline.css";
import "./return-timeline.css";

function StepNode({ step }) {
  return (
    <li
      className={`order-step-node return-step-node ${step.complete ? "complete" : ""} ${step.current ? "current" : ""}`}
      aria-current={step.current ? "step" : undefined}
    >
      <motion.span
        className="order-step-dot return-step-dot"
        aria-hidden="true"
        animate={step.current ? { scale: [1, 1.14, 1], boxShadow: ["0 0 0 rgba(182,255,0,0)", "0 0 16px rgba(182,255,0,0.55)", "0 0 0 rgba(182,255,0,0)"] } : { scale: 1 }}
        transition={step.current ? { repeat: Infinity, duration: 2.2, ease: "easeInOut" } : {}}
      >
        {step.complete ? "✓" : ""}
      </motion.span>
      <span className="order-step-label">{step.label}</span>
    </li>
  );
}

export default function ReturnTrackingTimeline({ status, timeline = [], layout = "horizontal", className = "" }) {
  const steps = returnTimelineSteps(status, timeline);
  return (
    <div className={`order-timeline-wrap return-timeline-wrap ${layout} ${className}`.trim()} role="group" aria-label="Return status">
      <h3 className="order-timeline-title">Return tracking</h3>
      <ol className="order-timeline-bar" aria-label="Return progress">
        {steps.map((step) => (
          <StepNode key={step.id} step={step} />
        ))}
      </ol>
    </div>
  );
}