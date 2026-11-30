import { LifeBuoy, MessageCircle, Package, Ruler, Shield, Star } from "lucide-react";
import { useNavigate } from "react-router-dom";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { openLiveSupport } from "../support/openLiveSupport";
import "./support-pages.css";

const FAQS = [
  {
    q: "How do I track an order?",
    a: "Open Track Your Order and enter the SH- number from your confirmation email, or sign in and use My Orders.",
  },
  {
    q: "How do I find my size?",
    a: "Use the Size Guide to convert EU, US and UK sizes, or measure your foot length for a recommendation.",
  },
  {
    q: "Can I talk to someone?",
    a: "Yes. Live Support opens a chat with the SHOES team — guests can start a thread without an account.",
  },
  {
    q: "Where are my favorites?",
    a: "Saved sneakers live in My Account → Favorites. Sign in to keep them across devices.",
  },
  {
    q: "Is this a real store?",
    a: "SHOES is a portfolio demo. Checkout is simulated and no real goods are shipped.",
  },
];

export default function HelpCenterPage() {
  const navigate = useNavigate();
  useDocumentMeta({
    title: "Help Center",
    description: "SHOES help: tracking, size guide, live support, favorites and demo-store answers.",
  });

  return (
    <main className="support-page" id="main-content">
      <p className="eyebrow">CUSTOMER SUPPORT</p>
      <h1>Help center</h1>
      <p className="support-lead">
        Quick answers for tracking, fit, and account tools. Need a person? Open live support from here or the
        footer.
      </p>

      <div className="help-shortcuts">
        <a href="/track" onClick={(e) => { e.preventDefault(); navigate("/track"); }}>
          <Package size={18} aria-hidden="true" /> Track order
        </a>
        <a href="/size-guide" onClick={(e) => { e.preventDefault(); navigate("/size-guide"); }}>
          <Ruler size={18} aria-hidden="true" /> Size guide
        </a>
        <button type="button" onClick={openLiveSupport}>
          <MessageCircle size={18} aria-hidden="true" /> Live support
        </button>
        <a href="/account#favorites" onClick={(e) => { e.preventDefault(); navigate("/account#favorites"); }}>
          <Star size={18} aria-hidden="true" /> Favorites
        </a>
        <a href="/about" onClick={(e) => { e.preventDefault(); navigate("/about"); }}>
          <LifeBuoy size={18} aria-hidden="true" /> About SHOES
        </a>
        <a href="/safety" onClick={(e) => { e.preventDefault(); navigate("/safety"); }}>
          <Shield size={18} aria-hidden="true" /> Trust &amp; safety
        </a>
      </div>

      <section className="support-glass" style={{ marginTop: 28 }}>
        <h2 style={{ marginTop: 0 }}>Frequently asked</h2>
        <div className="help-list">
          {FAQS.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: 18 }}>
          Still stuck? Image credits for catalog photos live on the{" "}
          <a href="/image-credits" onClick={(e) => { e.preventDefault(); navigate("/image-credits"); }}>
            image credits
          </a>{" "}
          page.
        </p>
      </section>
    </main>
  );
}
