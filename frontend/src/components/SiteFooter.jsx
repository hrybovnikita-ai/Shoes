import { LifeBuoy, MessageCircle, Package, Ruler, Star } from "lucide-react";
import { categories } from "../data/catalog";
import FooterSocial from "./FooterSocial";
import { openLiveSupport } from "../support/openLiveSupport";
import "./SiteFooter.css";

const EXPLORE = [
  { label: "Home", to: "/" },
  { label: "Shop All", to: "/shop" },
  { label: "Categories", to: "/categories" },
  { label: "About Us", to: "/about" },
  { label: "My Account", to: "/account" },
];

const COLLECTIONS = [
  ...categories.map((c) => ({ label: c.name, to: c.path })),
  { label: "New Arrivals", to: "/shop?sort=newest" },
];

const SUPPORT = [
  { label: "Track Your Order", to: "/track", Icon: Package },
  { label: "My Favorites", to: "/account#favorites", Icon: Star },
  { label: "Size Guide", to: "/size-guide", Icon: Ruler },
  { label: "Live Support", action: "support", Icon: MessageCircle },
  { label: "Help Center", to: "/help", Icon: LifeBuoy },
];

export default function SiteFooter({ go }) {
  const follow = (to) => (e) => {
    e.preventDefault();
    go(to);
  };

  return (
    <footer className="footer site-footer" data-testid="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand">
            <a className="logo" href="/" onClick={follow("/")}>
              SHOES<span>.</span>
            </a>
            <p className="footer-brand-desc">
              Premium footwear. Modern lifestyle.
              <br />
              Find your next favorite pair.
            </p>
            <FooterSocial />
            <p className="footer-tagline">Designed for your next step.</p>
            <p className="muted small footer-disclaimer">
              SHOES is a portfolio demo store. No real goods are shipped.
            </p>
          </div>

          <nav className="footer-col" aria-label="Explore">
            <h4>Explore</h4>
            {EXPLORE.map(({ label, to }) => (
              <a key={to} href={to} onClick={follow(to)}>
                {label}
              </a>
            ))}
          </nav>

          <nav className="footer-col" aria-label="Collections">
            <h4>Collections</h4>
            {COLLECTIONS.map(({ label, to }) => (
              <a key={to} href={to} onClick={follow(to)}>
                {label}
              </a>
            ))}
          </nav>

          <nav className="footer-col footer-col--support" aria-label="Customer Support">
            <h4>Customer Support</h4>
            {SUPPORT.map(({ label, to, action, Icon }) =>
              action === "support" ? (
                <button
                  key={label}
                  type="button"
                  className="footer-support-link"
                  onClick={openLiveSupport}
                >
                  <Icon size={16} strokeWidth={2} aria-hidden="true" />
                  {label}
                </button>
              ) : (
                <a key={to} href={to} className="footer-support-link" onClick={follow(to)}>
                  <Icon size={16} strokeWidth={2} aria-hidden="true" />
                  {label}
                </a>
              ),
            )}
          </nav>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} SHOES. All rights reserved.</span>
          <span className="footer-bottom-mark">Designed for the next step.</span>
        </div>
      </div>
    </footer>
  );
}
