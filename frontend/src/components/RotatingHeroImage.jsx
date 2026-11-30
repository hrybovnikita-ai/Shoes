import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { heroProductImageSrc } from "../lib/heroImage";
import { productImageSrc } from "../lib/format";

const DEFAULT_SRC = "/images/products/hero-sneaker-1200-hero.webp";
const DEFAULT_FALLBACK = "/images/hero-sneaker-1200.webp";
const DEFAULT_ALT = "Featured sneaker product photo";

export default function RotatingHeroImage({ hero }) {
  const reduceMotion = useReducedMotion();
  const catalogSrc = hero?.image ? productImageSrc(hero.image) : DEFAULT_FALLBACK;
  const src = hero?.image ? heroProductImageSrc(hero.image) : DEFAULT_SRC;
  const alt = hero?.imageAlt || hero?.name || DEFAULT_ALT;
  const floatAnim = reduceMotion
    ? {}
    : {
        animate: { y: [0, -14, 0] },
        transition: { duration: 5.2, ease: "easeInOut", repeat: Infinity },
      };

  const slideAnim = reduceMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, scale: 0.94, y: 12 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 1.02, y: -8 },
        transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
      };

  return (
    <div className="hero-visual" data-testid="hero-visual">
      <div className="hero-visual__glow" aria-hidden="true" />
      <div className="hero-visual__ring hero-visual__ring--outer" aria-hidden="true" />
      <div className="hero-visual__ring hero-visual__ring--inner" aria-hidden="true" />
      <div className="hero-visual__glass" aria-hidden="true" />

      <div className="hero-visual__stage">
        <motion.div className="hero-visual__float" {...floatAnim}>
          <AnimatePresence mode="wait">
            <motion.img
              key={src}
              className="hero-visual__shoe"
              src={src}
              sizes="(max-width: 768px) 88vw, min(52vw, 640px)"
              alt={alt}
              width={1200}
              height={900}
              fetchPriority="high"
              decoding="async"
              onError={(e) => {
                if (e.currentTarget.dataset.fallbackApplied) return;
                e.currentTarget.dataset.fallbackApplied = "1";
                e.currentTarget.removeAttribute("srcset");
                e.currentTarget.src = catalogSrc;
              }}
              {...slideAnim}
            />
          </AnimatePresence>
        </motion.div>
        <div className="hero-visual__shadow" aria-hidden="true" />
      </div>

      {hero?.name ? (
        <p className="hero-visual__badge">
          <span className="hero-visual__badge-dot" aria-hidden="true" />
          Featured · {hero.name}
        </p>
      ) : (
        <p className="hero-visual__badge">
          <span className="hero-visual__badge-dot" aria-hidden="true" />
          Premium collection
        </p>
      )}
    </div>
  );
}