# SHOES QA tooling

All suites target **local** infrastructure only (`shoes_test` Postgres, optional `TEST_REDIS_URL`, API on `127.0.0.1:5000`).

## npm scripts (backend or repo root)

| Script | Purpose |
|--------|---------|
| `test:api-matrix` | GET/POST/PATCH/DELETE matrix + Supertest |
| `test:db-integrity` | Migrations, stock, gift cards, rollbacks |
| `test:security` | Automated security probes (SQLi, ACL, XSS review) |
| `test:coverage` | Full `node --test` suite with **c8** → `qa/coverage/` |
| `qa:load` | k6 smoke (default 100→500→1000 VUs) |
| `qa:load:full` | Same ramp with production stage sizes |
| `qa:security` | `npm audit`, secret grep, optional Docker ZAP baseline |
| `qa:all` | Orchestrator → `qa/REPORT.md` |

## Load testing notes

1. Start API with **`SHOES_LOAD_TEST=true`** in development (never in production). This bypasses per-IP fixed-window rate limits so k6’s single IP does not false-positive as abuse.
2. Install [k6](https://k6.io/docs/get-started/installation/) (e.g. `winget install GrafanaLabs.k6`).
3. Run `npm run qa:load:full` from `backend/`.

Thresholds in `qa/k6/smoke.js` expect **p95 &lt; 1.2s** on a single local Node process; 1000 VUs will typically **fail latency thresholds** while remaining functionally correct — see `REPORT.md`.

## Security scan

- Set `SHOES_SKIP_ZAP=1` to skip OWASP ZAP Docker pull when Docker is slow or unavailable.
- Set `SHOES_SECURITY_TARGET=http://127.0.0.1:5000` (local hosts only).
- ZAP: `docker run … zap-baseline.py -t http://127.0.0.1:5000/api/health -I`

## E2E

Default UI URL is `http://shoes.localhost:5173`. If `*.localhost` does not resolve, use:

```bash
E2E_BASE_URL=http://localhost:5173 node e2e/run-e2e.mjs
```

Firebase Auth emulator steps require the emulator; Clerk/admin steps need configured keys.