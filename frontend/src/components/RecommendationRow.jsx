import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import ProductCard from "./ProductCard";
import "./recommendation-glass.css";

export default function RecommendationRow({ title, eyebrow, fetcher, excludeId, cardProps }) {
  const { user, getToken } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const token = user ? await getToken() : null;
        const data = await fetcher({ token, excludeId });
        if (active) setItems(data.products || []);
      } catch {
        if (active) setItems([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // Intentionally omit getToken — identity changes every render and retriggers fetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stable user id is enough
  }, [user?.id, fetcher, excludeId]);

  if (!loading && !items.length) return null;

  return (
    <motion.section
      className="reco-row glass-panel"
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.45 }}
    >
      <div className="reco-row-head">
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {loading ? (
        <p className="reco-loading" role="status">
          Personalizing picks…
        </p>
      ) : (
        <div className="product-grid row-grid">
          {items.map((p) => (
            <ProductCard key={p.id} product={{ ...p, fromApi: true }} {...cardProps(p)} />
          ))}
        </div>
      )}
    </motion.section>
  );
}

export function ForYouRow(props) {
  const fetcher = useCallback(({ token }) => shoesAPI.getRecommendationsForYou({ token, limit: 8 }), []);
  return (
    <RecommendationRow title="Recommended for you" eyebrow="CURATED" fetcher={fetcher} {...props} />
  );
}

export function TrendingRow(props) {
  const fetcher = useCallback(() => shoesAPI.getTrendingProducts({limit:8}),[]);
  return <RecommendationRow title="Trending now" eyebrow="COMMUNITY FAVORITES" fetcher={fetcher} {...props} />;
}

export function SimilarRow({ productId, ...props }) {
  const fetcher = useCallback(() => shoesAPI.getSimilarProducts(productId, { limit: 8 }), [productId]);
  return (
    <RecommendationRow
      title="Similar products"
      eyebrow="YOU MAY ALSO LIKE"
      excludeId={productId}
      fetcher={fetcher}
      {...props}
    />
  );
}