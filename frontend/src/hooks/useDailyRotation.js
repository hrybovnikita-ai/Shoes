import { useEffect, useMemo, useState } from "react";
import { shoesAPI } from "../api";
import { heroProductImageSrc } from "../lib/heroImage";

const STORAGE_KEY = "shoes-daily-rotation-v1";

function readCached() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data?.dateKey && data?.rotation) return data;
    return null;
  } catch {
    return null;
  }
}

function writeCached(payload) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

function preloadImages(urls) {
  urls.filter(Boolean).forEach((src) => {
    const img = new Image();
    img.decoding = "async";
    img.src = src;
  });
}

export default function useDailyRotation({ enabled = true } = {}) {
  const [dateKey, setDateKey] = useState(null);
  const [rotation, setRotation] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const cached = readCached();
    const applyCached = () => {
      if (cached?.rotation) {
        setDateKey(cached.dateKey);
        setRotation(cached.rotation);
      }
    };
    const cacheTimer = setTimeout(applyCached, 0);

    (async () => {
      try {
        const data = await shoesAPI.getDailyRotation();
        if (cancelled) return;
        setDateKey(data.dateKey);
        setRotation(data.rotation);
        writeCached({ dateKey: data.dateKey, rotation: data.rotation });
        const urls = [
          heroProductImageSrc(data.rotation?.hero?.image),
          data.rotation?.hero?.image,
          ...(data.rotation?.promoSlides || []).map((s) => s.image),
        ];
        preloadImages(urls);
        setError("");
      } catch (e) {
        if (!cancelled && !cached?.rotation) setError(e.message || "Could not load daily rotation");
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(cacheTimer);
    };
  }, [enabled]);

  const resolveProducts = useMemo(() => {
    return (ids) => {
      if (!rotation?.productsById || !ids?.length) return [];
      return ids.map((id) => rotation.productsById[String(id)]).filter(Boolean);
    };
  }, [rotation]);

  return {
    dateKey,
    rotation,
    error,
    ready: Boolean(rotation),
    resolveProducts,
    hero: rotation?.hero || null,
    promoSlides: rotation?.promoSlides || null,
    featuredIds: rotation?.featuredProductIds || [],
    trendingIds: rotation?.trendingProductIds || [],
  };
}