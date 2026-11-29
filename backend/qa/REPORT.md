# SHOES QA Report

**Generated:** 2026-11-29T17:50:00Z (local)  
**Scope:** Local only — `postgres://…/shoes_test`, API `http://127.0.0.1:5000`, UI `http://localhost:5173` (E2E); no deploy/commit.

## Executive summary

| Category | Status | Notes |
|----------|--------|-------|
| Backend unit + integration (`npm test`) | **PASS** | 82/82 |
| Advanced API matrix | **PASS** | 6 tests |
| DB integrity | **PASS** | 5 tests |
| Security probes (automated) | **PASS** | 6 tests |
| Code coverage (c8) | **PASS** | 83.68% statements — HTML: `qa/coverage/index.html` |
| k6 load (100→500→1000 VUs) | **FAIL latency** | 0% HTTP errors with `SHOES_LOAD_TEST=true`; p95 ≈ 27.7s (threshold 1.2s) |
| Security scan (audit + secrets) | **PARTIAL** | 12 moderate transitive advisories; 0 leaked secrets; ZAP skipped (no Docker / skipped via env) |
| Frontend lint + build | **PASS** | 3 hook warnings; build OK |
| Playwright E2E | **PARTIAL** | 10/19 — guest flows pass; Firebase/Clerk signed-in steps need emulators/keys |

---

## 1. Advanced API testing

**Framework:** Node.js built-in test runner + `fetch` harness (`test/helpers.js`); Supertest for raw body edge cases (`test/helpers-supertest.js`).

**Suites:**

- `test/api-matrix.test.js` — public GETs, cart quote, demo order, promos, notifications CRUD, Clerk-style tokens, admin ACL, fulfillment chain (`processing` → `packed` → `shipped`), cancel after ship → 409, invalid JSON.
- Existing suites cover Stripe webhooks, gifts, promotions, rotation, notifications, tracking, support, etc.

**Result:** `npm test` → **82 pass, 0 fail** (~101s).

### Coverage (c8)

| Metric | Value |
|--------|-------|
| Statements | **83.68%** (8437/10082) |
| Branches | 67.02% |
| Functions | 81% |
| Lines | 83.68% |

Low coverage areas (expected): `routes/admin.js`, `promotions/scheduler.js`, `tracking/shipping.js`, migration scripts.

---

## 2. Backend load testing (k6)

**Script:** `qa/k6/smoke.js` — ramping VUs 100 → 500 → 1000 over ~95s; hits health, products, daily rotation, cart quote, search insights.

### Run A — production-like rate limits (no `SHOES_LOAD_TEST`)

- **HTTP failure rate:** ~72% (mostly **429** from per-IP rate limiters; rotation 0% success at peak).
- **Finding:** Fixed-window limits are correct for abuse prevention but distort single-IP k6 unless load-test mode is enabled locally.

### Run B — `SHOES_LOAD_TEST=true` on API (development only)

| Metric | Value |
|--------|-------|
| Checks passed | **3607/3607 (100%)** |
| `http_req_failed` | **0.00%** |
| Throughput | ~34.3 req/s |
| `http_req_duration` p90 | 21.79s |
| `http_req_duration` p95 | **27.72s** |
| `http_req_duration` p99 | (see k6 log; >> 2.5s threshold) |
| Iterations completed | 331 (968 interrupted at ramp-down) |

**Thresholds:** `shoes_errors < 8%` met; **`http_req_duration` p95 < 1200ms** not met on single-node local Express + remote Neon.

**Bottlenecks (observed):**

- Event-loop saturation under 1000 VUs on one process.
- Large JSON payloads (`/products` full catalog per request).
- Network latency to hosted Postgres when not using local Docker DB.

**Mitigation added (local only):** `SHOES_LOAD_TEST=true` + `NODE_ENV !== production` bypasses rate limits in `lib/rateLimit.js`. **Do not set on production.**

**Install:** k6 v2.4.0 via `winget install GrafanaLabs.k6`.

---

## 3. Automated security testing

### Probe tests (`npm run test:security`)

SQLi-style search, price manipulation ignored server-side, admin ACL, CORS preflight, 401 on sensitive writes, XSS-like review body → 400 (`controllers.js`).

### `qa/security/scan.mjs`

- **`npm audit`:** 12 **moderate** issues (transitive `uuid`, `glob`, `firebase-admin` chain). No critical/high in direct tree. Major bumps (e.g. `firebase-admin@14.5.1`) deferred to avoid breaking Firebase integration without explicit approval.
- **Secret grep:** 0 hits after excluding `test/` fixtures.
- **OWASP ZAP:** Skipped (`SHOES_SKIP_ZAP=1` or Docker unavailable). Re-run with Docker: `npm run qa:security` against `http://127.0.0.1:5000`.

Artifacts: `qa/artifacts/security-*.json`.

### Product fix (access control)

Customer **cancel** after **shipped** fulfillment now returns **409** (`NON_CANCELLABLE_FULFILLMENT` in `db.js`, enforced in `controllers.js` `cancelOrder` / `releaseOrder`). Aligns API with `canCancel` in order payloads.

---

## 4. Database integrity testing (`npm run test:db-integrity`)

- All 15 migrations apply cleanly on isolated `shoes_test` (schema drop + migrate).
- FK count ≥ 10; notifications, rotation, gift card tables present.
- Concurrent demo orders: stock never negative; some orders rejected when stock exhausted.
- Gift card: parallel redemption → only one success.
- Invalid product id: no stock deduction (rollback).
- Daily rotation: deterministic PG row + matching API responses.

---

## 5. Frontend verification

```
npm run lint  → 0 errors, 3 react-hooks warnings (PromotionalSneakerCarousel.jsx)
npm run build → success (Customizer chunk >500kB warning only)
```

---

## 6. E2E (`E2E_BASE_URL=http://localhost:5173`)

**10/19 passed** — guest catalog, promo carousel, cart, checkout, PDF receipt, 404, Firebase login error UX.

**Failures (environment):** Steps after guest checkout require **Firebase Auth emulator** and/or **Clerk** test users (register, favorites, notifications bell, cancel own order, responsive suite timeout). Not product regressions in API tests.

**Note:** `http://shoes.localhost:5173` may fail with `ENOTFOUND` on some Windows DNS setups; use `localhost:5173` or add hosts entry for `shoes.localhost`.

---

## npm scripts

**Repo root** (`package.json`): `test:backend`, `test:api-matrix`, `test:db-integrity`, `test:security`, `test:coverage`, `qa:load`, `qa:load:full`, `qa:security`, `qa:all`, `lint:frontend`, `build:frontend`.

**Backend:** same names under `backend/package.json`.

---

## Remaining issues / follow-ups

1. **k6 latency** on single local Node — scale horizontally or run load against staging with realistic infra; consider caching headers on `/products` for load scenarios only.
2. **npm audit** moderate advisories — plan controlled `firebase-admin` major upgrade.
3. **OWASP ZAP baseline** — run once with Docker for HTML report (authorized local target only).
4. **E2E signed-in flows** — start Firebase emulator + Clerk test instance; or mark steps `skip` in CI without emulators.
5. **Rate limits vs k6** — always use `SHOES_LOAD_TEST=true` on dev API when running `qa:load:full`.
6. **Vite host** — `shoes.localhost` requires resolvable `*.localhost`; Vite currently runs at `http://localhost:5173/`.

---

## Servers (post-QA)

- **Backend:** `http://localhost:5000/api` — restart **without** `SHOES_LOAD_TEST` for normal shopping rate limits.
- **Frontend:** `http://localhost:5173/` (proxy `/api` → :5000).

No git commit, push, or deploy performed.