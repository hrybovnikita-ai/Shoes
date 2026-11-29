import ProductImage from "../components/ProductImage";
import { cents } from "../lib/format";
import { toCents } from "../lib/pricing";

export default function OrderSummary({
  items,
  totals,
  quote,
  promoInput,
  setPromoInput,
  promoMessage,
  onApplyPromo,
  priceChanged,
}) {
  return (
    <aside className="checkout-summary checkout-summary-glass" aria-label="Order summary">
      <h2>Order Summary</h2>
      {items.map((item) => (
        <div className="checkout-item" key={`${item.id}-${item.size}-${item.color}-${item.designId || ""}`}>
          <ProductImage
            className="checkout-item-photo"
            src={item.image}
            alt={item.name}
            width={64}
            height={64}
          />
          <div className="checkout-item-copy">
            <strong>{item.name}</strong>
            <small>
              EU {item.size}
              {item.color ? ` · ${item.color}` : ""} · Qty {item.quantity || 1}
            </small>
          </div>
          <span className="checkout-item-price">{cents(toCents(item.price) * (Number(item.quantity) || 1))}</span>
        </div>
      ))}

      <div className="promo-section">
        <label htmlFor="checkout-promo">Promo code</label>
        <div className="promo-input">
          <input
            id="checkout-promo"
            value={promoInput}
            onChange={(e) => setPromoInput(e.target.value)}
            placeholder="SHOES10 or WELCOME15"
            autoComplete="off"
          />
          <button type="button" onClick={onApplyPromo}>
            Apply
          </button>
        </div>
        {promoMessage && (
          <p className="promo-message" role="status">
            {promoMessage}
          </p>
        )}
      </div>

      <div className="checkout-totals">
        <div>
          <span>Items</span>
          <strong>{totals.itemCount}</strong>
        </div>
        <div>
          <span>Subtotal</span>
          <strong>{cents(totals.subtotalCents)}</strong>
        </div>
        <div>
          <span>Discount{totals.promoCode ? ` (${totals.promoCode})` : ""}</span>
          <strong>-{cents(totals.discountCents)}</strong>
        </div>
        <div>
          <span>Shipping</span>
          <strong>{totals.shippingCents === 0 ? "FREE" : cents(totals.shippingCents)}</strong>
        </div>
        {Number(totals.giftCardAppliedCents) > 0 ? (
          <div>
            <span>Gift card</span>
            <strong>-{cents(totals.giftCardAppliedCents)}</strong>
          </div>
        ) : null}
        <div className="checkout-grand-total">
          <span>Total</span>
          <strong data-testid="checkout-total">{cents(totals.totalCents)}</strong>
        </div>
      </div>

      <p className={`checkout-disclaimer ${quote.error ? "error" : ""}`} role="status">
        {quote.loading
          ? "Checking prices with the server…"
          : quote.error
            ? `Could not verify prices: ${quote.error}`
            : priceChanged
              ? "Prices were updated by the server — the total above is what you'll pay."
              : "✓ Prices and discount verified by the server."}
      </p>
    </aside>
  );
}