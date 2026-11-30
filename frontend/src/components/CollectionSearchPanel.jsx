import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Circle,
  Filter,
  Grid2x2,
  Heart,
  LayoutGrid,
  List,
  Shirt,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import SearchBox from "./SearchBox";
import "./collection-search-glass.css";

const CATEGORY_ICONS = {
  All: LayoutGrid,
  Running: Zap,
  Lifestyle: Shirt,
  Basketball: Circle,
  Skateboarding: Activity,
};

const COLOR_HEX = {
  Black: "#141414",
  White: "#f5f5f5",
  Red: "#e53e3e",
  Blue: "#3182ce",
  Green: "#38a169",
  Grey: "#718096",
  Gray: "#718096",
  Beige: "#d6c4a8",
  Brown: "#8b5a2b",
  Pink: "#ed64a6",
  Yellow: "#ecc94b",
  Orange: "#ed8936",
  Purple: "#9b4dff",
  Navy: "#1a365d",
  Silver: "#cbd5e0",
  Gold: "#d4a017",
  Multicolor: "linear-gradient(135deg,#b6ff00,#9b4dff)",
};

function colorSwatchStyle(name) {
  const c = COLOR_HEX[name];
  if (typeof c === "string" && c.startsWith("linear")) return { background: c };
  return { background: c || "#666" };
}

function FilterField({ label, children }) {
  return (
    <label className="collection-field">
      <span className="collection-field-label">{label}</span>
      {children}
    </label>
  );
}

export default function CollectionSearchPanel({
  products,
  search,
  onSearchChange,
  onPickProduct,
  category,
  onCategory,
  favoritesOnly,
  onFavoritesOnly,
  favoritesCount,
  categories,
  size,
  onSize,
  color,
  onColor,
  colors,
  brand,
  onBrand,
  brands,
  gender,
  onGender,
  genders,
  sort,
  onSort,
  sorts,
  priceMin,
  priceMax,
  priceMaxCap,
  onPriceRange,
  inStock,
  onInStock,
  resultCount,
  loading,
  onReset,
  activeChips,
  onRemoveChip,
  viewMode,
  onViewMode,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [stockPulse, setStockPulse] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("search-input")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const categoryItems = useMemo(() => ["All", ...categories.map((c) => c.name)], [categories]);

  const filterBody = (
    <div className="collection-glass-inner">
      <div className="collection-glass-head">
        <span className="collection-glass-title">
          <Filter size={16} aria-hidden="true" /> Filters
        </span>
        <button type="button" className="collection-reset" onClick={onReset}>
          Reset all
        </button>
      </div>
      <motion.div layout className="collection-glass-grid">
        <FilterField label="EU Size">
          <select value={size} onChange={(e) => onSize(e.target.value)} aria-label="EU size">
            <option value="">All sizes</option>
            {Array.from({ length: 11 }, (_, i) => 36 + i).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Brand">
          <select value={brand} onChange={(e) => onBrand(e.target.value)} aria-label="Brand">
            <option value="all">All brands</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Gender">
          <select value={gender} onChange={(e) => onGender(e.target.value)} aria-label="Gender">
            <option value="all">All genders</option>
            {genders.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Sort by">
          <select value={sort} onChange={(e) => onSort(e.target.value)} aria-label="Sort products">
            {Object.entries(sorts).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </FilterField>
      </motion.div>

      <motion.div layout className="collection-colors" aria-label="Color">
        <span className="collection-field-label">Color</span>
        <div className="collection-swatches">
          <button
            type="button"
            className={`collection-swatch${!color ? " is-active" : ""}`}
            onClick={() => onColor("")}
            aria-pressed={!color}
            title="All colors"
          >
            All
          </button>
          {colors.slice(0, 14).map((c) => (
            <button
              key={c}
              type="button"
              className={`collection-swatch dot${color === c ? " is-active" : ""}`}
              style={colorSwatchStyle(c)}
              onClick={() => onColor(color === c ? "" : c)}
              aria-pressed={color === c}
              title={c}
            >
              <span className="sr-only">{c}</span>
            </button>
          ))}
        </div>
      </motion.div>

      <motion.div layout className="collection-price-row">
        <span className="collection-field-label">
          Price · ${priceMin} – ${priceMax}
        </span>
        <div className="collection-range-wrap">
          <input
            type="range"
            min={0}
            max={priceMaxCap}
            step={5}
            value={priceMin}
            onChange={(e) => onPriceRange(Number(e.target.value), priceMax)}
            aria-label="Minimum price"
          />
          <input
            type="range"
            min={0}
            max={priceMaxCap}
            step={5}
            value={priceMax}
            onChange={(e) => onPriceRange(priceMin, Number(e.target.value))}
            aria-label="Maximum price"
          />
        </div>
      </motion.div>

      <motion.div layout className="collection-glass-foot">
        <button
          type="button"
          className={`collection-stock-toggle${inStock ? " on" : ""}`}
          role="switch"
          aria-checked={inStock}
          onClick={() => {
            setStockPulse(true);
            onInStock(!inStock);
            setTimeout(() => setStockPulse(false), 400);
          }}
        >
          <motion.span
            className="collection-stock-knob"
            layout
            animate={stockPulse ? { scale: [1, 1.08, 1] } : { scale: 1 }}
            transition={{ duration: 0.35 }}
          />
          In stock only
        </button>
        <span className="collection-live-count" aria-live="polite">
          {loading ? "Searching…" : (
            <>
              <strong>{resultCount}</strong> products
            </>
          )}
        </span>
      </motion.div>
    </div>
  );

  return (
    <motion.div className="collection-toolbar-premium" layout id="collection-toolbar">
      <div className="collection-search-row">
        <SearchBox
          products={products}
          value={search}
          onChange={onSearchChange}
          onPick={onPickProduct}
          onSubmit={onSearchChange}
          placeholder="Search sneakers, brands, styles…"
        />
        <kbd className="collection-kbd" aria-hidden="true">
          Ctrl K
        </kbd>
        <button type="button" className="collection-drawer-btn" onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen}>
          <Filter size={18} aria-hidden="true" />
          Filters
        </button>
      </div>

      <motion.div layout className="collection-categories" role="group" aria-label="Category">
        {categoryItems.map((item) => {
          const Icon = CATEGORY_ICONS[item] || LayoutGrid;
          const active = category === item && !favoritesOnly;
          return (
            <button
              key={item}
              type="button"
              className={`collection-cat-pill${active ? " active" : ""}`}
              aria-pressed={active}
              onClick={() => onCategory(item)}
            >
              <Icon size={16} aria-hidden="true" strokeWidth={1.8} />
              {item}
            </button>
          );
        })}
        <button
          type="button"
          className={`collection-cat-pill${favoritesOnly ? " active" : ""}`}
          aria-pressed={favoritesOnly}
          onClick={() => onFavoritesOnly(!favoritesOnly)}
        >
          <Heart size={16} aria-hidden="true" strokeWidth={1.8} />
          Favorites ({favoritesCount})
        </button>
      </motion.div>

      <motion.div
        className="collection-glass-panel"
        layout
        layoutId="collection-filter-panel"
        initial={false}
      >
        {filterBody}
      </motion.div>

      {activeChips.length > 0 && (
        <motion.div layout className="collection-chips" aria-label="Active filters">
          {activeChips.map((chip) => (
            <button key={chip.key} type="button" className="collection-chip" onClick={() => onRemoveChip(chip.key)}>
              {chip.label}
              <X size={14} aria-hidden="true" />
            </button>
          ))}
        </motion.div>
      )}

      <motion.div layout className="collection-toolbar-meta">
        <span className="collection-showing muted small">
          {loading ? "Updating results…" : `Showing ${resultCount} sneakers`}
        </span>
        <div className="collection-view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={viewMode === "grid" ? "active" : ""}
            aria-pressed={viewMode === "grid"}
            onClick={() => onViewMode("grid")}
          >
            <Grid2x2 size={18} aria-hidden="true" />
            <span className="sr-only">Grid</span>
          </button>
          <button
            type="button"
            className={viewMode === "list" ? "active" : ""}
            aria-pressed={viewMode === "list"}
            onClick={() => onViewMode("list")}
          >
            <List size={18} aria-hidden="true" />
            <span className="sr-only">List</span>
          </button>
        </div>
      </motion.div>

      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.button
              type="button"
              className="collection-drawer-scrim"
              aria-label="Close filters"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
            />
            <motion.div
              className="collection-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Filters"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
            >
              <div className="collection-drawer-head">
                <strong>Filters</strong>
                <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close">
                  <X size={20} />
                </button>
              </div>
              <div className="collection-glass-panel drawer">{filterBody}</div>
              <button type="button" className="collection-drawer-apply" onClick={() => setDrawerOpen(false)}>
                Show {loading ? "…" : resultCount} results
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </motion.div>
  );
}