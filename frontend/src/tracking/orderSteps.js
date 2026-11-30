export const SUCCESS_STEPS = [
  { id: "confirmed", label: "Confirmed" },
  { id: "processing", label: "Processing" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
];

function stepIndexForStatus(status) {
  switch (String(status || "order_confirmed").toLowerCase()) {
    case "order_confirmed":
      return 0;
    case "processing":
    case "packed":
      return 1;
    case "shipped":
    case "out_for_delivery":
      return 2;
    case "delivered":
      return 3;
    default:
      return 0;
  }
}

/** Four-step timeline for success / compact tracking UI (maps backend fulfillment). */
export function successTimeline(fulfillmentStatus) {
  const status = String(fulfillmentStatus || "order_confirmed").toLowerCase();
  if (status === "cancelled") {
    return SUCCESS_STEPS.map((step) => ({ ...step, complete: false, current: false, cancelled: true }));
  }
  const idx = stepIndexForStatus(status);
  const delivered = status === "delivered";
  return SUCCESS_STEPS.map((step, i) => ({
    ...step,
    complete: delivered ? true : i < idx,
    current: !delivered && i === idx,
  }));
}