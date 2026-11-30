import { AnimatePresence, motion } from "framer-motion";
import { Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { shoesAPI } from "../api";
import { cents } from "../lib/format";
import { toCents } from "../lib/pricing";
import { searchHeaders } from "../lib/searchDevice";
import ProductImage from "./ProductImage";
import "./search-glass.css";

// Advanced Search 2.0 — instant suggest, recent/popular chips, glass dropdown.
export default function SearchBox({
  value,
  onChange,
  onSubmit,
  onPick,
  id = "search-input",
  placeholder = "Search sneakers…",
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const q = value.trim();
  const qLower = q.toLowerCase();

  const [suggestions, setSuggestions] = useState([]);
  const [queryHints, setQueryHints] = useState([]);
  const [popular, setPopular] = useState([]);
  const [recent, setRecent] = useState([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let cancelled = false;
    shoesAPI
      .searchInsights({ headers: searchHeaders() })
      .then((data) => {
        if (cancelled) return;
        setPopular(data.popular || []);
        setRecent(data.recent || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (!qLower) {
        setSuggestions([]);
        setQueryHints([]);
        setStatus("");
        return;
      }
      setStatus("Searching…");
      try {
        const r = await shoesAPI.searchSuggest(
          { q, limit: 8 },
          { signal: controller.signal, headers: searchHeaders() }
        );
        if (controller.signal.aborted) return;
        setSuggestions(r.products || []);
        setQueryHints(r.suggestions || []);
        setStatus(r.products?.length ? "" : "No matching products");
      } catch (e) {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setStatus(e.message);
        }
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [qLower, q]);

  function recordQuery(term) {
    const text = String(term || "").trim();
    if (!text) return;
    shoesAPI.recordSearch(text, { headers: searchHeaders() }).catch(() => {});
    setRecent((prev) => [text.toLowerCase(), ...prev.filter((x) => x !== text.toLowerCase())].slice(0, 8));
  }

  function pickProduct(p) {
    recordQuery(q || p.name);
    onPick(p);
    setOpen(false);
  }

  function applyQuery(term) {
    onChange(term);
    setOpen(true);
    setActive(-1);
  }

  function commitSearch(term) {
    const text = String(term || value).trim();
    if (!text) return;
    recordQuery(text);
    onSubmit?.(text);
    setOpen(false);
  }

  const highlight = (name) => {
    const at = name.toLowerCase().indexOf(qLower);
    return at < 0 ? (
      name
    ) : (
      <>
        {name.slice(0, at)}
        <mark>{name.slice(at, at + qLower.length)}</mark>
        {name.slice(at + qLower.length)}
      </>
    );
  };

  const showDropdown = open && (qLower ? suggestions.length > 0 || queryHints.length > 0 : recent.length > 0 || popular.length > 0);

  return (
    <div className="search-wrap search-wrap-v2">
      <label className="search-box">
        <Search size={18} aria-hidden="true" strokeWidth={1.8} className="search-box-icon" />
        <span className="sr-only">Search products</span>
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showDropdown && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 140)}
          onKeyDown={(e) => {
            const total = qLower ? suggestions.length : 0;
            if (e.key === "ArrowDown" && total) {
              e.preventDefault();
              setActive((a) => Math.min(total - 1, a + 1));
            } else if (e.key === "ArrowUp" && total) {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (qLower && suggestions[active]) pickProduct(suggestions[active]);
              else commitSearch(value);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
      </label>
      {open && status && (
        <p className="commerce-availability" role="status">
          {status}
        </p>
      )}
      <AnimatePresence>
        {showDropdown && (
          <motion.div
            className="search-panel-glass"
            id={listId}
            role="listbox"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {!qLower && (
              <>
                {recent.length > 0 && (
                  <div className="search-chip-row" aria-label="Recent searches">
                    {recent.map((term) => (
                      <button key={`r-${term}`} type="button" className="search-chip" onMouseDown={() => applyQuery(term)}>
                        {term}
                      </button>
                    ))}
                  </div>
                )}
                <div className="search-chip-row" aria-label="Popular searches">
                  {popular.map((item) => (
                    <button
                      key={`p-${item.query}`}
                      type="button"
                      className="search-chip"
                      onMouseDown={() => applyQuery(item.query)}
                    >
                      {item.query}
                      {item.hits ? ` · ${item.hits}` : ""}
                    </button>
                  ))}
                </div>
              </>
            )}
            {qLower && queryHints.length > 0 && (
              <div className="search-chip-row" aria-label="Suggestions">
                {queryHints.map((hint) => (
                  <button
                    key={`${hint.kind}-${hint.query}`}
                    type="button"
                    className="search-chip"
                    onMouseDown={() => applyQuery(hint.query)}
                  >
                    <span className="search-suggest-kind">{hint.kind}</span> {hint.query}
                  </button>
                ))}
              </div>
            )}
            {qLower && (
              <ul className="search-suggestions search-suggestions-v2">
                {suggestions.map((p, i) => (
                  <motion.li
                    key={p.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? "active" : ""}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickProduct(p);
                    }}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.03 }}
                  >
                    <ProductImage src={p.image} alt="" width={48} height={48} />
                    <span>
                      <strong>{highlight(p.name)}</strong>
                      <small>
                        {p.brand} · {p.category}
                      </small>
                    </span>
                    <em className="search-suggest-price">{cents(toCents(p.price))}</em>
                  </motion.li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}