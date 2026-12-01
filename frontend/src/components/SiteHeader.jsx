import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import NotificationBell from "./NotificationBell";
import PrimaryNavLinks from "./PrimaryNavLinks";
import { navItemActive } from "./navPrimary";

function Avatar({ user, size = 34 }) {
  const label = (user.displayName || user.email || "U").charAt(0).toUpperCase();
  return user.photoURL ? (
    <img className="user-avatar" src={user.photoURL} alt="" width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="user-avatar user-initial" aria-hidden="true">
      {label}
    </span>
  );
}

function AccountMenu({ user, go, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const item = (label, to) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false);
        go(to);
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="account-menu" ref={ref}>
      <button
        type="button"
        className="account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="account-menu"
      >
        <Avatar user={user} />
        <span className="user-name">{user.displayName || user.email || "Account"}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="account-dropdown" role="menu">
          <div className="account-dropdown-head">
            <strong>{user.displayName || "SHOES Member"}</strong>
            <small>{user.email}</small>
          </div>
          {item("Notifications", "/notifications")}
          {item("My Account", "/account")}
          {item("My Orders", "/account#orders")}
          {item("My Favorites", "/account#favorites")}
          {item("Security", "/account#security")}
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            Log Out
          </button>
        </div>
      )}
    </div>
  );
}

export default function SiteHeader({ go, path, cartCount, favoritesCount, onOpenCart, theme, onToggleTheme, onLogout }) {
  const { user, ready } = useAuth();
  const { pathname } = useLocation();
  const activePath = pathname || path;
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1025px)");
    const onChange = () => {
      if (mq.matches) setMobileMenu(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    // Close drawer on browser back/forward or programmatic route changes outside `nav()`.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync UI overlay with router location
    setMobileMenu(false);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.navOpen = mobileMenu ? "true" : "";
    return () => {
      delete document.documentElement.dataset.navOpen;
    };
  }, [mobileMenu]);

  useEffect(() => {
    if (!mobileMenu) return undefined;
    const esc = (e) => e.key === "Escape" && setMobileMenu(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", esc);
    };
  }, [mobileMenu]);

  const nav = (to) => {
    setMobileMenu(false);
    go(to);
  };

  const link = (label, to) => {
    const active = navItemActive(activePath, to);
    return (
      <a
        href={to}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          e.preventDefault();
          nav(to);
        }}
      >
        {label}
      </a>
    );
  };

  return (
    <>
      <AnimatePresence>
        {mobileMenu && (
          <motion.button
            type="button"
            className="nav-scrim"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenu(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          />
        )}
      </AnimatePresence>
      <div className="announcement" role="status" aria-live="polite">
        <span className="announcement__inner">
          <span className="announcement__msg">FREE SHIPPING ON ORDERS OVER $150</span>
          <span className="announcement__sep" aria-hidden="true">
            ✦
          </span>
          <span className="announcement__msg">NEW COLLECTION AVAILABLE NOW</span>
        </span>
      </div>
      <header className={`header${mobileMenu ? " header--menu-open" : ""}`}>
        <nav className="nav container" aria-label="Main">
          <a
            className="logo"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              nav("/");
            }}
          >
            SHOES<span>.</span>
          </a>

          <motion.div
            className={`nav-links${mobileMenu ? " open" : ""}`}
            id="main-menu"
            role={mobileMenu ? "dialog" : undefined}
            aria-modal={mobileMenu ? true : undefined}
            aria-label={mobileMenu ? "Site menu" : undefined}
            initial={mobileMenu ? { opacity: 0, y: -14 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 34, mass: 0.8 }}
          >
            {mobileMenu && (
              <div className="mobile-menu-head">
                <span className="mobile-menu-title">Menu</span>
                <button
                  type="button"
                  className="mobile-menu-close"
                  aria-label="Close menu"
                  onClick={() => setMobileMenu(false)}
                >
                  ✕
                </button>
              </div>
            )}
            <PrimaryNavLinks go={nav} />
            {mobileMenu && (
              <div className="mobile-only-links">
                {user ? (
                  <>
                    {link("My Account", "/account")}
                    {link("My Orders", "/account#orders")}
                    <button type="button" className="account-btn" onClick={() => { setMobileMenu(false); onLogout(); }}>
                      Log Out
                    </button>
                  </>
                ) : (
                  <>
                    {link("Sign In", "/login")}
                    {link("Sign Up", "/register")}
                  </>
                )}
                <button type="button" className="theme-toggle" onClick={onToggleTheme}>
                  {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
                </button>
              </div>
            )}
          </motion.div>

          <div className="nav-actions">
            {user ? <NotificationBell /> : null}
            <button type="button" className="icon-btn search-trigger" onClick={() => nav("/shop?focus=search")} aria-label="Search">
              ⌕ <span>Search</span>
            </button>
            <button type="button" className="icon-btn" onClick={() => nav("/account#favorites")} aria-label={`Favorites (${favoritesCount})`}>
              ♡ <span>{favoritesCount}</span>
            </button>
            <button type="button" className="icon-btn" onClick={onOpenCart} aria-label={`Open cart (${cartCount} items)`} data-testid="open-cart">
              🛒 <span>{cartCount}</span>
            </button>

            {!ready ? (
              <span className="account-btn" role="status">
                …
              </span>
            ) : user ? (
              <AccountMenu user={user} go={nav} onLogout={onLogout} />
            ) : (
              <div className="header-auth desktop-only">
                <button type="button" className="header-auth-btn header-auth-signin" onClick={() => nav("/login")}>
                  Sign In
                </button>
                <button type="button" className="header-auth-btn header-auth-signup" onClick={() => nav("/register")}>
                  Sign Up
                </button>
              </div>
            )}

            <button type="button" className="theme-toggle desktop-only" onClick={onToggleTheme} aria-label="Toggle color theme">
              {theme === "dark" ? "☀ Light" : "☾ Dark"}
            </button>
            <button
              type="button"
              className="menu-btn"
              onClick={() => setMobileMenu((m) => !m)}
              aria-label={mobileMenu ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenu}
              aria-controls="main-menu"
            >
              {mobileMenu ? "✕" : "☰"}
            </button>
          </div>
        </nav>
      </header>
    </>
  );
}
