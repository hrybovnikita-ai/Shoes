# Pre-release audit — 2026-11-29

## Test matrix

| Suite | Total | Passed | Failed | Skipped |
|-------|------:|-------:|-------:|--------:|
| Backend `npm test` | 82 | 82 | 0 | 0 |
| API matrix + DB integrity + security probes | 17 | 17 | 0 | 0 |
| Playwright E2E (`e2e/run-e2e.mjs`) | 19 | 19 | 0 | 0 |
| Frontend ESLint | — | — | 0 errors (3 warnings) | — |
| Frontend `npm run build` | — | PASS | — | — |
| k6 (100→500→1000 VUs, `SHOES_LOAD_TEST=true`) | 3356 checks | 3356 | 0 HTTP failures | latency thresholds exceeded |
| OWASP ZAP baseline (`/api/health`) | — | 0 FAIL-NEW | 1 WARN (cache headers) | — |
| npm audit (backend) | 12 advisories | — | 0 critical/high | moderate transitive |

**E2E prerequisites for CI:** Firebase Auth emulator (`firebase.json`), `?method=firebase` on register when Clerk is enabled, backend `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`.

## Coverage (c8)

- **Statements / lines:** 83.66%
- **Branches:** 66.96%
- **Functions:** 81%
- HTML: `backend/qa/coverage/index.html`

## Performance (k6)

- `http_req_failed`: **0%** (with `SHOES_LOAD_TEST=true` on dev API)
- `http_req_duration` p95: **~28.9s** (threshold 1.2s not met on single local Node + remote DB)
- Without load-test mode: ~71% failures (429 rate limits from one shared IP)

## Security

- **Fixed this cycle:** cancel after shipped → 409; XSS review body → 400; secret scanner excludes test fixtures
- **ZAP:** 67 PASS, 0 FAIL-NEW, 1 WARN (Non-Storable Content)
- **npm audit:** 12 moderate (mostly `firebase-admin` / `uuid` transitive); no automatic major bump (preserves Firebase/Clerk)

## Database integrity

All `test/db-integrity.test.js` cases pass on isolated `shoes_test` (migrations 001–015, stock, gift cards, rotation PG).

## Git

- **Commit:** `177dfcc` — `feat: enhance SHOES backend, security, testing and storefront`
- **Branch:** `main`
- **Push:** `origin/main` updated (`1732c43..177dfcc`)

## Vercel

No Shoes frontend deployment appeared in the default Vercel project list at audit time (latest linked deployments were another repo). If auto-deploy is wired for this GitHub repo, check the Vercel dashboard for commit `177dfcc`.