# SHOES

Premium sneaker storefront: React + Vite frontend, Express API, Neon PostgreSQL, Clerk and Firebase auth, and **demo-only** checkout. No live card payments.

## Local URLs

| Service | URL |
| --- | --- |
| Storefront (Vite) | http://127.0.0.1:5173/ |
| API | http://127.0.0.1:5000/api |
| Health | http://127.0.0.1:5000/api/health |

On Windows, `shoes.localhost` may not resolve. Use `127.0.0.1` or `localhost`. The Vite proxy forwards `/api` and `/socket.io` to the backend.

## Quick start

```bash
# 1. Backend — copy backend/.env.example → backend/.env
cd backend && npm ci && npm start

# 2. Frontend — copy frontend/.env.example → frontend/.env.local
cd frontend && npm ci && npm run dev
```

Do not commit `.env` files. Never put `sk_live_`, `sk_`, or service-account JSON in the repo.

## Demo payments

Checkout is labelled **DEMO**. Card fields stay in the browser and are never sent to SHOES.

| Brand | Number | Result |
| --- | --- | --- |
| Visa | `4242 4242 4242 4242` | Simulated success |
| Mastercard | `5555 5555 5555 4444` | Simulated success |
| Decline | `4000 0000 0000 0002` | Rejected, no order |
| Apple Pay / Google Pay | Wallet buttons | Simulated demo order |

Use a future expiry and security code `123`. Live Stripe keys (`sk_live_`) are refused. Stripe test mode is optional and requires `sk_test_` plus a webhook secret; it is not enabled by default.

## Tests

All automated tests use a local Postgres database named `shoes_test` (default `127.0.0.1:55433`). They refuse remote hosts and databases that do not end in `_test`.

```bash
# Isolated commerce Postgres/Redis (optional)
docker compose -f compose.commerce.yml up -d

cd backend && npm test          # 101 tests
cd frontend && npm test && npx eslint . && npm run build
cd e2e && E2E_BASE_URL=http://127.0.0.1:5175 npm test
```

CI lives in `.github/workflows/ci.yml` (Postgres 17 + backend tests, frontend tests/lint/build).

## Stack

- **Frontend:** React 19, Vite 8, Clerk, Firebase Auth, Framer Motion
- **Backend:** Express 5, Neon PostgreSQL (20 migrations), Helmet, rate limits, Socket.IO tracking
- **Auth:** Firebase ID tokens and optional Clerk sessions (server-verified)
- **Payments:** Demo checkout by default; Stripe Checkout test mode only when configured

## Docs

- [FINAL_AUDIT_REPORT.md](./FINAL_AUDIT_REPORT.md) — latest production audit results
- [docs/PAYMENTS.md](./docs/PAYMENTS.md) — demo vs Stripe test mode
- [docs/TESTING.md](./docs/TESTING.md) — test isolation rules
- [docs/CLERK_SETUP.md](./docs/CLERK_SETUP.md) — Clerk
- [docs/MIGRATIONS.md](./docs/MIGRATIONS.md) — schema migrations
