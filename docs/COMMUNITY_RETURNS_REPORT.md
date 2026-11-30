# SHOES Community & Returns Center — Implementation Report

**Date:** 2026-11-30  
**Migration:** `018_community_returns_center.sql` (applied via `npm run migrate`)

## 1. SHOES Community

### Database
- `shoes_community_profiles` — public handles, bios, avatars, follower counts
- `shoes_community_posts` — captions, base64 images, moderation status
- `shoes_community_likes`, `comments`, `bookmarks`, `follows`, `reports`

### API (`backend/community/`)
| Endpoint | Auth | Purpose |
|----------|------|---------|
| `GET /api/community/feed` | optional | Social feed |
| `GET /api/community/trending` | optional | Trending posts |
| `GET /api/community/search?q=` | optional | Caption search |
| `GET /api/community/profiles/:handle` | optional | Public profile + posts |
| `POST /api/community/posts` | required | Create post (validated caption, image regex) |
| `POST …/like`, `bookmark`, `comments`, `follow`, `report` | required | Engagement |
| `GET /api/admin/community/reports` | admin | Open reports |
| `PATCH /api/admin/community/posts/:id` | admin | Moderate visibility |

- Rate limits: read 200/min, write 40/min
- Socket.IO notifications on likes, comments, follows (`notifications/publish`)
- Audit log on post create and reports

### Frontend
- `/community` — `CommunityPage.jsx` (feed, search, composer, trending sidebar)
- `/community/u/:handle` — `CommunityProfilePage.jsx`
- Header nav: **Community** in `navPrimary.js`
- Styles: `community-glass.css` (black / lime / purple glassmorphism + Framer Motion)
- Admin: **Community** section → `AdminCommunityPanel.jsx`

## 2. Advanced Returns & Exchange Center

### Database (018)
- Return statuses: `pending`, `under_review`, `approved`, `rejected`, `processing`, `completed` (+ legacy mapping)
- `exchange_meta` JSONB on `shoes_return_requests`

### Backend (`backend/returns/service.js`)
- Ownership + 30-day eligibility, duplicate-active guard (includes `completed`)
- Exchange requires `exchangeSize` (EU 35–50)
- Admin actions: `review`, `approve`, `reject`, `mark_processing` / `mark_received`, `complete` / `complete_refund`
- Transactional restock on complete; demo `refund_status = simulated` only
- Fraud `openCase` + audit on create/complete
- Resend email labels updated for new statuses

### Frontend
- `/returns` — `ReturnsHubPage.jsx` with animated `ReturnTrackingTimeline`
- Account `ReturnsPanel` — exchange size, hub link, timeline, expanded status tones
- Admin `AdminReturnsPanel` — full status workflow + timeline
- Shared: `returnSteps.js`, `ReturnTrackingTimeline.jsx`

## 3. Security & compatibility
- Clerk/Firebase auth unchanged (`requireAuth`, `optionalAuth`)
- Image uploads validated server-side (base64 regex + size caps)
- No paid services, no DB reset, no GitHub push (per request)
- Stack: React, Vite, Express, Neon PostgreSQL, Clerk, Vercel-ready proxies

## 4. Testing

Run locally (integration tests need Docker Postgres on `:55433` per `backend/test/helpers.js`):

```bash
cd backend && npm test
cd frontend && npm test
cd e2e && npm test   # if configured
```

| Suite | Scope |
|-------|--------|
| `backend/test/community.test.js` | Feed, post, like, search, admin reports |
| `backend/test/search-returns.test.js` | Returns eligibility, admin workflow, restock |
| `frontend/test/return-steps.test.mjs` | Timeline step mapping |
| `backend/test/advanced-systems.test.js` | Regression (audit/fraud/loyalty) |

### Manual verification checklist
- [ ] `http://localhost:5173/community` — feed loads, sign-in to post
- [ ] `http://localhost:5173/returns` — hub + timeline when signed in
- [ ] `/account#returns` — create return/exchange from order
- [ ] `/admin` → Returns & Community — admin actions
- [ ] Notification bell after community like (second user)
- [ ] API `GET /api/community/feed` → 200

## 5. Files touched (summary)

**Backend:** `migrations/018_*.sql`, `community/*`, `returns/service.js`, `email.js`, `app.js`, `test/community.test.js`  
**Frontend:** `pages/Community*.jsx`, `ReturnsHubPage.jsx`, `admin/AdminCommunityPanel.jsx`, `returns/*`, `api.js`, `App.jsx`, `navPrimary.js`, `ReturnsPanel.jsx`, `AdminReturnsPanel.jsx`, CSS under `styles/` and `returns/`