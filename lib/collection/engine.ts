import type { ProviderLedgerStore } from "../../shared/provider-metering.ts";
import {
  spendEnabled,
  requireSpendRoom,
  readSpendSettings,
  collectionBudgetShare,
} from "../../shared/spend-budget.ts";
import { collectionCandidates } from "./company-page.ts";
import { evidenceQueue } from "./review-evidence.ts";
import { prioritizeRecent } from "./queue.ts";
import { CollectionStore, canonical, type Run, type NewsItem, type SourceStatus } from "./state.ts";
import { dayKey, due, brandFor, inactiveBrand } from "./config.ts";
import { sources, sourceFetch } from "./sources.ts";
import {
  checkReview,
  reviewDue,
  waitForEvidence,
  retryModelFormat,
  retryTechnical,
  pruneDroppedPhases,
} from "./review.ts";
import { digest } from "../archive/repository.ts";
import { assess, REVERSAL_REASON, CONTENT_MISSING_REASON } from "./analysis.ts";
import { importItem } from "./import.ts";
import { collectImage } from "./images.ts";
import { DeepSeekProvider, type Provider } from "./providers.ts";
import { BlobCaseRepository, type ObjectStore } from "../archive/repository.ts";
import { syncBackfill } from "./backfill.ts";
export async function startRun(state: CollectionStore, force = false) {
  const date = dayKey(),
    old = await state.read<Run>("runs/" + date);
  if (old) return old;
  const settings = await state.settings();
  if (!force && !due(settings)) return null;
  const list = (await sources(state)).filter((s) => s.enabled && s.kind !== "external");
  const offset = Math.floor(Date.parse(date) / 86400000) % list.length;
  list.push(...list.splice(0, offset));
  return state.save("runs/" + date, {
    id: date,
    date,
    startedAt: new Date().toISOString(),
    status: "queued" as const,
    brandIds: list.map((s) => s.id),
    cursor: 0,
    searches: 0,
    analyses: 0,
    images: 0,
    failures: 0,
    message: "等待独立采集服务",
    settings,
  });
}
/** Stable failure codes so the admin page and logs can tell model, upstream, source and storage apart. */
export const errorCode = (e: unknown) => {
  const v =
    e && typeof e === "object"
      ? (e as { name?: string; message?: string; cause?: { code?: string } })
      : {};
  if (v.name === "SyntaxError") return "MODEL_SCHEMA";
  if (v.name === "TimeoutError" || v.name === "AbortError") return "UPSTREAM_TIMEOUT";
  if (v.message?.startsWith("PagesBlob:")) return "STORAGE_ERROR";
  if (v.message && /^[A-Z0-9_]{1,70}$/.test(v.message)) return v.message;
  if (
    v.message === "fetch failed" ||
    /^(ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR_)/.test(v.cause?.code || "")
  )
    return "NETWORK_ERROR";
  return "NETWORK_OR_STORAGE_ERROR";
};
const transient = (code: string) =>
  /^(DS_HTTP_(429|5\d\d)|UPSTREAM_TIMEOUT|UPSTREAM_NETWORK_ERROR|NETWORK_ERROR|FETCH_TIMEOUT|FETCH_FAILED|NETWORK_OR_STORAGE_ERROR|STORAGE_ERROR|DATABASE_UNAVAILABLE|DATABASE_REQUEST_FAILED_(429|5\d\d))$/.test(
    code,
  );
/** Credentials/billing stop the run for a human; rate limits only cool down and resume by themselves. */
function upstream(run: Run, code: string) {
  if (/^DS_HTTP_(401|402|403)$/.test(code)) run.status = "paused";
  else if (code === "DS_HTTP_429")
    run.cooldownUntil = new Date(Date.now() + 15 * 60000).toISOString();
}
const APPLY_LIMIT = 40;
export const RUNAWAY_LIMITS = { searches: 60, analyses: 300, images: 120, repairSearches: 10 };
const paidBlock = (code: string) =>
  ["GLOBAL_SPEND_CAP", "SPEND_LEDGER_UNAVAILABLE", "DEEPSEEK_BALANCE_EXHAUSTED"].includes(code);

/** Every automatic archive write is journaled so a bad merge can be reverted case by case without touching later edits. */
// Fail closed: if the intent cannot be shown to be stored, the archive write must not happen.
export const writeLog =
  (state: CollectionStore) => async (entry: import("./import.ts").WriteEntry) => {
    const key = "writes/" + entry.requestId;
    try {
      await state.save(key, entry);
    } catch (e) {
      if (!(e instanceof Error) || e.message !== "VERSION_CONFLICT") throw e;
      // Same request id already journaled: idempotent only if it describes the same change. A retry may start from a
      // different base version (the earlier attempt never reached the case); then the intent is re-based as a new version.
      const old = await state.read<import("./import.ts").WriteEntry>(key);
      if (!old) throw e;
      const body = (x: import("./import.ts").WriteEntry) =>
        canonical({ ...x, at: 0, fromVersion: 0, toVersion: 0, version: 0 });
      if (body(old) !== body(entry)) throw Error("REQUEST_CONFLICT");
      if (old.fromVersion !== entry.fromVersion) await state.save(key, entry, old.version);
    }
  };
/** A bounded tick: one source, one article, or one image. Durable progress survives restarts. */
export async function tick(
  store: ObjectStore,
  owner: string,
  provider?: Provider,
  onRun?: (run: Run) => Promise<void>,
  dependencies?: {
    ledger?: ProviderLedgerStore;
    capOverride?: number;
    sourceFetch?: typeof sourceFetch;
  },
) {
  const state = new CollectionStore(store, owner),
    repo = new BlobCaseRepository(store, owner);
  const settings = await state.settings();
  if (!settings.enabled) return { state: "paused" };
  try {
    await startRun(state);
  } catch (e) {
    if (!(e instanceof Error) || e.message !== "VERSION_CONFLICT") throw e;
  }
  if (!(await state.list<Run>("runs")).some((r) => ["queued", "running"].includes(r.status)))
    return { state: "idle" };
  const lease = await state.lease("collection");
  if (!lease) return { state: "busy" };
  const api = provider || new DeepSeekProvider(state),
    assert = () => state.assertLease(lease.token);
  try {
    const active = (await state.list<Run>("runs"))
      .filter((r) => ["queued", "running"].includes(r.status))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    let run = active.find((r) => r.date === dayKey()) || active[0];
    if (!run) return { state: "idle" };
    // A new day must discover fresh sources before spending all its window on yesterday.
    // News items share the same durable inbox; close only the old run accounting, never its data.
    if (run.date === dayKey())
      for (const prior of active.filter((r) => r.date < run.date)) {
        await assert();
        const carried = await state.save(
          "runs/" + prior.id,
          {
            ...prior,
            status: "partial" as const,
            finishedAt: new Date().toISOString(),
            message: `跨日续接到 ${run.date}；未完成线索保留在处理队列，历史计数不重置。`,
          },
          prior.version,
        );
        if (onRun) await onRun(carried);
      }
    const save = async () => {
      await assert();
      run = await state.save("runs/" + run.id, run, run.version);
      if (onRun) await onRun(run);
    };
    if (onRun) await onRun(run);
    // One slot per logical analysis, even when it needs a format correction.
    // Providers without a cache keep their existing pre-call reservation.
    let reserved = false;
    const reserveAnalysis = async () => {
      if (reserved) return;
      run.analyses++;
      await save();
      reserved = true;
    };
    const countCacheHit = () => {
      if (!reserved) run.cachedAnalyses = (run.cachedAnalyses || 0) + 1;
    };
    const money = spendEnabled();
    const limits = money
      ? RUNAWAY_LIMITS
      : {
          searches: run.settings.maxSearches,
          analyses: run.settings.maxAnalyses,
          images: run.settings.maxImages,
          repairSearches: 2,
        };
    if (money && !run.budgetBlock) {
      try {
        const cap =
          dependencies?.capOverride ??
          (await readSpendSettings(dependencies?.ledger)).dailySpendCapCny *
            collectionBudgetShare();
        await requireSpendRoom(1, dependencies?.ledger, Date.now(), cap);
      } catch (e) {
        run.budgetBlock = errorCode(e);
      }
    }
    if (
      money &&
      !run.budgetBlock &&
      (run.searches >= limits.searches ||
        run.analyses >= limits.analyses ||
        run.images >= limits.images)
    )
      run.budgetBlock = "RUNAWAY_CALL_LIMIT";
    const paid = () => !money || !run.budgetBlock;
    if (paid() && run.cooldownUntil && Date.parse(run.cooldownUntil) > Date.now())
      return { state: "cooldown", until: run.cooldownUntil };
    if (run.status !== "running") {
      run.status = "running";
      await save();
    }
    // Once per run: open evidence tasks for archive cases that still lack a sourced activity date.
    if (!run.backfillAt) {
      await syncBackfill(state, repo, 5);
      run.backfillAt = new Date().toISOString();
      await save();
    }
    // Push captures stay in the existing immutable draft store; import them into the news inbox once.
    const xhs = await Promise.all((await repo.pendingJobs()).map((j) => repo.job(j.id)));
    const inbox = await collectionCandidates(
        state,
        xhs.some((j) => !!j?.evidence.xhs && j.status === "ready"),
      ),
      received = new Map(inbox.map((n, i) => [n.id, i]));
    for (const j of xhs) {
      if (!j?.evidence.xhs || j.status !== "ready") continue;
      const n = j.evidence.xhs!,
        b = brandFor(n.account) || brandFor(n.brand);
      if (!b || inactiveBrand(n.brand)) continue;
      const index = received.get(digest(n.url).slice(0, 32));
      const prior = index === undefined ? undefined : inbox[index];
      if (
        prior &&
        (!["queued", "error", "review"].includes(prior.status) ||
          Date.parse(n.capturedAt) <= Date.parse(prior.sourceObservedAt || prior.capturedAt))
      )
        continue;
      const got = await state.receive({
        url: n.url,
        title: n.title,
        body: n.body,
        images: n.images,
        brand: b.id,
        sourceId: "xhs-" + b.id,
        sourceName: "小红书 · " + b.name,
        publishedAt: n.publishedAt,
        sourcePublishedAt: n.publishedAt || undefined,
        capturedAt: n.capturedAt,
        fullText: true,
      });
      if (index === undefined) {
        received.set(got.item.id, inbox.length);
        inbox.push(got.item);
      } else inbox[index] = got.item;
    }
    // Empty footer captures are not industry news. Repair only untouched automatic classifications.
    const emptyNews = inbox
      .filter(
        (n) =>
          n.status === "industry" &&
          !n.reviewer &&
          n.proposal?.title === "" &&
          n.proposal?.quotes?.detail === "",
      )
      .slice(0, 10);
    if (emptyNews.length) {
      for (const n of emptyNews) {
        n.fullText = false;
        waitForEvidence(n, CONTENT_MISSING_REASON + "；原始抓取内容保留，等待可用来源补证");
        await assert();
        await state.save("items/" + n.id, n, n.version);
      }
      run.message = "已将 " + emptyNews.length + " 条无正文资讯转为待补证";
      await save();
      return { state: run.status, step: "evidence-wait", count: emptyNews.length };
    }
    // Supplementary searches share the money gate and have a separate runaway bound.
    const queue = await evidenceQueue(state, repo, inbox);
    const blocked = inbox
      .filter(
        (n) =>
          reviewDue(n) &&
          (!n.fullText || n.verification?.state === "waiting") &&
          !queue.previous(n) &&
          !n.verification?.alternativeAt,
      )
      .sort((a, b) =>
        (a.verification?.alternativeAt || "").localeCompare(b.verification?.alternativeAt || ""),
      )[0];
    if (
      blocked &&
      api.alternatives &&
      (run.repairSearches || 0) < limits.repairSearches &&
      run.searches < limits.searches &&
      paid()
    ) {
      run.searches++;
      run.repairSearches = (run.repairSearches || 0) + 1;
      await save();
      try {
        const found = await api.alternatives(blocked);
        await assert();
        const urls: string[] = [];
        for (const n of found) {
          const got = await state.receive({
            ...n,
            brand: blocked.brand,
            sourceId: "supplement-" + blocked.brand,
            sourceName: "补证检索",
            capturedAt: new Date().toISOString(),
            parentId: blocked.id,
            ...(blocked.targetCaseId ? { targetCaseId: blocked.targetCaseId } : {}),
          });
          // A source already in the inbox can still answer a case gap: re-target it instead of silently skipping it.
          if (
            got.duplicate &&
            blocked.targetCaseId &&
            !got.item.targetCaseId &&
            !got.item.reviewer &&
            !["imported", "excluded", "industry"].includes(got.item.status)
          )
            await state.save(
              "items/" + got.item.id,
              {
                ...got.item,
                targetCaseId: blocked.targetCaseId,
                ...(got.item.status === "review"
                  ? {
                      verification: {
                        ...got.item.verification!,
                        state: "queued" as const,
                        nextAt: undefined,
                      },
                    }
                  : {}),
              },
              got.item.version,
            );
          urls.push(n.url);
        }
        waitForEvidence(
          blocked,
          (blocked.gaps?.length ? blocked.gaps.join("；") + "。" : "") +
            (urls.length
              ? "已寻找替代来源；新来源单独核查，原线索保留"
              : "暂未找到可用替代来源，等待后续补证"),
        );
        blocked.verification!.alternativeUrls = [
          ...new Set([...(blocked.verification!.alternativeUrls || []), ...urls]),
        ];
      } catch (e) {
        const code = errorCode(e);
        if (paidBlock(code)) {
          run.budgetBlock = code;
          await save();
          return { state: "running", step: "payment-gate" };
        }
        waitForEvidence(blocked, code);
        run.failures++;
        upstream(run, blocked.reason);
      }
      blocked.verification!.alternativeAt = new Date().toISOString();
      await assert();
      await state.save("items/" + blocked.id, blocked, blocked.version);
      run.message = "查找补充来源：" + blocked.title;
      await save();
      return { state: run.status, step: "supplement" };
    }
    // No full text means no model review is possible. Keep the source and expose the real evidence gap.
    const stranded = inbox
      .filter(
        (n) =>
          n.status === "review" &&
          !n.fullText &&
          !n.reviewer &&
          (!n.verification || n.verification.state === "queued") &&
          /^(SOURCE_BLOCKED|SOURCE_REQUIRES_LOCAL_CAPTURE)$/.test(n.reason),
      )
      .slice(0, 10);
    if (stranded.length) {
      for (const n of stranded) {
        waitForEvidence(n, n.reason + "；未取得正文，保留线索等待可用来源补证");
        await assert();
        await state.save("items/" + n.id, n, n.version);
      }
      run.message = "已将 " + stranded.length + " 条正文受限线索转为待补证";
      await save();
      return { state: run.status, step: "evidence-wait", count: stranded.length };
    }
    // Transient source failures get their own bounded retry slot; the cursor keeps moving for the other brands.
    const dueRetry = (run.sourceRetries || []).find((r) => r.nextAt <= new Date().toISOString());
    if (dueRetry || run.cursor < run.brandIds.length) {
      const isRetry = !!dueRetry,
        sourceId = dueRetry ? dueRetry.id : run.brandIds[run.cursor];
      const advance = () => {
        if (isRetry) run.sourceRetries = (run.sourceRetries || []).filter((r) => r.id !== sourceId);
        else run.cursor++;
      };
      const source = (await sources(state)).find((s) => s.id === sourceId);
      if (!source) {
        advance();
        await save();
        return { state: "source-missing" };
      }
      const status: SourceStatus = {
        id: source.id,
        name: source.name,
        kind: source.kind,
        state: "running",
        lastAttempt: new Date().toISOString(),
      };
      const prior = await state.read<SourceStatus>("source-status/" + source.id);
      try {
        if (source.kind === "search" || source.kind === "mp_account") {
          if (!paid() || run.searches >= limits.searches) {
            status.state = "budget";
            status.message = run.budgetBlock || "RUNAWAY_SEARCH_LIMIT";
            if (money && !run.budgetBlock) run.budgetBlock = "RUNAWAY_SEARCH_LIMIT";
            advance();
            await save();
            await state.save("source-status/" + source.id, status, prior?.version || 0);
            return { state: "budget" };
          }
          run.searches++;
          if (isRetry) run.searchRetries = (run.searchRetries || 0) + 1;
          await save();
        }
        const from = dayKey(new Date(Date.parse(run.date) - run.settings.lookbackDays * 86400000));
        const found =
          source.kind === "search"
            ? await api.search(source.brand, from, run.date)
            : await (dependencies?.sourceFetch || sourceFetch)(source);
        await assert();
        let count = 0;
        for (const item of found) {
          if (
            item.publishedAt &&
            (dayKey(new Date(item.publishedAt)) < from ||
              dayKey(new Date(item.publishedAt)) > run.date)
          )
            continue;
          const b = brandFor(item.brand || source.brand);
          if (!b) continue;
          const r = await state.receive({
            ...item,
            brand: b.id,
            sourceId: source.id,
            sourceName: source.name,
            capturedAt: new Date().toISOString(),
          });
          if (!r.duplicate) count++;
        }
        status.state = "ok";
        status.lastSuccess = new Date().toISOString();
        status.count = count;
        status.message = count ? "已收取新线索" : "本次未发现新线索，不代表没有活动";
        advance();
      } catch (e) {
        const code = errorCode(e);
        if (paidBlock(code)) {
          run.budgetBlock = code;
          status.state = "budget";
          status.message = code;
          advance();
          await state.save("source-status/" + source.id, status, prior?.version || 0);
          await save();
          return { state: "running", step: "payment-gate" };
        }
        status.state = "error";
        status.message = code;
        status.lastSuccess = prior?.lastSuccess;
        run.failures++;
        upstream(run, status.message);
        const tries = (dueRetry?.attempts || 0) + 1;
        advance();
        // At most 2 retries per source per run, after the cooldown (429) or 10 minutes; each retry spends a search unit.
        if (transient(status.message) && tries <= 2) {
          // A 429 retry is gated by the run cooldown itself, so it is due the moment the cooldown ends.
          const at = status.message.startsWith("DS_HTTP_429")
            ? new Date().toISOString()
            : new Date(Date.now() + 600000).toISOString();
          run.sourceRetries = [
            ...(run.sourceRetries || []),
            { id: source.id, attempts: tries, nextAt: at },
          ];
          status.message += "；已排入重试（第" + tries + "次）";
        }
      }
      run.message = source.name + "：" + status.message;
      await state.save("source-status/" + source.id, status, prior?.version || 0);
      await save();
      return { state: run.status, step: "source", message: run.message };
    }
    const items = inbox.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    const picture = items.find(
      (n) =>
        n.status === "imported" &&
        n.imageState === "pending" &&
        (n.imageCursor || 0) < n.images.length &&
        (!n.imageNextAt || n.imageNextAt <= new Date().toISOString()),
    );
    const applying = items.find(
      (n) =>
        reviewDue(n) &&
        n.verification?.state === "applying" &&
        n.verification.result?.decision === "verified",
    );
    const review = prioritizeRecent(
      items
        .filter(queue.eligible)
        .sort(
          (a, b) =>
            Number(b.reason === "MODEL_SCHEMA" && !!b.verification?.formatRetryDate) -
              Number(a.reason === "MODEL_SCHEMA" && !!a.verification?.formatRetryDate) ||
            Number(b.reason === "MODEL_SCHEMA") - Number(a.reason === "MODEL_SCHEMA") ||
            (a.verification?.checkedAt || "").localeCompare(b.verification?.checkedAt || ""),
        ),
      run.date,
      run.analyses,
      run.settings.lookbackDays,
    )[0];
    // Persisted plans need no model call: they have their own bound and are never blocked by the analysis quota.
    const applyFailed = (review: NewsItem, e: unknown) => {
      const code = errorCode(e);
      const v = review.verification!;
      const n = (v.applyFailures || 0) + 1;
      v.applyFailures = n;
      review.reason = code;
      // Bounded: after 5 failed writes keep the verified plan but surface it, instead of retrying forever.
      if (n >= 5) {
        v.state = "conflict";
        review.reason = "核对已通过，但写入案卷连续失败（" + code + "）；核对结果已保留";
      } else
        v.nextAt = new Date(
          Date.now() + Math.min(6 * 3600000, 300000 * 2 ** (n - 1)),
        ).toISOString();
      run.failures++;
      upstream(run, code);
    };
    const applyVerified = async (review: NewsItem, result: import("./review.ts").ReviewResult) => {
      // Persist the verified plan before archive writes. Deterministic child IDs make crash retries idempotent.
      pruneDroppedPhases(result);
      review.verification = { ...review.verification!, state: "applying", result };
      const persisted = await state.save("items/" + review.id, review, review.version);
      review.version = persisted.version;
      const ids: string[] = [];
      for (const activity of result.activities) {
        await assert();
        const childId = digest(
          review.id +
            "|" +
            activity.proposal.title +
            "|" +
            JSON.stringify(activity.proposal.events.map((e) => [e.date, e.month, e.kind])),
        ).slice(0, 32);
        const old = await state.read<NewsItem>("items/" + childId);
        if (old?.status === "imported") {
          ids.push(old.caseId!);
          continue;
        }
        if (old?.reviewer || old?.status === "excluded") continue;
        const child: NewsItem = {
          ...review,
          id: childId,
          version: old?.version || 0,
          activityParentId: review.id,
          proposal: activity.proposal,
          verification: {
            state: "passed",
            attempts: review.verification!.attempts,
            checkedAt: review.verification!.checkedAt,
            result: { ...result, activities: [activity] },
          },
          reviewer: undefined,
          reviewedAt: undefined,
        };
        const record = await importItem(
          repo,
          owner,
          child,
          activity.proposal,
          "collector",
          activity.targetId,
          writeLog(state),
        );
        child.caseId = record.id;
        child.status = "imported";
        child.reason = "AI 原文复核通过：" + result.reason;
        child.imageState = child.images.length ? "pending" : "missing";
        await state.save("items/" + child.id, child, child.version);
        ids.push(record.id);
      }
      review.caseId = ids[0];
      review.status = "imported";
      review.proposal = result.activities[0].proposal;
      review.reason = "AI 原文复核通过：" + result.reason;
      review.imageState = "delegated";
      review.verification!.state = "passed";
      review.verification!.caseIds = ids;
      review.verification!.nextAt = undefined;
      if (ids[0]) await markXhsCommitted(repo, review, ids[0]);
    };
    if (applying && (run.applies || 0) < APPLY_LIMIT) {
      run.applies = (run.applies || 0) + 1;
      await save();
      try {
        await applyVerified(applying, applying.verification!.result!);
      } catch (e) {
        applyFailed(applying, e);
      }
      await assert();
      await state.save("items/" + applying.id, applying, applying.version);
      run.message = "写入已核对计划：" + applying.title + " · " + applying.reason;
      await save();
      return { state: run.status, step: "apply", item: applying.id };
    }
    const item = prioritizeRecent(items, run.date, run.analyses, run.settings.lookbackDays).find(
      (n) =>
        n.status === "queued" &&
        n.attempts < 3 &&
        (!n.nextRetry || n.nextRetry <= new Date().toISOString()),
    );
    if (
      paid() &&
      review &&
      api.review &&
      run.analyses < limits.analyses &&
      (!item || run.analyses % 2 === 0) &&
      !(picture && run.images < limits.images)
    ) {
      const priorVerification = review.verification;
      let claimed = false;
      try {
        if (review.sourceId.startsWith("xhs-") && review.publishedAt)
          review.sourcePublishedAt = review.publishedAt;
        // Refresh legacy captures once to obtain the page's own publication metadata, never search-date inference.
        if (!review.sourcePublishedAt && !review.verification?.checkedAt) {
          try {
            const doc = await api.document({ ...review, fullText: false });
            if (doc.sourcePublishedAt) {
              review.body = doc.body;
              review.images = [...new Set([...review.images, ...doc.images])].slice(0, 16);
              review.sourcePublishedAt = doc.sourcePublishedAt;
            }
          } catch {
            /* Existing full text remains usable. */
          }
        }
        // A gap task is answered only against its own case; it must never spawn a parallel case.
        const sameBrand = review.targetCaseId
          ? [{ id: review.targetCaseId }]
          : (await repo.list()).filter((c) => brandFor(c.brandName)?.id === review.brand);
        const records = (await Promise.all(sameBrand.map((c) => repo.get(c.id)))).filter(
          (c) => c !== null,
        );
        const context = queue.context(review);
        await assert();
        const claim = await state.save(
          "items/" + review.id,
          {
            ...review,
            verification: {
              state: "queued" as const,
              attempts: 0,
              ...review.verification,
              evidence: context.fingerprint,
            },
          },
          review.version,
        );
        Object.assign(review, claim);
        claimed = true;
        if (!api.reservesOnCacheMiss) await reserveAnalysis();
        const result = await api.review(review, records, context, reserveAnalysis);
        countCacheHit();
        await assert();
        const errors = checkReview(review, result, records);
        review.verification = {
          ...review.verification,
          ...queue.watch(review, result, records),
          attempts: (review.verification?.attempts || 0) + 1,
          checkedAt: new Date().toISOString(),
          state: "queued",
          formatRetries: undefined,
          formatRetryDate: undefined,
          technicalRetries: undefined,
          technicalRetryDate: undefined,
          result,
        };
        // Evidenced reversal is a real conflict for a person, not something more searching will fix.
        if (errors.some((e) => e.startsWith("反向证据"))) {
          review.status = "review";
          review.reason = errors.join("；");
          review.verification.state = "conflict";
        } else if (errors.length) {
          waitForEvidence(review, errors.join("；"), true);
        } else if (result.decision === "conflict") {
          review.status = "review";
          review.reason = result.reason;
          review.verification.state = "conflict";
        } else if (result.decision === "industry") {
          review.status = "industry";
          review.reason = result.reason;
          review.verification.state = "passed";
        } else if (result.decision === "missing") {
          waitForEvidence(review, result.reason, true);
        } else if (!run.settings.autoImport) {
          waitForEvidence(review, "AI 核对通过；自动归入已关闭", true);
        } else await applyVerified(review, result);
      } catch (e) {
        if (!claimed) throw e;
        if (paidBlock(errorCode(e))) {
          review.verification = priorVerification;
          await assert();
          await state.save("items/" + review.id, review, review.version);
          run.budgetBlock = errorCode(e);
          await save();
          return { state: "running", step: "payment-gate" };
        }
        if (review.verification?.state === "applying") applyFailed(review, e);
        else {
          const code = errorCode(e);
          if (code === "MODEL_SCHEMA") waitForEvidence(review, code);
          else if (transient(code)) {
            review.verification = priorVerification;
            retryTechnical(review, code);
          } else waitForEvidence(review, code);
          run.failures++;
          upstream(run, code);
        }
      }
      await assert();
      await state.save("items/" + review.id, review, review.version);
      run.message = "AI 复核：" + review.title + " · " + review.reason;
      await save();
      return { state: run.status, step: "review", item: review.id };
    }
    if (
      paid() &&
      item &&
      run.analyses < limits.analyses &&
      (run.fetchFailures || 0) < limits.analyses &&
      !(picture && run.images < limits.images)
    ) {
      item.attempts++;
      let fetched = false;
      try {
        const doc = await api.document(item);
        fetched = true;
        item.body = doc.body;
        item.images = [...new Set([...item.images, ...doc.images])].slice(0, 16);
        item.fullText = true;
        item.sourcePublishedAt = doc.sourcePublishedAt || item.sourcePublishedAt;
        if (!api.reservesOnCacheMiss) await reserveAnalysis();
        const proposal = await api.analyze(item, reserveAnalysis);
        countCacheHit();
        await assert();
        item.proposal = proposal;
        const check = assess(item, proposal, await repo.list());
        item.reason = check.reasons.join("；") || "原文核对通过";
        item.status = check.state === "industry" ? "industry" : "review";
        if (item.status === "review") item.verification = { state: "queued", attempts: 0 };
        // Evidenced reversal (cancelled/postponed): keep the source, show it as a conflict; more model calls will not fix it.
        if (check.reasons.includes(CONTENT_MISSING_REASON)) {
          item.fullText = false;
          waitForEvidence(item, CONTENT_MISSING_REASON + "；原始抓取内容保留，等待可用来源补证");
        } else if (check.reasons.includes(REVERSAL_REASON)) {
          item.status = "review";
          item.verification = { state: "conflict", attempts: 0 };
        } else if (item.targetCaseId && item.status !== "industry") {
          item.status = "review";
          item.verification = { state: "queued", attempts: 0 };
          item.reason = "补证来源：交由逐阶段复核并只写回目标案卷";
        } else if (check.state === "ready" && run.settings.autoImport) {
          const record = await importItem(
            repo,
            owner,
            item,
            proposal,
            "collector",
            undefined,
            writeLog(state),
          );
          item.caseId = record.id;
          item.status = "imported";
          await markXhsCommitted(repo, item, record.id);
          item.imageState = item.images.length ? "pending" : "missing";
        }
      } catch (e) {
        if (paidBlock(errorCode(e))) {
          item.attempts--;
          run.budgetBlock = errorCode(e);
          await state.save("items/" + item.id, item, item.version);
          await save();
          return { state: "running", step: "payment-gate" };
        }
        item.reason = errorCode(e);
        if (!fetched) run.fetchFailures = (run.fetchFailures || 0) + 1;
        const permanent =
          /SOURCE_REQUIRES_LOCAL_CAPTURE|SOURCE_BLOCKED|MODEL_SCHEMA|MODEL_NOT_CONFIGURED|REVERSE_EVIDENCE/.test(
            item.reason,
          );
        item.status = permanent ? "review" : item.attempts < 3 ? "queued" : "error";
        item.nextRetry = new Date(Date.now() + 300000).toISOString();
        if (item.status === "review")
          item.verification = {
            state: item.reason === "REVERSE_EVIDENCE" ? "conflict" : "queued",
            attempts: 0,
          };
        if (item.reason === "MODEL_SCHEMA") retryModelFormat(item);
        else if (!fetched && /^(SOURCE_BLOCKED|SOURCE_REQUIRES_LOCAL_CAPTURE)$/.test(item.reason))
          waitForEvidence(item, item.reason + "；未取得正文，保留线索等待可用来源补证");
        else if (fetched && transient(item.reason)) retryTechnical(item, item.reason);
        run.failures++;
        upstream(run, item.reason);
      }
      await assert();
      await state.save("items/" + item.id, item, item.version);
      run.message = item.title + "：" + item.reason;
      await save();
      return { state: run.status, step: "analysis", item: item.id };
    }
    if (paid() && picture && run.images < limits.images) {
      run.images++;
      await save();
      let result,
        retry = false;
      try {
        result = await collectImage(picture, repo, store, owner, api, assert);
      } catch (e) {
        if (paidBlock(errorCode(e))) {
          run.budgetBlock = errorCode(e);
          await save();
          return { state: "running", step: "payment-gate" };
        }
        result = { status: "review", reason: errorCode(e) };
        run.failures++;
        upstream(run, result.reason);
        retry = transient(result.reason) && (picture.imageAttempts || 0) < 2;
      }
      await assert();
      const index = picture.imageCursor || 0;
      // Transient download/model failures keep the cursor (max 3 tries, 30 min apart); only a final outcome advances it.
      if (retry) {
        picture.imageAttempts = (picture.imageAttempts || 0) + 1;
        picture.imageNextAt = new Date(Date.now() + 1800000).toISOString();
      } else {
        picture.imageAttempts = 0;
        picture.imageNextAt = undefined;
        picture.imageResults = [
          ...(picture.imageResults || []),
          { url: picture.images[index], ...result },
        ];
        picture.imageCursor = index + 1;
        picture.imageState = picture.imageCursor >= picture.images.length ? "done" : "pending";
      }
      await state.save("items/" + picture.id, picture, picture.version);
      run.message = "图片：" + result.reason;
      await save();
      return { state: run.status, step: "image" };
    }
    // After money/ledger gating, direct public fetch is still allowed. The provider
    // wrapper independently prevents its paid fallback; full text is kept for tomorrow.
    if (money && !paid()) {
      const free = items.find(
        (n) =>
          n.status === "queued" && !n.fullText && n.freeFetchDate !== run.date && n.attempts < 3,
      );
      if (free) {
        free.freeFetchDate = run.date;
        try {
          const doc = await api.document(free, { freeOnly: true });
          free.body = doc.body;
          free.images = [...new Set([...free.images, ...doc.images])].slice(0, 16);
          free.sourcePublishedAt = doc.sourcePublishedAt || free.sourcePublishedAt;
          free.fullText = true;
        } catch (e) {
          if (!paidBlock(errorCode(e))) {
            free.attempts++;
            free.reason = errorCode(e);
          }
        }
        await assert();
        await state.save("items/" + free.id, free, free.version);
        await save();
        return { state: "running", step: "free-fetch" };
      }
    }
    if (
      money &&
      (run.searches >= limits.searches ||
        run.analyses >= limits.analyses ||
        run.images >= limits.images) &&
      !run.budgetBlock
    )
      run.budgetBlock = "RUNAWAY_CALL_LIMIT";
    // Deferred but runnable work (retries) must not be mistaken for an exhausted day.
    const nowIso = new Date().toISOString(),
      dayEnd = new Date(Date.parse(run.date + "T16:00:00Z")).toISOString();
    const wake = [
      ...items
        .filter(
          (n) =>
            (n.reason === "MODEL_SCHEMA" || transient(n.reason)) &&
            n.status === "review" &&
            !n.reviewer &&
            n.verification?.state === "queued" &&
            n.verification.nextAt &&
            !queue.previous(n) &&
            run.analyses < limits.analyses,
        )
        .map((n) => n.verification!.nextAt!),
      ...items
        .filter(
          (n) =>
            n.status === "imported" &&
            n.imageState === "pending" &&
            n.imageNextAt &&
            run.images < limits.images,
        )
        .map((n) => n.imageNextAt!),
      ...items
        .filter(
          (n) =>
            n.status === "queued" &&
            n.attempts < 3 &&
            n.nextRetry &&
            run.analyses < limits.analyses,
        )
        .map((n) => n.nextRetry!),
      ...items
        .filter(
          (n) =>
            n.verification?.state === "applying" &&
            !n.reviewer &&
            n.verification.nextAt &&
            (run.applies || 0) < APPLY_LIMIT,
        )
        .map((n) => n.verification!.nextAt!),
      ...(run.searches < limits.searches ? (run.sourceRetries || []).map((r) => r.nextAt) : []),
    ]
      .filter((t) => t > nowIso && t < dayEnd)
      .sort()[0];
    if (wake && paid()) {
      if (!run.message.startsWith("等待重试")) {
        run.message = "等待重试，预计 " + wake + " 继续";
        await save();
      }
      return { state: "waiting", until: wake };
    }
    const failedSources = (await state.list<SourceStatus>("source-status")).filter(
      (v) => v.state === "error" && !!v.lastAttempt && v.lastAttempt >= run.startedAt,
    ).length;
    run.unresolvedFailures =
      failedSources +
      items.filter(
        (n) =>
          n.status === "error" ||
          n.verification?.state === "conflict" ||
          (n.reason === "MODEL_SCHEMA" && n.verification?.state === "queued") ||
          (n.status === "queued" &&
            n.attempts > 0 &&
            /^(?:DS_HTTP_|UPSTREAM_|NETWORK_|STORAGE_|FETCH_)/.test(n.reason)),
      ).length;
    run.status =
      run.budgetBlock === "GLOBAL_SPEND_CAP"
        ? "budget_reached"
        : run.budgetBlock || run.unresolvedFailures
          ? "partial"
          : "done";
    run.finishedAt = new Date().toISOString();
    run.message = run.budgetBlock
      ? "付费步骤已停止：" + run.budgetBlock + "；免费采集与已核对写入继续完成"
      : items.some((n) => n.status === "queued")
        ? "本轮完成；待处理内容保留至下次任务"
        : "本轮完成；AI 复核与待补证队列按每日额度继续处理";
    await save();
    return { state: run.status, date: run.date };
  } finally {
    await state.release(lease.token);
  }
}

export async function markXhsCommitted(repo: BlobCaseRepository, item: NewsItem, caseId: string) {
  if (!item.sourceId.startsWith("xhs-")) return;
  const id = item.url.match(/\/explore\/([a-f0-9]{24})/)?.[1];
  if (!id) return;
  const job = await repo.job("xhs-" + id);
  if (job?.status === "ready") await repo.putJob({ ...job, status: "committed", caseId });
}
