# AUSPEX Next Stage Development Log (`feature/gemini-auspex-next`)

- **Base**: Product `1e7fa76` · Ops `1c83c4b`

## Commits & Modules

1. `fix(p0): enforce brief spend gate, add tiered fast model, collection budget partition, 2027 holiday hook, CSRF check & XHS retry cap`
   - Fixed inverted `spendGateEnabled` default in `agents/brief-reconstruction/index.ts`.
   - Added `RBB_FAST_MODEL` tiered model routing (`shared/plan-config.ts`, `app/api/model-service.ts`, `app/api/ingest/xhs/comment-categories/route.ts`).
   - Added `AUSPEX_COLLECTION_BUDGET_SHARE` (default `0.75`) so background collection leaves interactive budget headroom (`shared/spend-budget.ts`, `lib/collection/engine.ts`).
   - Added explicit `AUSPEX_VERIFIED_HOLIDAYS` hook & `hasVerifiedHolidayCalendar` (`shared/model-pricing.ts`) for 2027+ without guessing unverified holidays.
   - Added `assertSameOrigin` CSRF check on `/api/plan-jobs` and bound company origin `https://auspex.linlee.com.cn` (`lib/archive/origin.ts`).
   - Added default-OFF UUID allowlist (`AUSPEX_PRIVATE_ROOM_MEMBER_IDS`) and dev-only preview opt-in (`AUSPEX_PREVIEW_PRIVATE_ROOMS=1`) in `lib/archive/private-rooms.ts`, preserving strict production single-owner default.
   - Added `push_attempts` cap (`maxAttempts = 5`) and `quarantinedPushes()` in `companions/xhs-watch/src/store.ts` to prevent permanent 4xx rejections from poisoning every patrol cycle.
   - Added regression suite `tests/p0-hardening.test.mjs` (50/50 targeted tests + `tsc --noEmit` passing).

2. `feat(dev,perf): add ETag photo caching and full anonymized local preview seeder`
   - Added `ETag`, `If-None-Match` (`304`), and `Cache-Control: private, max-age=86400, must-revalidate` to `app/api/merch/photo/[id]/route.ts`.
   - Added dev-only (`previewEnabled()`) demo data fallback loaders in `lib/merch/catalog.ts` and `lib/archive/xhs-board.ts` without touching any production dataset files.
   - Added `scripts/seed-demo-all.mjs` (`npm run seed:demo`) and `npm run preview:full` to generate anonymized brands, multi-stage campaigns, illustrated WebP/JPG packaging artworks, deterministic AI index, XHS SQLite board, and collection inbox strictly under `.archive-preview/`.

