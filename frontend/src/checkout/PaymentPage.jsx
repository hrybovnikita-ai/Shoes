import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { cents } from "../lib/format";
import { calculateTotals, isValidPromoCode, normalizePromoCode, toCents } from "../lib/pricing";
import { getSavedPromo, savePromo } from "../lib/promo";
import { KEYS } from "../lib/storage";
import { clearCheckoutSession, readCheckoutSession, saveCheckoutSession } from "./checkoutSession";
import { validateDemoCard } from "./demoPayment";
import OrderSummary from "./OrderSummary";
import { applyPromoCode } from "./promoCheckout";
import "../CheckoutPage.css";
import "./payment.css";

const DEMO_CARD = {
  name: "Test Shopper",
  number: "4242 4242 4242 4242",
  expiry: "12/34",
  cvc: "123",
};

const GIFT_CARD_RE = /^GC-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{8}$/;

function formatCardNumber(value) {
  const digits = value.replace(/\D/g, "").slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
}

function formatExpiry(value) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export default function PaymentPage({ config }) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { user, ready, getToken } = useAuth();
  const [session] = useState(() => readCheckoutSession());
  const stripeAvailable = Boolean(config?.features?.stripeCheckout && config?.payments?.mode === "test");

  useDocumentMeta({ title: "Payment", noindex: true });

  const [promoInput, setPromoInput] = useState(() => session?.promoCode || getSavedPromo());
  const [promoCode, setPromoCode] = useState(() => session?.promoCode || getSavedPromo());
  const [promoMessage, setPromoMessage] = useState("");
  const [quote, setQuote] = useState({ loading: true, data: null, error: "" });
  const [wallet, setWallet] = useState("card");
  const [paymentMethod, setPaymentMethod] = useState("demo");
  const [card, setCard] = useState(DEMO_CARD);
  const submitting = useRef(false);
  const [phase, setPhase] = useState("idle");
  const [serverError, setServerError] = useState("");
  const [hold, setHold] = useState(session?.hold || null);
  const [giftCardInput, setGiftCardInput] = useState("");
  const [appliedGiftCard, setAppliedGiftCard] = useState("");
  const [giftMessage, setGiftMessage] = useState("");

  useEffect(() => {
    if (!session) navigate("/checkout", { replace: true });
  }, [session, navigate]);

  useEffect(() => {
    if (!ready || user) return;
    navigate("/login", { replace: true, state: { from: { pathname: "/checkout/payment" } } });
  }, [ready, user, navigate]);

  const items = session?.items || [];
  const lines = useMemo(
    () =>
      (session?.lines || []).map((i) => ({
        id: Number(i.id),
        size: Number(i.size),
        color: i.color || undefined,
        quantity: Number(i.quantity) || 1,
        ...(i.designId ? { designId: i.designId } : {}),
      })),
    [session?.lines]
  );

  useEffect(() => {
    if (!lines.length) return undefined;
    const controller = new AbortController();
    shoesAPI
      .quote(lines, promoCode, {
        signal: controller.signal,
        giftCardCode: appliedGiftCard.trim() || undefined,
      })
      .then((data) => {
        setQuote({ loading: false, data, error: "" });
        if (data?.giftCardWarning) setGiftMessage(data.giftCardWarning);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setQuote({ loading: false, data: null, error: err.message });
      });
    return () => controller.abort();
  }, [lines, promoCode, appliedGiftCard]);

  const local = calculateTotals(
    items.map((i) => ({ unitPriceCents: toCents(i.price), quantity: Number(i.quantity) || 1 })),
    promoCode
  );
  const totals = quote.data?.totals || local;
  const priceChanged = quote.data && quote.data.totals.totalCents !== local.totalCents;
  const buyNow = Boolean(session?.buyNow);

  async function reserveSizes(token) {
    const signature = JSON.stringify(lines);
    if (hold && hold.signature === signature && new Date(hold.expiresAt).getTime() > Date.now()) {
      return hold;
    }
    const key = crypto.randomUUID();
    const result = await shoesAPI.reserve(key, lines, token);
    const next = { ...result.reservation, signature };
    setHold(next);
    if (!saveCheckoutSession({ ...session, hold: next })) throw new Error("Could not save the checkout reservation. Please try again.");
    return next;
  }

  async function placeOrder() {
    if (!session?.form || submitting.current || phase !== "idle" || !ready || quote.loading || quote.error) return;
    if (!user) {
      navigate("/login", { state: { from: { pathname: "/checkout/payment" } } });
      return;
    }
    if (paymentMethod === "demo" && wallet === "card") {
      const error = validateDemoCard(card);
      if (error) { setServerError(error); return; }
    }
    submitting.current = true;
    setServerError("");
    setPhase("processing");
    try {
      const token = await getToken();
      const reservation = await reserveSizes(token);
      const result = await shoesAPI.createOrder(
        {
          customer: {
            name: session.form.name.trim(),
            email: (user?.email || session.form.email).trim(),
            phone: session.form.phone.trim(),
            shippingAddress: {
              street: session.form.street.trim(),
              apartment: session.form.apartment?.trim() || undefined,
              city: session.form.city.trim(),
              country: session.form.country,
              postalCode: session.form.postalCode.trim(),
            },
          },
          items: lines,
          promoCode,
          paymentMethod,
          reservationKey: reservation.id,
          ...(appliedGiftCard.trim() ? { giftCardCode: appliedGiftCard.trim() } : {}),
        },
        token
      );
      if (!result?.order || !result?.receiptToken) throw new Error("The server returned an invalid order response.");

      await new Promise((r) => setTimeout(r, paymentMethod === "demo" ? 900 : 0));

      sessionStorage.setItem("shoes-last-order", JSON.stringify(result.order));
      sessionStorage.setItem("shoes-receipt-token", result.receiptToken);
      if (buyNow) sessionStorage.removeItem(KEYS.buyNow);
      savePromo("");
      clearCheckoutSession();

      if (result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }

      setPhase("success");
      await new Promise((r) => setTimeout(r, 500));
      navigate("/success", {
        replace: true,
        state: {
          order: result.order,
          receiptToken: result.receiptToken,
          clearCart: !buyNow,
          demoWallet: wallet !== "card" ? wallet : undefined,
        },
      });
    } catch (err) {
      submitting.current = false;
      setPhase("idle");
      setServerError(err.message || "Unable to place your order.");
      notify(err.message || "Unable to place your order.", { type: "error" });
    }
  }

  function onApplyPromo() {
    applyPromoCode(promoInput, { setPromoCode, setPromoMessage, savePromo, isValidPromoCode, normalize: normalizePromoCode });
  }

  if (!session) return null;

  const payLabel =
    paymentMethod === "stripe"
      ? `Continue to Stripe (test) · ${cents(totals.totalCents)}`
      : wallet === "apple"
        ? `Pay ${cents(totals.totalCents)} with Apple Pay (simulated)`
        : wallet === "google"
          ? `Pay ${cents(totals.totalCents)} with Google Pay (simulated)`
          : `Pay ${cents(totals.totalCents)}`;

  return (
    <main className="payment-page" id="main-content">
      <div className="payment-shell">
        <button type="button" className="checkout-back" onClick={() => navigate("/checkout")}>
          ← Back to shipping
        </button>

        <header className="payment-brand">
          <div className="payment-brand-logo">
            SHOES<span>.</span>
          </div>
          <p className="payment-brand-sub">Secure checkout · Demo payment only</p>
        </header>

        <div className="payment-layout">
          <motion.section
            className="payment-card"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
          >
            <h2>Payment method</h2>
            <div className="payment-demo-banner" role="note">
              Demo store — no real money is charged. Use only the demo numbers below; never enter real card details. These fields are never stored or sent to SHOES.
            </div>

            <div className="payment-wallets" role="group" aria-label="Simulated wallets">
              <button
                type="button"
                className={`payment-wallet-btn apple ${wallet === "apple" ? "active" : ""}`}
                data-testid="demo-wallet-apple"
                onClick={() => {
                  setWallet("apple");
                  setPaymentMethod("demo");
                }}
                disabled={phase !== "idle"}
              >
                <span> Pay</span>
                <span className="payment-wallet-badge">Demo</span>
              </button>
              <button
                type="button"
                className={`payment-wallet-btn google ${wallet === "google" ? "active" : ""}`}
                data-testid="demo-wallet-google"
                onClick={() => {
                  setWallet("google");
                  setPaymentMethod("demo");
                }}
                disabled={phase !== "idle"}
              >
                <span>G Pay</span>
                <span className="payment-wallet-badge">Demo</span>
              </button>
              <button
                type="button"
                className={`payment-wallet-btn card ${wallet === "card" ? "active" : ""}`}
                data-testid="demo-wallet-card"
                onClick={() => {
                  setWallet("card");
                  setPaymentMethod("demo");
                }}
                disabled={phase !== "idle"}
              >
                <span>Demo card</span>
                <span className="payment-wallet-badge">Visa / MC</span>
              </button>
            </div>

            {wallet === "card" && (
            <p className="muted small">Visa: 4242 4242 4242 4242 · Mastercard: 5555 5555 5555 4444 · Decline: 4000 0000 0000 0002. Use a future expiry and security code 123.</p>
            )}
            {wallet === "card" && <div className="payment-divider">Pay with demo card</div>}
            {wallet !== "card" && <div className="payment-divider">Simulated wallet — no real charge</div>}

            {wallet === "card" && (
            <div className="payment-brands" aria-hidden="true">
              <span className="payment-brand-pill visa">VISA</span>
              <span className="payment-brand-pill mc">MASTERCARD</span>
            </div>
            )}

            <motion.form
              className="payment-fields"
              onSubmit={(e) => {
                e.preventDefault();
                void placeOrder();
              }}
            >
              {wallet === "card" && (
                <>
              <label>
                Cardholder name
                <input
                  value={card.name}
                  onChange={(e) => {
                    setWallet("card");
                    setCard((c) => ({ ...c, name: e.target.value }));
                  }}
                  autoComplete="off"
                  placeholder="Full name"
                  data-testid="demo-card-name"
                />
              </label>
              <label>
                Card number
                <input
                  value={card.number}
                  onChange={(e) => {
                    setWallet("card");
                    setCard((c) => ({ ...c, number: formatCardNumber(e.target.value) }));
                  }}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0000 0000 0000 0000"
                  data-testid="demo-card-number"
                />
              </label>
              <div className="payment-fields-row">
                <label>
                  Expiry date
                  <input
                    value={card.expiry}
                    onChange={(e) => {
                      setWallet("card");
                      setCard((c) => ({ ...c, expiry: formatExpiry(e.target.value) }));
                    }}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="MM / YY"
                    data-testid="demo-card-expiry"
                  />
                </label>
                <label>
                  Security code
                  <input
                    type="password"
                    value={card.cvc}
                    onChange={(e) => {
                      setWallet("card");
                      setCard((c) => ({ ...c, cvc: e.target.value.replace(/\D/g, "").slice(0, 4) }));
                    }}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="CVC"
                    data-testid="demo-card-cvc"
                  />
                </label>
              </div>
                </>
              )}

              <div className="promo-section gift-section">
                <label htmlFor="gift-card-code">Gift card code (optional)</label>
                <div className="gift-card-row">
                  <input
                    id="gift-card-code"
                    data-testid="gift-card-input"
                    value={giftCardInput}
                    onChange={(e) => {
                      setGiftCardInput(e.target.value.toUpperCase());
                      setGiftMessage("");
                    }}
                    placeholder="GC-XXXX-XXXX-XXXXXXXX"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      const code = giftCardInput.trim();
                      if (!code) {
                        setAppliedGiftCard("");
                        setGiftMessage("");
                        return;
                      }
                      if (!GIFT_CARD_RE.test(code)) {
                        setGiftMessage("Use format GC-XXXX-XXXX-XXXXXXXX");
                        setAppliedGiftCard("");
                        return;
                      }
                      setAppliedGiftCard(code);
                      setGiftMessage("Gift card will be applied when you pay.");
                    }}
                  >
                    Apply
                  </button>
                  {appliedGiftCard ? (
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        setGiftCardInput("");
                        setAppliedGiftCard("");
                        setGiftMessage("");
                      }}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                {appliedGiftCard && user ? (
                  <button
                    type="button"
                    className="linkish"
                    onClick={async () => {
                      try {
                        const token = await getToken();
                        const data = await shoesAPI.lookupGiftCard(appliedGiftCard, token);
                        setGiftMessage(`Balance ${cents(data.card.balanceCents)}`);
                      } catch (err) {
                        setGiftMessage(err.message);
                        setAppliedGiftCard("");
                      }
                    }}
                  >
                    Check balance
                  </button>
                ) : null}
                {giftMessage ? (
                  <p className={`promo-message ${quote.error === giftMessage ? "error" : ""}`} role="status">
                    {giftMessage}
                  </p>
                ) : null}
              </div>

              <div className="payment-total-row">
                <span>Total</span>
                <strong data-testid="payment-total">{cents(totals.totalCents)}</strong>
              </div>

              {(serverError || quote.error) && (
                <p className="checkout-error" role="alert" aria-live="assertive">
                  {serverError || quote.error}
                </p>
              )}

              {wallet !== "card" ? (
                <button
                  type="button"
                  className="payment-pay-btn"
                  data-testid="payment-pay"
                  disabled={phase !== "idle" || !ready || quote.loading || Boolean(quote.error)}
                  onClick={() => placeOrder()}
                >
                  {payLabel}
                </button>
              ) : (
                <button type="submit" className="payment-pay-btn" data-testid="payment-pay" disabled={phase !== "idle" || !ready || quote.loading || Boolean(quote.error)}>
                  {payLabel}
                </button>
              )}
            </motion.form>

            {stripeAvailable && (
              <div className="payment-stripe-block">
                <label className="payment-stripe-toggle">
                  <input
                    type="checkbox"
                    checked={paymentMethod === "stripe"}
                    onChange={(e) => setPaymentMethod(e.target.checked ? "stripe" : "demo")}
                  />
                  <span>
                    Pay with Stripe test mode (hosted page). Apple Pay / Google Pay may appear there on supported devices.
                  </span>
                </label>
              </div>
            )}

            <p className="payment-footnote">Demo payment — no real money will be charged.</p>
          </motion.section>

          <OrderSummary
            items={items}
            totals={totals}
            quote={quote}
            promoInput={promoInput}
            setPromoInput={setPromoInput}
            promoMessage={promoMessage}
            onApplyPromo={onApplyPromo}
            priceChanged={priceChanged}
          />
        </div>
      </div>

      <AnimatePresence>
        {phase === "processing" && (
          <motion.div
            className="payment-processing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="payment-processing-card"
              initial={{ scale: 0.96, y: 8 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.98, opacity: 0 }}
            >
              <div className="payment-spinner" aria-hidden="true" />
              <strong>Processing payment…</strong>
              <p className="muted">Creating your demo order and sending receipt.</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}