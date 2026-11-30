"use strict";
// Transactional e-mail via Resend. Disabled (returns { sent:false }) unless
// RESEND_API_KEY and EMAIL_FROM are configured. Never logs the API key.

const log = require("./lib/logger");

let client = null;
let testSender = null;

function emailEnabled() {
  return Boolean(testSender || (process.env.RESEND_API_KEY && process.env.EMAIL_FROM));
}

function getClient() {
  if (!client) {
    const { Resend } = require("resend");
    client = new Resend(process.env.RESEND_API_KEY);
  }
  return client;
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (n) => `$${(Number(n) || 0).toFixed(2)}`;

async function send({ to, subject, html, text }, idempotencyKey) {
  if (!emailEnabled()) return { sent: false, reason: "email_not_configured" };
  if (testSender) return testSender({ to, subject, html, text });
  const { data, error } = await getClient().emails.send({ from: process.env.EMAIL_FROM, to, subject, html, text }, idempotencyKey ? { idempotencyKey } : undefined);
  if (error) {
    log.warn("email.send_failed", { error: { message: error.message, name: error.name } });
    return { sent: false, reason: error.name || "send_failed" };
  }
  return { sent: true, id: data?.id };
}

async function sendOrderConfirmation(order) {
  const demo = order.paymentProvider === "demo";
  const rows = (order.items || [])
    .map((i) => `<tr><td>${esc(i.name)} — EU ${esc(i.size)}${i.color ? ` / ${esc(i.color)}` : ""} × ${esc(i.quantity)}</td><td align="right">${usd(i.price * i.quantity)}</td></tr>`)
    .join("");
  const html = `<div style="font-family:Arial,sans-serif;background:#0b0b0b;color:#fff;padding:24px">
<h1 style="margin:0">SHOES<span style="color:#b7ff35">.</span></h1>
<p>Hi ${esc(order.customer?.name)}, thanks for your order <strong>${esc(order.id)}</strong>.</p>
<table width="100%" style="color:#fff">${rows}
<tr><td>Subtotal</td><td align="right">${usd(order.subtotal)}</td></tr>
<tr><td>Discount</td><td align="right">-${usd(order.discount)}</td></tr>
<tr><td>Shipping</td><td align="right">${order.shipping ? usd(order.shipping) : "FREE"}</td></tr>
<tr><td><strong>Total</strong></td><td align="right"><strong>${usd(order.total)}</strong></td></tr></table>
<p style="color:#b7ff35">${demo ? "Demo order — no real payment was processed." : "Stripe TEST MODE — no real money moved."}</p></div>`;
  const text = `SHOES order ${order.id}\nTotal: ${usd(order.total)}\n${demo ? "Demo order — no real payment was processed." : "Stripe test mode — no real money moved."}`;
  return send({ to: order.customer?.email, subject: `SHOES order ${order.id}`, html, text });
}

async function sendOrderTrackingUpdate(order, tracking) {
  const to = order.customer_email;
  if (!to) return { sent: false, reason: "no_recipient" };
  const step = (tracking.timeline || []).find((t) => t.current) || {};
  const label = step.label || tracking.fulfillmentStatus;
  const message =
    tracking.events?.at(-1)?.message || "Your order status has been updated.";
  const trackUrl = process.env.FRONTEND_URL
    ? `${String(process.env.FRONTEND_URL).replace(/\/$/, "")}/orders/${order.id}/tracking`
    : null;
  const html = `<div style="font-family:Arial,sans-serif;background:#0b0b0b;color:#fff;padding:24px">
<h1 style="margin:0">SHOES<span style="color:#b7ff35">.</span></h1>
<p>Hi ${esc(order.customer_name || "there")},</p>
<p>Order <strong>${esc(order.id)}</strong> is now <strong style="color:#b7ff35">${esc(label)}</strong>.</p>
<p>${esc(message)}</p>
${tracking.trackingNumber ? `<p>Tracking: <strong>${esc(tracking.trackingNumber)}</strong>${tracking.carrier ? ` · ${esc(tracking.carrier)}` : ""}</p>` : ""}
${trackUrl ? `<p><a href="${esc(trackUrl)}" style="color:#b7ff35">View live tracking</a></p>` : ""}
</div>`;
  const text = `SHOES order ${order.id}\nStatus: ${label}\n${message}${trackUrl ? `\nTrack: ${trackUrl}` : ""}`;
  const key = `tracking-${order.id}-${tracking.fulfillmentStatus}`;
  return send({ to, subject: `SHOES order ${order.id} — ${label}`, html, text }, key);
}

const RETURN_LABELS = {
  pending: "Return submitted",
  under_review: "Under review",
  approved: "Return approved",
  rejected: "Return declined",
  processing: "Items processing",
  completed: "Request completed (demo)",
  requested: "Return submitted",
  received: "Items processing",
  refunded: "Request completed (demo)",
  cancelled: "Return cancelled",
};

async function sendReturnStatusUpdate({ to, customerName, request, order }) {
  if (!to) return { sent: false, reason: "no_recipient" };
  const label = RETURN_LABELS[request.status] || request.status;
  const items = (request.items || [])
    .map((i) => `${esc(i.name)} · EU ${esc(i.size)} × ${esc(i.quantity)}`)
    .join("<br/>");
  const html = `<div style="font-family:Arial,sans-serif;background:#0b0b0b;color:#fff;padding:24px">
<h1 style="margin:0">SHOES<span style="color:#b7ff35">.</span></h1>
<p>Hi ${esc(customerName || "there")},</p>
<p>Return <strong>${esc(request.id)}</strong> for order <strong>${esc(order.id)}</strong> is now <strong style="color:#b7ff35">${esc(label)}</strong>.</p>
<p>${esc(request.adminNote || request.timeline?.at(-1)?.message || "")}</p>
<p>${items}</p>
<p style="color:#b7ff35">Demo returns — refunds are simulated only. No real money moves.</p>
</div>`;
  const text = `SHOES return ${request.id}\nOrder ${order.id}\nStatus: ${label}`;
  const key = `return-${request.id}-${request.status}`;
  return send({ to, subject: `SHOES return update — ${label}`, html, text }, key);
}

async function sendGiftCard({ to, code, amountCents, demo = true }) {
  const amt = usd((Number(amountCents) || 0) / 100);
  const html = `<div style="font-family:Arial,sans-serif;background:#0b0b0b;color:#fff;padding:24px">
<h1 style="margin:0">SHOES<span style="color:#b7ff35">.</span> Gift Card</h1>
<p>Your digital gift card for <strong style="color:#b7ff35">${amt}</strong> is ready.</p>
<p style="font-size:22px;letter-spacing:3px"><strong>${esc(code)}</strong></p>
<p style="color:#b7ff35">${demo ? "Demo card — no real money was charged." : "Redeem at checkout on SHOES."}</p>
</div>`;
  const text = `SHOES gift card ${amt}\nCode: ${code}\n${demo ? "Demo — not real money." : ""}`;
  return send({ to, subject: `Your SHOES gift card (${amt})`, html, text }, `gift-${code}`);
}

async function sendClaimCode({ to, code, orderId }) {
  const html = `<div style="font-family:Arial,sans-serif"><h2>SHOES order verification</h2>
<p>Use this code to add order <strong>${esc(orderId)}</strong> to your SHOES account:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>${esc(code)}</strong></p>
<p>The code expires in 15 minutes. If you did not request it, ignore this e-mail.</p></div>`;
  return send({ to, subject: "Your SHOES order verification code", html, text: `Your SHOES verification code for order ${orderId}: ${code} (expires in 15 minutes)` });
}

function __setTestSender(fn) {
  if (process.env.NODE_ENV !== "test") throw new Error("Only allowed when NODE_ENV=test");
  testSender = fn;
}

module.exports = {
  sendPriceAlert: send,
  emailEnabled,
  sendOrderConfirmation,
  sendOrderTrackingUpdate,
  sendClaimCode,
  sendReturnStatusUpdate,
  sendGiftCard,
  __setTestSender,
};
