import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { PROMO_CAROUSEL_SLIDES } from "../data/promoCarousel";
import "../styles/promo-carousel.css";

const SWIPE_CONFIDENCE = 8000;

function swipePower(offset, velocity) {
  return Math.abs(offset) * velocity;
}

export default function PromotionalSneakerCarousel({ slides: slidesProp = null }) {
  const slides = slidesProp?.length ? slidesProp : PROMO_CAROUSEL_SLIDES;
  const firstProductId = slidesProp?.[0]?.productId;
  const reduceMotion = useReducedMotion();
  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const [index, setIndex] = useState(0);
  const [stride, setStride] = useState(0);
  const [maxDrag, setMaxDrag] = useState(0);
  const x = useMotionValue(0);
  const progress = useTransform(x, (v) => (stride > 0 ? Math.min(1, Math.max(0, -v / maxDrag)) : 0));

  useEffect(() => {
    const t = setTimeout(() => {
      setIndex(0);
      x.set(0);
    }, 0);
    return () => clearTimeout(t);
  }, [slidesProp?.length, firstProductId, x]);

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    const slide = track?.querySelector(".promo-slide");
    if (!viewport || !slide) return;
    const styles = getComputedStyle(track);
    const gap = parseFloat(styles.columnGap || styles.gap || "0") || 20;
    const slideW = slide.getBoundingClientRect().width;
    const step = slideW + gap;
    const total = slides.length * step - gap;
    const maxX = Math.max(0, total - viewport.clientWidth);
    setStride(step);
    setMaxDrag(maxX);
    const clamped = Math.min(index, Math.max(0, slides.length - 1));
    const target = -Math.min(clamped * step, maxX);
    x.set(target);
  }, [index, x, slides]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const snapTo = useCallback(
    (nextIndex) => {
      const clamped = Math.min(slides.length - 1, Math.max(0, nextIndex));
      setIndex(clamped);
      const target = -Math.min(clamped * stride, maxDrag);
      if (reduceMotion) {
        x.set(target);
        return;
      }
      animate(x, target, { type: "spring", stiffness: 380, damping: 36, mass: 0.85 });
    },
    [maxDrag, reduceMotion, stride, x, slides.length]
  );

  const paginate = (dir) => snapTo(index + dir);

  const maxIndex = Math.max(0, stride > 0 ? Math.ceil(maxDrag / stride) : slides.length - 1);

  const onDragEnd = (_, { offset, velocity }) => {
    const swipe = swipePower(offset.x, velocity.x);
    const target =
      swipe < -SWIPE_CONFIDENCE
        ? index + 1
        : swipe > SWIPE_CONFIDENCE
          ? index - 1
          : Math.round(-x.get() / (stride || 1));
    snapTo(Math.min(maxIndex, target));
  };

  const spring = reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 36, mass: 0.85 };

  return (
    <section className="promo-carousel-section section" aria-labelledby="promo-carousel-title" data-testid="promo-carousel">
      <header className="promo-carousel-head">
        <div className="promo-carousel-titles">
          <p className="promo-carousel-eyebrow">DISCOVER THE COLLECTION</p>
          <h2 id="promo-carousel-title">Find your style.</h2>
        </div>
        <nav className="promo-carousel-nav" aria-label="Promotional carousel">
          <button
            type="button"
            className="promo-carousel-arrow"
            aria-label="Previous slide"
            disabled={index <= 0}
            onClick={() => paginate(-1)}
            data-testid="promo-carousel-prev"
          >
            <span aria-hidden="true">←</span>
          </button>
          <button
            type="button"
            className="promo-carousel-arrow"
            aria-label="Next slide"
            disabled={index >= maxIndex}
            onClick={() => paginate(1)}
            data-testid="promo-carousel-next"
          >
            <span aria-hidden="true">→</span>
          </button>
        </nav>
      </header>

      <div className="promo-carousel-viewport" ref={viewportRef}>
        <motion.div
          ref={trackRef}
          className="promo-carousel-track"
          style={{ x }}
          drag={reduceMotion ? false : "x"}
          dragConstraints={{ left: -maxDrag, right: 0 }}
          dragElastic={0.06}
          onDragEnd={onDragEnd}
        >
          {slides.map((slide) => (
            <article key={`${slide.id}-${slide.productId}`} className="promo-slide glass-promo" style={{ "--promo-grad": slide.gradient }}>
              <div className="promo-slide-visual">
                <motion.img
                  src={slide.image}
                  alt={slide.imageAlt}
                  loading="lazy"
                  decoding="async"
                  width={900}
                  height={720}
                  key={slide.image}
                  initial={reduceMotion ? false : { opacity: 0.6 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.35 }}
                />
                <div className="promo-slide-visual-shade" aria-hidden="true" />
              </div>
              <div className="promo-slide-copy">
                <p className="promo-slide-eyebrow">{slide.eyebrow}</p>
                <h3 className="promo-slide-headline">{slide.headline}</h3>
                <p className="promo-slide-desc">{slide.description}</p>
                <Link className="promo-slide-cta" to={`/product/${slide.productId}`}>
                  {slide.cta}
                  <span className="promo-slide-cta-icon" aria-hidden="true">
                    ↗
                  </span>
                </Link>
              </div>
            </article>
          ))}
        </motion.div>
      </div>

      <motion.div
        className="promo-carousel-progress"
        aria-hidden="true"
        style={{ scaleX: progress }}
        initial={false}
        transition={spring}
      />
    </section>
  );
}