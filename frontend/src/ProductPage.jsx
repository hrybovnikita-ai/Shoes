import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { shoesAPI } from "./api";
import ProductCarousel from "./components/ProductCarousel";
import ProductGallery from "./components/ProductGallery";
import ProductReviews from "./components/ProductReviews";
import { LinesSkeleton } from "./components/Skeleton";
import useDocumentMeta from "./hooks/useDocumentMeta";
import { swatchStyle } from "./lib/colorSwatch";
import { money, productImageSrc, SIZES, stockInfo } from "./lib/format";
import { KEYS } from "./lib/storage";
import { filterSlidesByColor, resolveProductGallery } from "./lib/productGallery";
import SizeFinder from "./commerce/SizeFinder";
import PricePanel from "./commerce/PricePanel";
import useInventory from "./commerce/useInventory";
import { SimilarRow } from "./components/RecommendationRow";
import "./ProductPage.css";
import "./styles/product-responsive.css";
import "./components/recommendation-glass.css";

function isConnectionFailure(status) {
  return status === 0 || status === 502 || status === 503;
}

function ProductDetails({
  products = [],
  loading,
  catalogError = "",
  catalogOffline = false,
  onCatalogRefresh,
  onAddToCart,
  onViewed,
  favorites = [],
  onFavorite,
  onOpen,
  onQuickView,
  recent = [],
}) {
  const { user, getToken } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams();
  const catalogProduct = products.find((item) => String(item.id) === String(id));
  const [fallbackProduct, setFallbackProduct] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [notFound, setNotFound] = useState(false);

  const product = catalogProduct || fallbackProduct;

  useEffect(() => {
    setFallbackProduct(null);
    setDetailError("");
    setNotFound(false);
    setDetailLoading(false);
  }, [id]);

  useEffect(() => {
    if (catalogProduct) {
      setFallbackProduct(null);
      setNotFound(false);
      setDetailError("");
      return undefined;
    }
    if (loading) return undefined;
    if (catalogOffline || catalogError) {
      setDetailError(
        catalogError || "Cannot reach the SHOES server. Check your connection and try again.",
      );
      return undefined;
    }

    let active = true;
    setDetailLoading(true);
    setDetailError("");
    setNotFound(false);

    (async () => {
      try {
        const data = await shoesAPI.getProduct(id);
        if (!active) return;
        if (data?.product) {
          setFallbackProduct({ ...data.product, fromApi: true });
          setNotFound(false);
        } else {
          setNotFound(true);
        }
      } catch (error) {
        if (!active) return;
        if (error?.status === 404) {
          setNotFound(true);
          setDetailError("");
        } else if (isConnectionFailure(error?.status)) {
          setDetailError(
            error?.message ||
              "The SHOES API is temporarily unavailable. Start the backend on port 5000, then try again.",
          );
        } else {
          setDetailError(error?.message || "Could not load this product.");
        }
      } finally {
        if (active) setDetailLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [id, catalogProduct, loading, catalogOffline, catalogError]);

  const inventory = useInventory(product?.id);
  const [sizeGuide, setSizeGuide] = useState(false);
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedColor, setSelectedColor] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notification, setNotification] = useState("");
  const [related, setRelated] = useState([]);
  const [stickyBar, setStickyBar] = useState(false);
  const [cartPulse, setCartPulse] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const actionsRef = useRef(null);
  const descRef = useRef(null);

  useEffect(() => {
    if (product) onViewed?.(product.id);
  }, [product, onViewed]);

  useEffect(() => {
    if (!product?.fromApi) return undefined;
    const controller = new AbortController();
    (async () => {
      const token = await getToken();
      if (!controller.signal.aborted) await shoesAPI.recordProductView(product.id, token, { signal: controller.signal });
    })().catch(() => {});
    return () => controller.abort();
  }, [product?.id, product?.fromApi, user?.id, user?.uid, getToken]);

  useEffect(() => {
    if (!product?.fromApi) return undefined;
    let active = true;
    shoesAPI
      .getRelated(product.id)
      .then((r) => active && setRelated(r.products || []))
      .catch(() => active && setRelated([]));
    return () => {
      active = false;
    };
  }, [product?.id, product?.fromApi]);

  useEffect(() => {
    const el = actionsRef.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setStickyBar(!entry.isIntersecting),
      { threshold: 0, rootMargin: "0px 0px -12px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [product?.id]);

  const relatedProducts = useMemo(() => {
    const ids = related.length
      ? related.map((r) => r.id)
      : products.filter((p) => p.id !== product?.id && p.category === product?.category).map((p) => p.id);
    return ids
      .map((rid) => products.find((p) => p.id === rid))
      .filter(Boolean)
      .slice(0, 8);
  }, [related, products, product]);

  const recentProducts = recent
    .filter((r) => r !== product?.id)
    .map((r) => products.find((p) => p.id === r))
    .filter(Boolean)
    .slice(0, 8);

  const activeColor = selectedColor || product?.color || "";

  const { slides: gallerySlides, limitation } = useMemo(() => resolveProductGallery(product), [product]);
  const slides = useMemo(
    () => filterSlidesByColor(gallerySlides, activeColor),
    [gallerySlides, activeColor]
  );

  const selectedVariant = inventory.data?.variants.find(
    (v) => v.size === selectedSize && v.color === activeColor
  );
  const stock = inventory.data?.managed
    ? selectedSize == null
      ? inventory.data.variants.reduce((s, v) => s + v.available, 0)
      : selectedVariant?.available || 0
    : product?.fromApi
      ? Math.max(0, Number(product.stock) || 0)
      : null;
  const info = stockInfo(stock);
  const outOfStock = stock === 0;
  const maxQuantity = Math.max(1, Math.min(10, stock ?? 10));

  useDocumentMeta({
    title: product ? `${product.name} — ${product.brand}` : loading ? "Loading" : "Product not found",
    description: product
      ? `${product.name} by ${product.brand}. ${product.category} sneaker in ${product.color}. ${money(product.price)} at SHOES.`
      : undefined,
    image: product?.image,
    noindex: !product,
    jsonLd: product
      ? {
          "@context": "https://schema.org",
          "@type": "Product",
          name: product.name,
          brand: { "@type": "Brand", name: product.brand },
          category: product.category,
          color: product.color,
          image: slides[0]?.url || product.image,
          sku: `SHOES-${String(product.id).padStart(4, "0")}`,
          offers: {
            "@type": "Offer",
            priceCurrency: "USD",
            price: Number(product.price).toFixed(2),
            availability: outOfStock ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
          },
          ...(product.reviewCount
            ? { aggregateRating: { "@type": "AggregateRating", ratingValue: product.reviewAverage, reviewCount: product.reviewCount } }
            : {}),
        }
      : null,
  });

  if (!product) {
    if (loading || detailLoading) {
      return (
        <main className="shoe-product-page shoe-product-page--vertical container" id="main-content">
          <div className="shoe-product-single shoe-product-skeleton">
            <div className="skeleton skeleton-photo tall shoe-skeleton-gallery" />
            <LinesSkeleton lines={6} />
          </div>
        </main>
      );
    }
    if (detailError || catalogOffline) {
      return (
        <main className="shoe-not-found shoe-connection-error" id="main-content">
          <h1>Store temporarily unavailable</h1>
          <p className="muted" role="alert">
            {detailError || catalogError || "Cannot reach the SHOES server. Check your connection and try again."}
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => (onCatalogRefresh ? onCatalogRefresh() : window.location.reload())}
          >
            Try again
          </button>
          <button type="button" className="ghost" onClick={() => navigate("/shop")}>
            Back to Shop →
          </button>
        </main>
      );
    }
    return (
      <main className="shoe-not-found" id="main-content">
        <h1>Product Not Found</h1>
        <p>
          {notFound
            ? "The product you are looking for does not exist in the catalog."
            : "We could not load this product. Try again or return to the shop."}
        </p>
        <button type="button" className="primary" onClick={() => navigate("/shop")}>
          Back to Shop →
        </button>
      </main>
    );
  }

  const colors = inventory.data?.managed
    ? [...new Set(inventory.data.variants.map((v) => v.color))]
    : Array.isArray(product.colors) && product.colors.length
      ? product.colors
      : [product.color].filter(Boolean);
  const sizes = inventory.data?.managed
    ? [...new Set([...SIZES, ...inventory.data.variants.map((v) => v.size)])].sort((a, b) => a - b)
    : SIZES;
  const price = Number(product.price) || 0;
  const oldPrice = Number(product.oldPrice) || 0;
  const discount = oldPrice > price && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;
  const favorite = favorites.includes(product.id);

  const createCartItem = () => {
    if (inventory.loading || inventory.error) return setNotification("Please wait for live inventory or refresh the page."), null;
    if (quantity > maxQuantity) return setNotification("Stock changed. Please reduce the quantity."), null;
    if (outOfStock) return setNotification("This product is out of stock."), null;
    if (selectedSize === null) return setNotification("Please select your EU shoe size."), null;
    const color = activeColor || colors[0];
    if (!color) return setNotification("Please select a color."), null;
    setNotification("");
    return { size: selectedSize, color, quantity };
  };

  const addToCart = () => {
    const opts = createCartItem();
    if (opts) {
      onAddToCart(product, opts);
      setCartPulse(true);
      setTimeout(() => setCartPulse(false), 1200);
    }
  };

  const buyNow = () => {
    const opts = createCartItem();
    if (!opts) return;
    const line = { id: product.id, name: product.name, brand: product.brand, image: product.image, price: product.price, ...opts };
    try {
      sessionStorage.setItem(KEYS.buyNow, JSON.stringify([line]));
    } catch {
      /* ignore */
    }
    navigate("/checkout?mode=buy-now");
  };

  const cardProps = (p) => ({ favorite: favorites.includes(p.id), onFavorite, onOpen, onQuickView });
  const sizeUnavailable = (size) =>
    inventory.data?.managed &&
    !inventory.data.variants.some((v) => v.size === size && v.color === (activeColor || colors[0]) && v.available > 0);

  const motionEase = [0.22, 1, 0.36, 1];
  const fadeIn = {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.45, ease: motionEase },
  };
  const fadeInView = {
    initial: { opacity: 0, y: 16 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-48px" },
    transition: { duration: 0.45, ease: motionEase },
  };

  return (
    <main className="shoe-product-page shoe-product-page--vertical container" id="main-content">
      <nav className="shoe-breadcrumb" aria-label="Breadcrumb">
        <button type="button" onClick={() => navigate("/")}>
          Home
        </button>
        <span aria-hidden="true"> / </span>
        <button type="button" onClick={() => navigate(`/shop?category=${encodeURIComponent(product.category)}`)}>
          {product.category}
        </button>
        <span aria-current="page"> / {product.name}</span>
      </nav>

      <div className="shoe-product-single">
        <motion.div className="shoe-product-gallery-shell" {...fadeIn}>
          <ProductGallery
            slides={slides}
            productName={product.name}
            badge={product.badge}
            discount={discount}
            limitation={limitation}
          />
        </motion.div>

        <motion.header className="shoe-product-hero-copy shoe-glass-panel" aria-label="Product summary" {...fadeIn}>
          <span className="shoe-label">
            {product.brand} · {product.category}
          </span>
          <h1>{product.name}</h1>
          <div className="shoe-meta-row">
            {product.rating != null && (
              <span className="shoe-store-rating" title="Store rating">
                ★ {product.rating}
              </span>
            )}
            <a className="shoe-review-link" href="#reviews-title">
              {product.reviewCount
                ? `${product.reviewCount} review${product.reviewCount === 1 ? "" : "s"}`
                : "Write the first review"}
            </a>
          </div>
          {product.shortIntro && (
            <p className={`shoe-intro${descExpanded ? " is-expanded" : ""}`}>{product.shortIntro}</p>
          )}
          {product.shortIntro && product.description && product.shortIntro !== product.description && (
            <button
              type="button"
              className="shoe-read-more"
              aria-expanded={descExpanded}
              onClick={() => {
                if (descExpanded) {
                  descRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                } else {
                  setDescExpanded(true);
                }
              }}
            >
              {descExpanded ? "Jump to full description" : "Read more"}
              <span aria-hidden="true">{descExpanded ? " ↓" : " ∨"}</span>
            </button>
          )}
        </motion.header>

        <motion.div className="shoe-glass-panel shoe-features-wrap" {...fadeIn}>
          <ProductFeatureGrid highlights={product.featureHighlights} />
        </motion.div>

        <motion.div className="shoe-glass-panel shoe-pricing-wrap" aria-label="Pricing" {...fadeIn}>
          <PriceRow price={price} oldPrice={oldPrice} discount={discount} info={info} />
        </motion.div>

        <motion.div className="shoe-glass-panel shoe-purchase-wrap" {...fadeIn}>
          <PurchaseCard
            sizes={sizes}
            colors={colors}
            selectedSize={selectedSize}
            setSelectedSize={setSelectedSize}
            selectedColor={activeColor}
            setSelectedColor={setSelectedColor}
            setQuantity={setQuantity}
            setNotification={setNotification}
            quantity={quantity}
            maxQuantity={maxQuantity}
            inventory={inventory}
            sizeUnavailable={sizeUnavailable}
            setSizeGuide={setSizeGuide}
            notification={notification}
            actionsRef={actionsRef}
            product={product}
            outOfStock={outOfStock}
            cartPulse={cartPulse}
            addToCart={addToCart}
            buyNow={buyNow}
            favorite={favorite}
            onFavorite={onFavorite}
            navigate={navigate}
          />
        </motion.div>
      </div>

      <motion.div className="shoe-product-stack" {...fadeInView}>
        <div className="shoe-specs-grid" role="list">
          <Spec icon="◎" term="Brand" value={product.brand} />
          <Spec icon="▤" term="Category" value={product.category} />
          <Spec icon="◉" term="Color" value={activeColor || product.color} />
          <Spec icon="⇄" term="EU sizes" value={product.sizes?.eu?.length ? product.sizes.eu.join(", ") : "36–46"} />
          <Spec
            icon="↔"
            term="US / UK"
            value={`${product.sizes?.us?.length ? `US ${product.sizes.us.join(", ")}` : "See guide"}${product.sizes?.uk?.length ? ` · UK ${product.sizes.uk.join(", ")}` : ""}`}
          />
          {product.gender && <Spec icon="⚥" term="Gender" value={product.gender} />}
          <Spec icon="⌖" term="SKU" value={product.slug || `SHOES-${String(product.id).padStart(4, "0")}`} />
          <Spec icon="✓" term="Availability" value={info.label} />
        </div>

        <section className="shoe-copy-block" aria-labelledby="desc-title" ref={descRef}>
          <h2 id="desc-title">Product description</h2>
          <p>{product.description}</p>
          {product.demoStoreNote && <p className="shoe-demo-note">{product.demoStoreNote}</p>}
        </section>

        {product.materials && (
          <section className="shoe-copy-block" aria-labelledby="materials-title">
            <h2 id="materials-title">Materials &amp; construction</h2>
            <p>{product.materials}</p>
          </section>
        )}

        <div className="shoe-policy-grid">
          <section className="shoe-copy-block" aria-labelledby="ship-title">
            <h2 id="ship-title">Shipping</h2>
            <p>Free standard shipping on orders over $150. Demo store — tracking is simulated.</p>
          </section>
          <section className="shoe-copy-block" aria-labelledby="returns-title">
            <h2 id="returns-title">Returns</h2>
            <p>30-day demo returns on unworn pairs. Card details are never stored on SHOES.</p>
          </section>
        </div>

        <PricePanel product={product} />
        <ProductReviews productId={product.id} />
        {product?.fromApi ? <SimilarRow productId={product.id} cardProps={cardProps} /> : null}
        <ProductCarousel eyebrow="YOU MAY ALSO LIKE" title="Related products" id="related" products={relatedProducts} cardProps={cardProps} />
        <ProductCarousel eyebrow="YOUR HISTORY" title="Recently viewed" id="recent" products={recentProducts} cardProps={cardProps} />
      </motion.div>

      {sizeGuide && (
        <SizeFinder
          product={product}
          inventory={inventory.data}
          onSelect={(size) => {
            setSelectedSize(size);
            setQuantity(1);
          }}
          onClose={() => setSizeGuide(false)}
        />
      )}

      {stickyBar && (
        <StickyBar price={price} info={info} outOfStock={outOfStock} addToCart={addToCart} product={product} />
      )}
    </main>
  );
}

const FEATURE_ICONS = { materials: "▦", comfort: "◎", design: "✦", use: "⚡" };

function ProductFeatureGrid({ highlights }) {
  if (!highlights) return null;
  const items = [
    { key: "materials", label: "Materials", value: highlights.materials },
    { key: "comfort", label: "Comfort", value: highlights.comfort },
    { key: "design", label: "Design", value: highlights.design },
    { key: "use", label: "Recommended use", value: highlights.use },
  ].filter((row) => row.value);
  if (!items.length) return null;
  return (
    <div className="shoe-feature-grid" role="list">
      {items.map((row) => (
        <div key={row.key} className="shoe-feature-card" role="listitem">
          <span className="shoe-feature-icon" aria-hidden="true">
            {FEATURE_ICONS[row.key]}
          </span>
          <div>
            <span className="shoe-feature-label">{row.label}</span>
            <p className="shoe-feature-value">{row.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Spec({ icon, term, value }) {
  return (
    <div className="shoe-spec-cell" role="listitem">
      <span className="shoe-spec-term">
        <span aria-hidden="true">{icon}</span> {term}
      </span>
      <span className="shoe-spec-value">{value}</span>
    </div>
  );
}

function PurchaseCard(props) {
  const {
    sizes,
    colors,
    selectedSize,
    setSelectedSize,
    selectedColor,
    setSelectedColor,
    setQuantity,
    setNotification,
    quantity,
    maxQuantity,
    inventory,
    sizeUnavailable,
    setSizeGuide,
    notification,
    actionsRef,
    product,
    outOfStock,
    cartPulse,
    addToCart,
    buyNow,
    favorite,
    onFavorite,
    navigate,
  } = props;

  return (
    <section className="shoe-purchase-card shoe-purchase-card--flat" aria-label="Purchase options">
      <div className="shoe-size-header">
        <h2 className="h3">Size (EU)</h2>
        <button className="commerce-size-button" type="button" onClick={() => setSizeGuide(true)}>
          Size guide
        </button>
      </div>
      <div className="shoe-size-grid" role="group" aria-label="EU size">
        {sizes.map((size) => (
          <button
            type="button"
            key={size}
            disabled={
              inventory.loading ||
              Boolean(inventory.error) ||
              (inventory.data?.managed && sizeUnavailable(size))
            }
            className={`shoe-size-btn ${selectedSize === size ? "active" : ""} ${sizeUnavailable(size) ? "unavailable" : ""}`}
            onClick={() => {
              setSelectedSize(size);
              setNotification("");
            }}
            aria-pressed={selectedSize === size}
          >
            {size}
          </button>
        ))}
      </div>

      <p className={`commerce-availability ${inventory.error ? "error" : ""}`} role="status">
        {inventory.loading
          ? "Checking size availability…"
          : inventory.error ||
            (inventory.data?.managed
              ? "Live stock · refreshes every 5 seconds"
              : "Size-level inventory not configured for this product.")}
      </p>

      <h2 className="h3">Color</h2>
      <ColorSwatches
        colors={colors}
        selectedColor={selectedColor}
        setSelectedColor={setSelectedColor}
        setNotification={setNotification}
      />

      <h2 className="h3">Quantity</h2>
      <div className="shoe-quantity quantity-control">
        <button type="button" disabled={quantity <= 1} onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label="Decrease quantity">
          −
        </button>
        <span aria-live="polite">{quantity}</span>
        <button
          type="button"
          disabled={quantity >= maxQuantity}
          onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
          aria-label="Increase quantity"
        >
          +
        </button>
      </div>

      {notification && (
        <p className="shoe-notification" role="alert">
          {notification}
        </p>
      )}

      <div className="shoe-actions" ref={actionsRef}>
        {product.customizable && (
          <button type="button" className="shoe-secondary-btn" onClick={() => navigate(`/customizer/${product.id}`)}>
            Customize
          </button>
        )}
        <button type="button" className={`shoe-cart-btn ${cartPulse ? "is-success" : ""}`} disabled={outOfStock} onClick={addToCart}>
          <span className="shoe-action-label">{cartPulse ? "Added ✓" : "+ Add to cart"}</span>
        </button>
        <button type="button" className="shoe-buy-btn" disabled={outOfStock} onClick={buyNow}>
          Buy now →
        </button>
        <button
          type="button"
          className={`shoe-fav-btn ${favorite ? "active" : ""}`}
          aria-pressed={favorite}
          onClick={() => onFavorite(product.id)}
          aria-label={favorite ? "Remove from favorites" : "Add to favorites"}
        >
          {favorite ? "♥" : "♡"}
        </button>
      </div>

      <ul className="shoe-trust-mini">
        <li>Free shipping $150+</li>
        <li>30-day returns</li>
        <li>Secure checkout</li>
      </ul>
    </section>
  );
}

function ColorSwatches({ colors, selectedColor, setSelectedColor, setNotification }) {
  const active = selectedColor || colors[0];
  return (
    <div className="shoe-color-swatches" role="group" aria-label="Color">
      {colors.map((color) => (
        <button
          type="button"
          key={color}
          className={active === color ? "active" : ""}
          aria-pressed={active === color}
          aria-label={color}
          onClick={() => {
            setSelectedColor(color);
            setNotification("");
          }}
        >
          <span className="shoe-swatch" style={swatchStyle(color)} />
          <span className="shoe-swatch-label">{color}</span>
        </button>
      ))}
    </div>
  );
}

function PriceRow({ price, oldPrice, discount, info }) {
  return (
    <div className="shoe-price-block">
      <div className="shoe-price">
        <strong>{money(price)}</strong>
        {oldPrice > price && <del>{money(oldPrice)}</del>}
        {discount > 0 && <span className="save-chip">Save {money(oldPrice - price)}</span>}
      </div>
      <p className={`stock-pill stock-${info.tone}`} data-testid="stock">
        {info.label}
      </p>
    </div>
  );
}

function StickyBar({ price, info, outOfStock, addToCart, product }) {
  return (
    <div className="shoe-mobile-bar" role="region" aria-label="Quick purchase">
      <div className="shoe-mobile-bar-meta">
        <img
          className="shoe-mobile-bar-thumb-img"
          src={productImageSrc(product.image)}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
        />
        <div className="shoe-mobile-bar-copy">
          <span className="shoe-mobile-bar-name">{product.name}</span>
          <div className="shoe-mobile-bar-price-row">
            <strong>{money(price)}</strong>
            <span className={`stock-pill stock-${info.tone}`}>{info.label}</span>
          </div>
        </div>
      </div>
      <button type="button" className="shoe-buy-btn shoe-mobile-cta" disabled={outOfStock} onClick={addToCart}>
        Add to cart
      </button>
    </div>
  );
}

export default function ProductPage(props) {
  const { id } = useParams();
  return <ProductDetails key={id} {...props} />;
}