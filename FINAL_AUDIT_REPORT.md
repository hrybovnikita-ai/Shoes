# SHOES final production audit — 2026-12-01

Executed on the working tree at `C:\Users\Никита\Desktop\Shoes` (the `D:\Users\…\Shoes` path does not exist on this machine). Isolated API tests used local Postgres `shoes_test` on `127.0.0.1:55433`. Demo checkout E2E used an isolated API on port 5001, not the Neon production database.

## Local URLs (verified)

| Service | URL | Status |
| --- | --- | --- |
| Frontend (existing Vite) | http://127.0.0.1:5173/ | 200 |
| Backend (existing, Neon) | http://127.0.0.1:5000/api | healthy |
| Isolated E2E storefront | http://127.0.0.1:5175/ | used for checkout E2E |
| Isolated E2E API | http://127.0.0.1:5001/api | healthy, `shoes_test` |
| Firebase Auth emulator | http://127.0.0.1:9099 | ready |

`http://shoes.localhost:5173/` does **not** resolve on this Windows host.

## Test totals (actually executed)

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend `npm test` (`test/*.test.js`) | 101 | 0 | 0 |
| Frontend `npm test` (`test/*.test.mjs`) | 20 | 0 | 0 |
| Playwright E2E `e2e/run-e2e.mjs` | 19 | 0 | 0 |
| **Total** | **140** | **0** | **0** |

Additional non-test checks:

| Check | Result |
| --- | --- |
| Backend syntax (`npm run check`) | PASS — 158 files |
| Frontend ESLint | PASS — 0 errors |
| Frontend production build (`vite build`) | PASS (1.24s; chunk-size warning on customizer) |
| Secret scanner (`qa:security`, ZAP skipped) | PASS — 0 secrets |
| npm audit (backend) | 0 critical / 0 high / 8–12 moderate (firebase-admin / c8 transitive) |

## API status codes (executed)

### Production-connected local API (`127.0.0.1:5000`)

| Method | Path | Status |
| --- | --- | --- |
| GET | `/api/health` | 200, `database: ok`, `pendingMigrations: 0` |
| GET | `/api/config` | 200 (`demoCheckout: true`, `stripeCheckout: false`, Clerk + Firebase on) |
| GET | `/api/products` | 200 |
| GET | `/api/products/1` | 200 (stock 0 on this database) |
| GET | `/api/products/99999` | 404 |
| GET | `/api/products/abc` | 404 |
| GET | `/api/catalog/daily-rotation` | 200 |
| GET | `/api/me`, `/api/me/favorites`, `/api/me/orders`, `/api/admin/me` | 401 |
| POST | `/api/cart/quote` (product 1, size 42) | 409 (out of stock on Neon) |
| POST | `/api/orders` (empty / incomplete) | 400 |
| GET | `/api/nope` | 404 |

No unexpected HTTP 500s on this probe.

### Isolated test API (`127.0.0.1:5001`, `shoes_test`)

| Check | Result |
| --- | --- |
| POST `/api/cart/quote` SHOES10 | 200 |
| POST `/api/orders` demo + extra `cardNumber`/`cvc` | **201**, `paymentStatus: demo`, PAN **not** echoed |
| Inventory after demo order (product 4) | 18 → 17 |
| POST `/api/orders` invalid customer/items | 400 |
| POST `/api/orders` `paymentMethod: stripe` without keys | 503 (“Use the demo checkout”) |

Backend unit/API tests also cover 2xx success, 4xx validation/auth/stock, Stripe webhook 400 on live events, and 201 demo orders.

## Database and authentication

- **Neon (local process on :5000):** connected, 0 pending migrations, 82 catalog products.
- **Isolated Postgres `shoes_test`:** 20 migrations apply cleanly; checksum + legacy-upgrade tests pass.
- **Auth:** production config reports `firebaseAuth: true`, `clerkAuth: true`. Isolated E2E API used Firebase Auth emulator only (`clerkAuth: false`). Protected routes return 401 without a token. Clerk authorized parties include HTTPS production origins; localhost parties are stripped in `NODE_ENV=production`.
- **CORS:** production origins `https://shoes-red-alpha.vercel.app` and `https://shoes.is-a.dev` plus local Vite ports; untrusted origins get no ACAO.

## Demo payment

| Scenario | Result |
| --- | --- |
| Visa `4242…4242` | Accepted by `validateDemoCard`; E2E guest checkout created a demo order |
| Mastercard `5555…4444` | Accepted by unit tests |
| Decline `4000…0002` | E2E: alert shown, stayed on `/checkout/payment`, no order |
| Apple Pay (simulated) | E2E signed-in order used demo wallet; status labelled demo |
| Google Pay (simulated) | Covered by the same demo `paymentMethod` path + wallet UI |
| Duplicate submit | Payment page `submitting` ref + `phase !== "idle"` |
| PAN / CVV | Never sent to API; extra body fields ignored; logger redacts `card`/`cvc`/`cvv`/`pan` |
| Live Stripe | `sk_live_` refused even if `STRIPE_LIVE_MODE_APPROVED=true`; live webhooks 400 |
| Receipt | E2E downloaded a real PDF (`%PDF-`) |
| Email | Isolated API had `RESEND_API_KEY` unset; no live mail sent from E2E |

Checkout and payment pages are labelled **Demo**. No real wallet charges.

## Security

- `firebase-admin@13.10.0` kept on purpose: `firebase-admin@14.5.1` fails `require('firebase-admin/auth')` under `--no-experimental-require-module` (Vercel function loader crash / missing CORS).
- Helmet, rate limiting, SQL-probe rejection, XSS review handling, admin isolation, and webhook signature tests passed as part of the 101 backend tests.
- Live Stripe keys and live webhook events are always refused.
- Secret grep of the repo: **0** matches. `.env` remains gitignored.
- **OWASP ZAP:** not executed this cycle (`qa:security` reported Docker unavailable in that process even though Docker CLI works interactively).
- **k6 load test:** not re-run this cycle (previous audit: 0 HTTP failures with `SHOES_LOAD_TEST=true`, p95 over threshold on a single local Node + remote DB).

## Production build

`frontend` `vite build` succeeded. Customizer chunk is >500 kB (warning only). Backend is Node, no compile step.

## Fixes and improvements in this release

- Reverted `firebase-admin` 14 → 13.10.0 so Vercel/CommonJS loaders do not crash.
- Live Stripe keys and live webhook events are unconditionally refused.
- Logger redacts `cvc`/`pan` and truncates deep objects.
- Demo card validator (Visa / Mastercard / decline) with unit tests; payment UI labelled DEMO; Apple/Google/card wallets; duplicate-submit guard; `autocomplete=off` on demo fields.
- Product cards no longer show “Sold out”; stock pills stay on the product page, not cards.
- Abort-safe data loading on community/drops/swap/returns/safety/admin panels.
- Home price filter no longer clamps incorrectly when the catalog max changes.
- Redis connections closed after tests (no hang).
- Migration tests updated from 16 → **20** files.
- E2E covers decline cards, Apple Pay simulation, and viewports 375–3840.
- GitHub Actions workflow added at `.github/workflows/ci.yml`.
- Vite default open URL is `http://127.0.0.1:5173/` (Windows cannot resolve `shoes.localhost`).

## Git

Recorded after commit/push in the agent’s closing notes.

## Remaining blockers

1. **`shoes.localhost` DNS** — does not resolve on this Windows host. Use `127.0.0.1`.
2. **OWASP ZAP** — not re-run this cycle.
3. **k6** — not re-run this cycle.
4. **Neon product 1 stock is 0** — `POST /api/cart/quote` returns 409 on the production-connected local API. Isolated `shoes_test` is fine.
5. **Moderate npm advisories** — fixing them via `firebase-admin@14` would reintroduce the Vercel `ERR_REQUIRE_ESM` crash.
6. **GitHub Actions** — workflow file is in the commit; enablement depends on the `workflow` OAuth scope of the push token.
