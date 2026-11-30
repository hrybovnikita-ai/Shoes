import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useLocation } from "react-router-dom";
import { PRIMARY_NAV, navItemActive } from "./navPrimary";

const INDICATOR_EASE = [0.4, 0, 0.2, 1];

function useDesktopNavPill() {
  const [enabled, setEnabled] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1025px)").matches : true,
  );
  useLayoutEffect(() => {
    const mq = window.matchMedia("(min-width: 1025px)");
    const onChange = () => setEnabled(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return enabled;
}

export default function PrimaryNavLinks({ go }) {
  const { pathname } = useLocation();
  const showNavPill = useDesktopNavPill();
  const reduceMotion = useReducedMotion();
  const containerRef = useRef(null);
  const linkRefs = useRef({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, visible: false });

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container || !showNavPill) {
      setIndicator((s) => ({ ...s, visible: false }));
      return;
    }
    const active = PRIMARY_NAV.find(({ to }) => navItemActive(pathname, to));
    const el = active ? linkRefs.current[active.to] : null;
    if (!el) {
      setIndicator((s) => ({ ...s, visible: false }));
      return;
    }
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    setIndicator({
      left: eRect.left - cRect.left,
      width: eRect.width,
      visible: true,
    });
  }, [pathname, showNavPill]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container) return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  const transition = reduceMotion
    ? { duration: 0 }
    : { left: { duration: 0.22, ease: INDICATOR_EASE }, width: { duration: 0.22, ease: INDICATOR_EASE } };

  return (
    <div className="nav-primary-links" ref={containerRef} role="presentation">
      {showNavPill && indicator.visible && (
        <motion.span
          data-testid="nav-active-indicator"
          className="nav-primary-indicator nav-primary-indicator--slider"
          aria-hidden="true"
          initial={false}
          animate={{ left: indicator.left, width: indicator.width }}
          transition={transition}
        />
      )}
      {PRIMARY_NAV.map(({ label, to }) => {
        const active = navItemActive(pathname, to);
        return (
          <a
            key={to}
            ref={(node) => {
              linkRefs.current[to] = node;
            }}
            href={to}
            className={`nav-primary-item${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              go(to);
            }}
          >
            <span className="nav-primary-label">{label}</span>
          </a>
        );
      })}
    </div>
  );
}