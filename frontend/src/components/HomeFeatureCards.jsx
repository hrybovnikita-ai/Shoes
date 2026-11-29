import { motion, useReducedMotion } from "framer-motion";
import "../styles/home-features.css";

function IconDelivery() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path d="M3 7h11v9H3z" strokeLinejoin="round" />
      <path d="M14 10h4l3 3v3h-7v-6z" strokeLinejoin="round" />
      <circle cx="7.5" cy="18" r="1.75" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="18" r="1.75" fill="currentColor" stroke="none" />
      <path d="M3 7l2.5-3h7.5" strokeLinecap="round" />
    </svg>
  );
}

function IconVerified() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" strokeLinejoin="round" />
      <path d="M8.5 12l2.2 2.2L15.5 9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconPayment() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M3 10h18" />
      <path d="M7 15h4" strokeLinecap="round" />
      <path d="M16 3v3M20 5l-4 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconExchange() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path d="M7 7H4v4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17 17h3v-4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 11a7 7 0 0112-2l2 2M19 13a7 7 0 01-12 2l-2-2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const FEATURES = [
  {
    id: "delivery",
    title: "Fast Delivery",
    description: "Quick shipping on selected orders.",
    Icon: IconDelivery,
  },
  {
    id: "quality",
    title: "Verified Quality",
    description: "Carefully selected premium sneakers.",
    Icon: IconVerified,
  },
  {
    id: "payment",
    title: "Safe Payment",
    description: "Protected checkout with demo-safe flow.",
    Icon: IconPayment,
  },
  {
    id: "exchanges",
    title: "Easy Exchanges",
    description: "Simple returns and exchange process.",
    Icon: IconExchange,
  },
];

export default function HomeFeatureCards() {
  const reduceMotion = useReducedMotion();

  return (
    <section className="home-features" id="features" aria-label="Store highlights">
      <ul className="home-features-grid">
        {FEATURES.map((item, i) => {
          const { Icon } = item;
          const Card = reduceMotion ? "li" : motion.li;
          const motionProps = reduceMotion
            ? {}
            : {
                initial: { opacity: 0, y: 14 },
                whileInView: { opacity: 1, y: 0 },
                viewport: { once: true, margin: "-40px" },
                transition: { delay: i * 0.06, type: "spring", stiffness: 420, damping: 32 },
                whileHover: { y: -4, transition: { duration: 0.22 } },
              };

          return (
            <Card key={item.id} className="home-feature-card" {...motionProps}>
              <div className="home-feature-icon" aria-hidden="true">
                <Icon />
              </div>
              <div className="home-feature-copy">
                <h3 className="home-feature-title">{item.title}</h3>
                <p className="home-feature-desc">{item.description}</p>
              </div>
            </Card>
          );
        })}
      </ul>
    </section>
  );
}