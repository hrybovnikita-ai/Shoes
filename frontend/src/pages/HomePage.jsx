import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ProductCard from "../components/ProductCard";
import CollectionSearchPanel from "../components/CollectionSearchPanel";
import { shoesAPI } from "../api";
import { ProductGridSkeleton } from "../components/Skeleton";
import { brandFilters, categories, genders } from "../data/catalog";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { ForYouRow, TrendingRow } from "../components/RecommendationRow";
import PromotionalSneakerCarousel from "../components/PromotionalSneakerCarousel";
import HomeFeatureCards from "../components/HomeFeatureCards";
import RotatingHeroImage from "../components/RotatingHeroImage";
import useDailyRotation from "../hooks/useDailyRotation";
import "../components/recommendation-glass.css";
import "../styles/home-hero.css";

const PAGE_SIZE = 12;

const SORTS = {
  featured: "Featured",
  "price-asc": "Price: Low to High",
  "price-desc": "Price: High to Low",
  rating: "Top Rated",
  newest: "Newest",
  "best-selling": "Best Selling",
};

function CatalogPager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= 0) return null;
  const start = page * pageSize + 1;
  const end = Math.min(total, (page + 1) * pageSize);
  const go = (n) => {
    if (n < 0 || n >= pages || n === page) return;
    onPage(n);
  };
  return (
    <nav className="catalog-pager" aria-label="Catalog pages">
      <p className="catalog-pager-meta">
        Showing {start}–{end} of {total} sneakers
      </p>
      <div className="catalog-pager-row">
        <button type="button" className="pager-btn" disabled={page === 0} onClick={() => go(page - 1)} aria-label="Previous page">
          <span aria-hidden="true">←</span>
        </button>
        {Array.from({ length: pages }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`pager-btn${i === page ? " is-active" : ""}`}
            aria-current={i === page ? "page" : undefined}
            onClick={() => go(i)}
          >
            {i + 1}
          </button>
        ))}
        <button type="button" className="pager-btn" disabled={page >= pages - 1} onClick={() => go(page + 1)} aria-label="Next page">
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </nav>
  );
}

function Row({ title, eyebrow, items, cardProps, action }) {
  if (!items.length) return null;
  return (
    <section className="section">
      <div className="section-heading">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      <div className="product-grid row-grid">
        {items.map((p) => (
          <ProductCard key={p.id} product={p} {...cardProps(p)} />
        ))}
      </div>
    </section>
  );
}

function pickFromCatalog(products, ids) {
  if (!ids?.length) return [];
  const map = new Map(products.map((p) => [p.id, p]));
  return ids.map((id) => map.get(id)).filter(Boolean);
}

export default function HomePage({ catalog, favorites, onFavorite, onOpen, onQuickView, recent }) {
  const navigate = useNavigate();
  const location = useLocation();
  const onHome = location.pathname === "/";
  const daily = useDailyRotation({ enabled: onHome });
  const params = new URLSearchParams(location.search);
  const category = categories.some((c) => c.name === params.get("category")) ? params.get("category") : "All";

  const [search, setSearch] = useState(params.get("q") || "");
  const sort = Object.hasOwn(SORTS, params.get("sort")) ? params.get("sort") : "featured";
  const [brand, setBrand] = useState("all");
  const [gender, setGender] = useState("all");
  const [inStock, setInStock] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [viewMode, setViewMode] = useState("grid");
  const products = catalog.products;
  const priceMaxCap = useMemo(
    () => Math.ceil(Math.max(300, ...products.map((p) => Number(p.price) || 0))),
    [products],
  );
  const [priceMin, setPriceMin] = useState(0);
  const [selectedPriceMax, setSelectedPriceMax] = useState(null);
  const priceMax = Math.min(selectedPriceMax ?? priceMaxCap, priceMaxCap);
  const setPriceMax = (value) => setSelectedPriceMax(value >= priceMaxCap ? null : value);

  useDocumentMeta({
    title: location.pathname === "/shop" ? "Shop Sneakers" : undefined,
    description:
      "Shop premium running, lifestyle and casual sneakers at SHOES. Free shipping on orders over $150. Demo store — no real payments.",
  });

  // Scroll to the section the URL points at.
  useEffect(() => {
    const section = { "/shop": "shop", "/categories": "categories" }[location.pathname] || null;
    const frame = requestAnimationFrame(() => {
      if (section) document.getElementById(section)?.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (location.pathname === "/") window.scrollTo({ top: 0 });
      if (params.get("focus") === "search") document.getElementById("search-input")?.focus();
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  const brands = useMemo(() => {
    const live = [...new Set(products.map((p) => p.brand))].sort();
    return live.length ? live : brandFilters;
  }, [products]);

  const [size,setSize]=useState('');
  const [color,setColor]=useState('');
  const [page,setPage]=useState(0);
  const [trackedCategory, setTrackedCategory] = useState(category);
  if (trackedCategory !== category) {
    setTrackedCategory(category);
    setPage(0);
  }
  const [trackedSort, setTrackedSort] = useState(sort);
  if (trackedSort !== sort) {
    setTrackedSort(sort);
    setPage(0);
  }
  const [retryNonce,setRetryNonce]=useState(0);
  const [results,setResults]=useState({products:[],loading:true,error:'',count:0});
  const applySort = (value) => {
    setPage(0);
    const next = new URLSearchParams(location.search);
    if (!value || value === "featured") next.delete("sort");
    else next.set("sort", value);
    const query = next.toString();
    navigate({ pathname: location.pathname, search: query ? `?${query}` : "" }, { replace: true });
  };
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      setResults(s=>({...s,loading:true,error:''}));
      const priceParams = {};
      if (priceMin > 0) priceParams.minPrice = priceMin;
      if (priceMax < priceMaxCap) priceParams.maxPrice = priceMax;
      try {
        const result=await shoesAPI.search({q:search,category,brand,gender,sort,inStock:String(inStock),...priceParams,...(size?{size}:{}),...(color?{color}:{}),limit:PAGE_SIZE,offset:page*PAGE_SIZE},{signal:controller.signal});
        if(!controller.signal.aborted)setResults({...result,loading:false,error:''});
      }catch(e){if(!controller.signal.aborted)setResults({products:[],loading:false,error:e.message,count:0});}
    },250);
    return()=>{clearTimeout(timer);controller.abort();};
  },[search,category,brand,gender,sort,inStock,priceMin,priceMax,priceMaxCap,size,color,page,retryNonce]);
  const filtered=results.products.filter(p=>!favoritesOnly||favorites.includes(p.id)).map(p=>({...p,fromApi:true}));
  const colors=[...new Set([...products.map(p=>p.color),...results.products.flatMap(p=>p.colors||[])])].filter(Boolean).sort();

  const chooseCategory = (value) => {
    if (value === "All") navigate("/shop");
    else {
      const item = categories.find((c) => c.name === value);
      navigate(item?.path || `/shop?category=${encodeURIComponent(value)}`);
    }
  };

  const clearFilters = () => {
    setSearch("");
    setSize("");
    setColor("");
    setPage(0);
    setBrand("all");
    setGender("all");
    setPriceMin(0);
    setPriceMax(priceMaxCap);
    setInStock(false);
    setFavoritesOnly(false);
    applySort("featured");
    chooseCategory("All");
  };

  const activeChips = useMemo(() => {
    const chips = [];
    if (search.trim()) chips.push({ key: "search", label: `Search: ${search.trim()}` });
    if (category !== "All") chips.push({ key: "category", label: category });
    if (favoritesOnly) chips.push({ key: "favorites", label: "Favorites" });
    if (brand !== "all") chips.push({ key: "brand", label: brand });
    if (gender !== "all") chips.push({ key: "gender", label: gender });
    if (size) chips.push({ key: "size", label: `EU ${size}` });
    if (color) chips.push({ key: "color", label: color });
    if (priceMin > 0 || priceMax < priceMaxCap) chips.push({ key: "price", label: `$${priceMin}–$${priceMax}` });
    if (inStock) chips.push({ key: "inStock", label: "In stock" });
  if (sort !== "featured") chips.push({ key: "sort", label: SORTS[sort] });
    return chips;
  }, [search, category, favoritesOnly, brand, gender, size, color, priceMin, priceMax, priceMaxCap, inStock, sort]);

  const removeChip = (key) => {
    setPage(0);
    switch (key) {
      case "search":
        setSearch("");
        break;
      case "category":
        chooseCategory("All");
        break;
      case "favorites":
        setFavoritesOnly(false);
        break;
      case "brand":
        setBrand("all");
        break;
      case "gender":
        setGender("all");
        break;
      case "size":
        setSize("");
        break;
      case "color":
        setColor("");
        break;
      case "price":
        setPriceMin(0);
        setPriceMax(priceMaxCap);
        break;
      case "inStock":
        setInStock(false);
        break;
      case "sort":
        applySort("featured");
        break;
      default:
        break;
    }
  };

  const cardProps = (p) => ({ favorite: favorites.includes(p.id), onFavorite, onOpen, onQuickView });

  const hasSales = products.some((p) => (p.unitsSold || 0) > 0);
  const bestSellers = hasSales
    ? [...products].filter((p) => p.unitsSold > 0).sort((a, b) => b.unitsSold - a.unitsSold).slice(0, 4)
    : [];
  const fallbackFeatured = [...products].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 4);
  const fallbackTrending = [...products]
    .sort((a, b) => (b.unitsSold || 0) - (a.unitsSold || 0) || (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 4);
  const newArrivals = [...products].sort((a, b) => b.id - a.id).slice(0, 6);

  const rotationFeatured = daily.resolveProducts(daily.featuredIds);
  const rotationTrending = daily.resolveProducts(daily.trendingIds);
  const featured = rotationFeatured.length >= 4 ? rotationFeatured : pickFromCatalog(products, daily.featuredIds).length ? pickFromCatalog(products, daily.featuredIds) : fallbackFeatured;
  const trending = rotationTrending.length >= 4 ? rotationTrending : pickFromCatalog(products, daily.trendingIds).length ? pickFromCatalog(products, daily.trendingIds) : fallbackTrending;

  const heroProduct = daily.hero?.id ? products.find((p) => p.id === daily.hero.id) || daily.hero : null;

  const heroBlurb =
    onHome && daily.hero?.shortIntro
      ? String(daily.hero.shortIntro).split(/(?<=[.!?])\s+/)[0]
      : "Discover premium sneakers, iconic styles and everyday essentials. Your next favorite pair starts here.";
  const recentProducts = recent.map((id) => products.find((p) => p.id === id)).filter(Boolean).slice(0, 4);

  return (
    <main className="container" id="main-content">
      <section className="hero hero--premium" id="home">
        <div className="hero-content">
          <div className="eyebrow">NEW SEASON · {products.length || 6}+ CURATED STYLES</div>
          <h1>
            WALK
            <br />
            YOUR
            <br />
            WAY<span className="accent">.</span>
          </h1>
          <p>{heroBlurb}</p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary"
              onClick={() => (heroProduct ? onOpen(heroProduct) : chooseCategory("All"))}
            >
              {heroProduct?.name ? `SHOP ${heroProduct.name.split(" ").slice(0, 3).join(" ").toUpperCase()} →` : "EXPLORE COLLECTION →"}
            </button>
            <button type="button" className="ghost" onClick={() => navigate("/categories")}>
              Shop by category
            </button>
          </div>
          <div className="hero-stats">
            <span>
              <strong>{String(products.length || 6).padStart(2, "0")}</strong> Curated styles
            </span>
            <span>
              <strong>{categories.length}</strong> Collections
            </span>
            <span>
              <strong>$150</strong> Free shipping from
            </span>
          </div>
        </div>
        {onHome ? (
          <RotatingHeroImage hero={daily.hero} />
        ) : (
          <RotatingHeroImage hero={{ name: "Nike Air Max 270", image: "/images/hero-sneaker-1200.webp" }} />
        )}
      </section>

      {onHome && <PromotionalSneakerCarousel slides={daily.promoSlides} />}

      {location.pathname === "/" && (
        <>
        <ForYouRow cardProps={cardProps} />
        <TrendingRow cardProps={cardProps} />
        </>
      )}

      <HomeFeatureCards />

      <section className="section" id="categories">
        <div className="section-heading">
          <div>
            <div className="eyebrow">FIND YOUR STYLE</div>
            <h2>Shop by Category</h2>
            <p className="muted">The right pair for every moment.</p>
          </div>
          <button type="button" className="text-link" onClick={() => chooseCategory("All")}>
            View all products ↗
          </button>
        </div>
        <div className="category-grid">
          {categories.map((item) => (
            <button type="button" key={item.name} className="category-card" onClick={() => navigate(item.path || `/shop?category=${encodeURIComponent(item.name)}`)}>
              <img src={item.image} alt="" loading="lazy" decoding="async" width="700" height="500" />
              <span className="category-overlay">
                <strong>{item.name}</strong>
                <small>
                  {item.subtitle} · {products.filter((p) => p.category === item.name).length} styles
                </small>
              </span>
              <span className="category-arrow" aria-hidden="true">
                ↗
              </span>
            </button>
          ))}
        </div>
      </section>

      {catalog.loading ? null : (
        <>
          <Row
            title="Featured Sneakers"
            eyebrow={onHome && daily.dateKey ? `DAILY PICK · ${daily.dateKey}` : "TOP RATED"}
            items={featured}
            cardProps={cardProps}
          />
          <Row
            title="Trending Sneakers"
            eyebrow={onHome && daily.dateKey ? "TRENDING TODAY" : "HOT RIGHT NOW"}
            items={trending}
            cardProps={cardProps}
          />
          {bestSellers.length > 0 && (
            <Row title="Best Sellers" eyebrow="MOST ORDERED IN THIS STORE" items={bestSellers} cardProps={cardProps} />
          )}
          <Row title="New Arrivals" eyebrow="LATEST ADDITIONS" items={newArrivals} cardProps={cardProps} />
        </>
      )}

      <section className="promo" aria-label="Promotion">
        <div className="eyebrow">YOUR STYLE. YOUR RULES.</div>
        <h2>
          15% OFF YOUR
          <br />
          FIRST PAIR.
        </h2>
        <p>
          Use code <strong className="code-chip">WELCOME15</strong> at checkout, or <strong className="code-chip">SHOES10</strong> for 10% off.
        </p>
        <button type="button" className="primary" onClick={() => chooseCategory("All")}>
          SHOP THE COLLECTION →
        </button>
      </section>

      <section className="section" id="shop">
        <div className="collection-heading-block">
          <div className="eyebrow">CURATED FOR YOU</div>
          <h2 className="collection-title-one-line">
            {favoritesOnly ? "Your Favorites" : category === "All" ? "Our Collection" : category}
          </h2>
          <p className="muted">Discover your next favorite pair.</p>
        </div>

        <CollectionSearchPanel
          products={products}
          search={search}
          onSearchChange={(value) => {
            setPage(0);
            setSearch(value);
          }}
          onPickProduct={(p) => onOpen(p)}
          category={category}
          onCategory={(item) => {
            setPage(0);
            setFavoritesOnly(false);
            chooseCategory(item);
          }}
          favoritesOnly={favoritesOnly}
          onFavoritesOnly={(on) => {
            setPage(0);
            setFavoritesOnly(on);
          }}
          favoritesCount={favorites.length}
          categories={categories}
          size={size}
          onSize={(v) => {
            setPage(0);
            setSize(v);
          }}
          color={color}
          onColor={(v) => {
            setPage(0);
            setColor(v);
          }}
          colors={colors}
          brand={brand}
          onBrand={(v) => {
            setPage(0);
            setBrand(v);
          }}
          brands={brands}
          gender={gender}
          onGender={(v) => {
            setPage(0);
            setGender(v);
          }}
          genders={genders}
          sort={sort}
          onSort={applySort}
          sorts={SORTS}
          priceMin={priceMin}
          priceMax={priceMax}
          priceMaxCap={priceMaxCap}
          onPriceRange={(min, max) => {
            setPage(0);
            const lo = Math.min(min, max);
            const hi = Math.max(min, max);
            setPriceMin(lo);
            setPriceMax(hi);
          }}
          inStock={inStock}
          onInStock={(v) => {
            setPage(0);
            setInStock(v);
          }}
          resultCount={results.count}
          loading={results.loading}
          onReset={clearFilters}
          activeChips={activeChips}
          onRemoveChip={removeChip}
          viewMode={viewMode}
          onViewMode={setViewMode}
        />

        {catalog.offline && (
          <p className="notice" role="status">
            Live inventory is unavailable right now — showing the catalog without stock levels.{" "}
            <button type="button" className="text-link" onClick={catalog.refresh}>
              Retry
            </button>
          </p>
        )}

        {results.loading ? (
          <ProductGridSkeleton count={6} />
        ) : results.error ? (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              !
            </div>
            <h3>Search is temporarily unavailable</h3>
            <p className="muted" role="alert">
              {results.error}
            </p>
            <button type="button" className="primary" onClick={() => setRetryNonce((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : filtered.length ? (
          <div className={`product-grid ${viewMode === "list" ? "list-view" : ""}`} id="catalog-grid">
            {filtered.map((p) => (
              <ProductCard key={p.id} product={p} {...cardProps(p)} />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              {favoritesOnly ? "♡" : "⌕"}
            </div>
            <h3>{favoritesOnly ? "No favorites yet" : "No products match your filters"}</h3>
            <p className="muted">{favoritesOnly ? "Tap the star on any sneaker to save it." : "Try a different search or clear the filters."}</p>
            <button type="button" className="primary" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}
        <CatalogPager
          page={page}
          pageSize={PAGE_SIZE}
          total={favoritesOnly ? filtered.length : results.count}
          onPage={(next) => {
            setPage(next);
            document.getElementById("catalog-grid")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
      </section>

      {recentProducts.length > 0 && (
        <Row title="Recently Viewed" eyebrow="PICK UP WHERE YOU LEFT OFF" items={recentProducts} cardProps={cardProps} />
      )}
    </main>
  );
}
