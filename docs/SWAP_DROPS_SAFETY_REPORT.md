# Swap, Drops & Safety — Implementation Report

**Migration:** `019_swap_drops_safety.sql` (applied)

## Features delivered

### 1. Size swap marketplace
- Tables: `shoes_swap_listings`, `shoes_swap_offers`
- API: browse, create/cancel listings, offers, accept/reject/cancel
- Fraud flag on >8 listings/hour; audit trail; Socket.IO offer notifications
- UI: `/swap` with filters, listing composer, offer flow, activity panel
- Nav: **Swap**

### 2. Drop calendar + waitlist
- Tables: `shoes_product_drops`, `shoes_drop_waitlist` + demo seed rows
- API: public calendar, join/leave waitlist, admin create/update
- Cron: `jobs/service.tick()` calls `drops/processScheduled()` (live/ended + waitlist notify)
- UI: `/drops` with animated countdown (Framer Motion), waitlist CTA
- Nav: **Drops** · Admin: **Drops**

### 3. Trust & safety center
- Tables: `shoes_user_blocks`, `shoes_safety_reports`
- API: policy + stats, reports, blocks, appeals; admin resolve queue
- Integration: blocks enforced on community comments + swap offers (`lib/userBlocks.js`)
- UI: `/safety` · Help Center link · Admin: **Safety**

## Verify locally

Restart backend after pulling code, then:

```text
GET http://localhost:5000/api/swap/listings
GET http://localhost:5000/api/drops
GET http://localhost:5000/api/safety/policy
```

Frontend: `/swap`, `/drops`, `/safety`, header nav, admin sections.

## Tests

- `backend/test/swap-drops-safety.test.js` — policy unit test
- Full integration: Docker Postgres + `npm test` (same as other API suites)

No database reset, no GitHub push, no paid services.