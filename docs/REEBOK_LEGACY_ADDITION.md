# Reebok Classic Leather Legacy — Catalog Addition

**Date:** 2026-11-30  
**Catalog IDs:** 79–82 (82 total demo SKUs)  
**Migration:** `020_reebok_legacy_four.sql` (applied on Neon)

## Products

| ID | Name | Official style | Colorway |
|----|------|----------------|----------|
| 79 | Classic Leather Legacy "Dynamic Blue Red" | **FY7429** | Dynamic Blue / Horizon Blue / Instinct Red |
| 80 | Classic Leather Legacy AZ "Triple Black" | **H68650** | Core Black (triple black) |
| 81 | Classic Leather Legacy "White Orange Flare" | **FY7435** | White / Orange Flare / Digital Glow |
| 82 | Classic Leather Legacy AZ "Grey Black Gold" | **G55277** | Sepia / Stucco / Solar Gold |

- **Brand:** Reebok · **Category:** Lifestyle · **Badge:** NEW (New Arrivals sort by id)
- **Sizes:** EU 36–46 (full run) · **Stock:** 19–22 units each

## Imagery

- Source: user-provided reference photos → `frontend/public/images/product-sources/*.png`
- Local mapping in `backend/data/localProductPhotos.js`
- WebP: 1200 / 800 / 400 / hero per slug under `frontend/public/images/products/`
- **Rights:** demo storefront reference imagery; not affiliated with Reebok Inc.

## Code / DB

- `backend/data/catalog.js`, `productCopy.js`
- `npm run migrate` + `npm run seed` (existing rows preserved)
- Tests updated: catalog **82** products, `api.test.js` listing count

## Verify

```text
GET /api/products/79 … /82
GET /api/search?q=legacy&brand=Reebok&category=Lifestyle
http://localhost:5173/product/79 … /82
```

Frontend: **17/17** tests pass · Backend: `catalog.test.js` pass · Full `npm test` needs Docker Postgres for integration suites.

No existing products removed. No GitHub push.