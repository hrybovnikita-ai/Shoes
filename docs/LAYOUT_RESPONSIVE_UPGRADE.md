# Global responsive layout upgrade

**Date:** 2026-11-30

## Summary

Fluid storefront shell for **FHD → UltraWide** without CSS `zoom` / `transform` page scaling.

### Tokens (`responsive-system.css`)

- `--container-pad`, `--container-max`, `--container-wide` scale by breakpoint (1366 → 3840).
- Product grids: `auto-fill` + `minmax(var(--card-min))` with explicit column floors at 390–1920px.
- Up to **8 columns** on very wide viewports via `--card-min` tuning.

### New stylesheet (`layout-fluid-wide.css`)

- `container-type: inline-size` on `main.container` → recommendation row column caps.
- Header/nav spacing and typography on ≥1280px.
- Equal-height product cards (flex column, aligned Add to Cart).
- Hero / promo carousel / footer / hub pages / admin spacing on large screens.

### Hub pages

- `feature-hub.css`, `community-glass.css`, `returns-hub.css` use `--container-wide`.

### E2E (`e2e/responsive-layouts.mjs`)

- Viewports: **390, 768, 1024, 1366, 1440, 1920, 2560, 3440, 3840**.
- Routes include **Community, Drops, Swap, Returns**.
- Playwright screenshots: home, shop, PDP at mobile → ultrawide.

## Verify locally

```bash
# Frontend unit tests
cd frontend && npm test

# Responsive Playwright (requires dev server on :5173)
cd e2e && npm run responsive

# Backend catalog smoke
cd backend && node --test test/catalog.test.js
```

Screenshots land in `e2e/shots-responsive/` (override with `E2E_SHOTS_DIR`).

## Design preserved

Black + Lime + Electric Purple glassmorphism, dark/light themes, animations (`prefers-reduced-motion` unchanged).