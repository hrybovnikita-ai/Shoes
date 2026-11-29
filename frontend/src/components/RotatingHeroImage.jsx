import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { productImageSrc } from "../lib/format";
import "../styles/promo-carousel.css";

const DEFAULT_SRC = "/images/hero-sneaker-1200.webp";
const DEFAULT_ALT = "Featured sneaker product photo";

export default function RotatingHeroImage({ hero, className = "hero-image" }) {
  const reduceMotion = useReducedMotion();
  const src = hero?.image ? productImageSrc(hero.image) : DEFAULT_SRC;
  const alt = hero?.imageAlt || hero?.name || DEFAULT_ALT;

  return (
    <motion.div
      className="rotating-hero-frame"
      style={{ position: "relative", width: "100%", height: "100%", minHeight: "inherit" }}
      layout
    >
      <AnimatePresence mode="wait">
        <motion.img
          key={src}
          className={className}
          src={src}
          alt={alt}
          width={1200}
          height={900}
          fetchPriority="high"
          decoding="async"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0, scale: 1.01 }}
          transition={{ duration: reduceMotion ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      </AnimatePresence>
    </motion.div>
  );
}