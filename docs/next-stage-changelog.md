# AUSPEX Next Stage Development Log (`feature/gemini-auspex-next`)

- **Base**: Product `1e7fa76` · Ops `1c83c4b`

> 此处保留 Gemini 候选版的历史记录。整合版以 [包材图鉴](./packaging-library.md) 和实际代码为准。私有图片每次重验证，配色上传只比较颜色。跨库研究使用本地检索与样本统计，企划是灵感草案。
>
> 部署时每个环境单独设置 `AUSPEX_PUBLIC_ORIGIN` 为本站 HTTPS 来源（不带路径）。采集默认在全局当日已用金额到达上限的 75% 时停止，不能当作独立账户。巡检升级前先停写并备份 SQLite。五次明确的永久拒绝后隔离，可在核实原因后从 companions/xhs-watch 目录运行 `node --experimental-strip-types src/requeue.ts <数据库路径> <笔记ID>` 逐条恢复。该命令只重新排队。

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

3. `feat(design,shell): build 3-direction interactive Design Lab, Templum Atelier unified tokens, ⌘K command palette, lazy ArchiveRoom & contrast fixes`
   - Built interactive `/design-lab` showcase comparing Legacy Baseline vs Direction A (观兆画报 Templum Atelier) vs Direction B (茶饮终端 Intelligence Desk) vs Direction C (器物策展室 Botanical Studio) vs Selected Unified Direction across 3 live screens + Desktop/Mobile toggle.
   - Unified `app/base.css` onto single Templum Atelier token hierarchy (Stone Paper `#F5F3EE`, Carbon Ink `#17191C`, Verified Deep Teal `#145348`, Signal Amber `#A96814`), removing dead blue-glassmorphism layer.
   - Upgraded `SiteHeader` (`app/archive-ui/site-chrome.tsx` & `.module.css`) with authentic Templum Amber mark, promoted `/merch/packaging` (包材图鉴) to top nav, added `⌘K` global command palette, fixed `privateRooms` hydration pop-in across routes, and removed `window.location.assign`.
   - Lazy-mounted `ImmersiveArchive` in `research-desk.tsx` / `archive-app.tsx` so default `/` loads skip 2,900+ lines of 3D cabinet assets.
   - Fixed `/c/[caseId]` duplicate back-bar, linked brand breadcrumb to `/b/[brandId]`, added in-page "+ 加入对比" button & packaging cross-link.
   - Fixed `FanChart` WCAG contrast in Brand Board and unified `/admin/collection/brands/history` onto the light Templum Stone Paper system.

4. `feat(packaging): deliver Packaging Library 2.0 with decoupled scoring, craft taxonomy, upload image search, 6-item compare wall, moodboard brief export & trend matrix`
   - Upgraded `lib/packaging/library.ts` with decoupled 2-layer `packagingProfile()` (pure visual reference score S/A/B/C separated from metadata completeness), structured Material/Craft/Structure/Season taxonomy, synonym-expanded search, `YYYY-00` date formatting, and Markdown Moodboard Brief export.
   - Upgraded `lib/packaging/color.ts` & `scripts/packaging/packaging_ai.py`: aspect-preserving `ImageOps.pad`, foreground-weighted border-attenuated HSV palette closing the `315°–345°` magenta gap, de-biased CLIP rubric prompts, secondary style detection, and calibrated color rerank bonus (`<= 0.032`).
   - Upgraded `lib/packaging/inference.ts`: compact `Int16Array` vectors (4–8× lower V8 heap), LRU query cache (128), bounded FIFO queue (max 4), Sharp foreground palette extractor for uploaded-image visual search, and dev-only preview index support.
   - Upgraded `app/api/merch/packaging/search/route.ts` to support multipart image upload (`以图搜图`), indexed-photo similarity, CLIP text search, and graceful palette/style fallback.
   - Rebuilt `app/merch/packaging/library.tsx` & `library.module.css`: uncropped curatorial gallery, compact grid, project sets, cross-brand packaging trend matrix, URL-synced multi-facet filters (style, color swatches, craft/material, solo vs group), 2–6 item comparison wall, and persistent Moodboard with Brief export.
   - Added `tests/packaging-v2.test.mjs` and verified 100% pass alongside existing `tests/packaging.test.mjs`.

5. `feat(ai): deliver Cross-Module Intelligence 2.0 (Executive Signal Radar, /ask Research & Concept Hub, and Compare AI Matrix)`
   - Built `lib/intelligence/engine.ts` with strict 3-layer epistemic separation (`客观事实 [可点击出处]` / `模型推断 [推定|推测|臆测]` / `创意建议 [可验证假设 + 试点指标]`) and programmatic `enforceConfidenceCeiling()` (`推定` requires >= 2 independent sources).
   - Added RBAC-scoped `GET/POST /api/intelligence` (`app/api/intelligence/route.ts`) unifying Archive Cases, Packaging Library (private-room gated), and XHS Brand Board (admin gated).
   - Embedded collapsible `ExecutiveRadarBanner` (`app/archive-ui/executive-radar.tsx`) at the top of `/` Home Research Desk for conclusion-first commercial signal triage.
   - Transformed `/ask` (`app/archive-ui/archive-search.tsx`) into a 3-tab Intelligent Research & Innovation Hub: Cross-Module Cited Q&A + Archive Search, Cross-Brand Trends Dashboard (Thresholds, IP mix, Packaging Crafts, XHS Consumer Voice), and Evidence-Grounded Forward Campaign & Packaging Concept Generator with Markdown export.
   - Added 1-click "AI 深度对比结论" matrix synthesis & meeting brief copy to `/compare` (`app/archive-ui/archive-comparison.tsx`).
   - Added `tests/intelligence.test.mjs` verifying confidence ceilings, radar aggregation, research layering, competitor matrix, and forward brief generation.

6. `fix(ui): polish primary button contrast and mobile responsive layout after visual screenshot QA`
   - Enforced high-contrast white-on-teal button styling in `app/archive-ui/intelligence-hub.module.css`.
   - Tightened mobile responsive containment (`overflow-x: clip`, `min(260px, 100%)` grids, flex-wrap search bar, compact mobile header) across `app/base.css`, `app/archive-ui/site-chrome.module.css`, `app/archive-ui/executive-radar.module.css`, `app/merch/packaging/library.module.css`, and `app/archive-ui/archive-search.tsx`.
   - Re-verified across 11 live Desktop (1440px) & Mobile (500px) Chrome screenshots + 17 live HTTP/API assertions.
