const PIPELINE = [
  { id: "pending", label: "Submitted" },
  { id: "under_review", label: "Under review" },
  { id: "approved", label: "Approved" },
  { id: "processing", label: "Processing" },
  { id: "completed", label: "Completed" },
];

const LEGACY = {
  requested: "pending",
  received: "processing",
  refunded: "completed",
};

export function normalizeReturnStatus(status) {
  return LEGACY[status] || status;
}

/** Animated timeline steps for returns hub and account cards. */
export function returnTimelineSteps(status, timeline = []) {
  const norm = normalizeReturnStatus(status);
  if (norm === "rejected" || norm === "cancelled") {
    return [
      { id: "pending", label: "Submitted", complete: true, current: false },
      { id: norm, label: norm === "rejected" ? "Rejected" : "Cancelled", complete: true, current: true },
    ];
  }

  const seen = new Set(timeline.map((t) => normalizeReturnStatus(t.status)));
  const order = PIPELINE.map((s) => s.id);
  const idx = Math.max(0, order.indexOf(norm));

  return PIPELINE.map((step, i) => ({
    ...step,
    complete: i < idx || seen.has(step.id) || (i === idx && ["completed", "processing", "approved"].includes(norm)),
    current: step.id === norm || (norm === "completed" && step.id === "completed"),
  }));
}