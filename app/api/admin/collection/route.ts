import { pageItems, executionLabel } from "../../../../lib/collection/pagination";
import { collectionCounts } from "../../../../lib/collection/counts";
import { resumedSourceRetries } from "../../../../lib/collection/resume";
import { spendSnapshot, spendEnabled, saveSpendSettings } from "../../../../shared/spend-budget";
import { archiveContext, sameOrigin, json, failure } from "../../../../lib/archive/access";
import { CollectionStore, type NewsItem, type Run } from "../../../../lib/collection/state";
import { sources, saveSource } from "../../../../lib/collection/sources";
import { dispatchCollection, dispatchConfigured } from "../../../../lib/ops/dispatch";
import { observedTick, invalidateCollectionStatus } from "../../../../lib/ops/collection";
import { startRun, markXhsCommitted } from "../../../../lib/collection/engine";
import { parseProposal } from "../../../../lib/collection/analysis";
import { importItem } from "../../../../lib/collection/import";
import { validateSettings, dayKey } from "../../../../lib/collection/config";
import { effectiveXhsAccounts } from "../../../../lib/archive/xhs-ingest";
import { collectImage } from "../../../../lib/collection/images";
import { DeepSeekProvider } from "../../../../lib/collection/providers";
import { safeId } from "../../../../lib/archive/repository";
import { planRevert, applyRevert } from "../../../../lib/collection/revert";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const c = await archiveContext();
    if (!c.admin) throw Error("FORBIDDEN");
    const s = new CollectionStore(c.store, c.ownerId);
    const [settings, list, runs, items, heartbeat, archive] = await Promise.all([
      s.settings(),
      sources(s),
      s.list<Run>("runs"),
      s.list<NewsItem>("items"),
      c.store.get<{ at: string; dsConfigured?: boolean }>(s.root + "heartbeat.json"),
      c.repo.list(),
    ]);
    const params = new URL(request.url).searchParams;
    const paged = pageItems(
      items,
      params.get("view") || "automatic",
      Number(params.get("page") || 1),
    );
    const lease = await s.read<{ purpose?: string; until: number }>("lease");
    const latest = runs.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const xhsAccounts = await effectiveXhsAccounts(c.store, c.ownerId);
    const spend = await spendSnapshot()
      .then((v) => ({ ...v, enabled: spendEnabled(), error: null }))
      .catch(() => ({ enabled: spendEnabled(), error: "SPEND_LEDGER_UNAVAILABLE" }));
    return json({
      today: dayKey(),
      spend,
      settings,
      counts: collectionCounts(items),
      totalItems: items.length,
      sources: list.map((v) =>
        v.kind === "external" && xhsAccounts[v.brand]
          ? { ...v, enabled: true, profileId: xhsAccounts[v.brand].profileId }
          : v,
      ),
      runs: runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 14),
      ...paged,
      execution: executionLabel(latest, lease, settings.enabled),
      heartbeat,
      workerOnline: !!heartbeat && Date.now() - Date.parse(heartbeat.at) < 150000,
      archive: archive.map((v) => ({ id: v.id, title: v.title, brandName: v.brandName })),
      configured: {
        cloudDispatch: dispatchConfigured(),
        xhsAccounts: Object.keys(xhsAccounts),
        ds: !!process.env.RBB_KEY || !!heartbeat?.dsConfigured,
        mp: !!process.env.DAJIALA_KEY,
        xhs: !!process.env.AUSPEX_XHS_INGEST_TOKEN,
      },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  let release: (() => Promise<void>) | undefined;
  try {
    sameOrigin(request);
    const c = await archiveContext();
    if (!c.admin) throw Error("FORBIDDEN");
    const raw = await request.text();
    if (raw.length > 65536) throw Error("INVALID_FIELDS");
    const body = JSON.parse(raw),
      s = new CollectionStore(c.store, c.ownerId);
    if (body.action === "spend-settings")
      return json(await saveSpendSettings(Number(body.dailySpendCapCny), Number(body.version)));
    if (body.action === "settings") {
      const old = await s.settings();
      const settings = validateSettings({ ...body.settings, hour: 9, minute: 40 });
      const saved = await s.save("settings", settings, Number(body.version ?? old.version));
      await invalidateCollectionStatus();
      return json(saved);
    }
    if (body.action === "start") {
      await startRun(s, true);
      await invalidateCollectionStatus();
      if (await dispatchCollection()) return json({ state: "queued", cloud: true });
      return json(await observedTick(c.store, c.ownerId));
    }
    if (body.action === "step") return json(await observedTick(c.store, c.ownerId));
    // Read-only: what reverting automatic writes would change (optionally one case or since a time).
    if (body.action === "revert-plan")
      return json(
        await planRevert(
          s,
          c.repo,
          (e) =>
            (!body.itemId || e.itemId === body.itemId) &&
            (!body.caseId || e.caseId === body.caseId) &&
            (!body.since || e.at >= String(body.since)),
        ),
      );
    const lease = await s.lease();
    if (!lease) return json({ error: "采集正在处理当前材料，请稍后再操作" }, 409);
    release = () => s.release(lease.token);
    if (body.action === "source") return json(await saveSource(s, body.source));
    if (body.action === "revert") {
      const plan = (await planRevert(s, c.repo, (e) => e.requestId === String(body.requestId)))[0];
      if (!plan) throw Error("NOT_FOUND");
      if (plan.action !== "remove") return json(plan, 409);
      // The admin must confirm the version they reviewed; a newer case version means a new plan is needed.
      if (Number(body.baseVersion) !== plan.baseVersion)
        return json({ error: "回退计划已过期，请重新生成", code: "PLAN_STALE", plan }, 409);
      return json(await applyRevert(c.repo, plan, c.user.id));
    }
    if (body.action === "resume") {
      const r = await s.read<Run>("runs/" + safeId(body.id));
      if (!r) throw Error("NOT_FOUND");
      await s.save(
        "runs/" + r.id,
        {
          ...r,
          status: "queued",
          budgetBlock: undefined,
          ...(spendEnabled() ? { sourceRetries: resumedSourceRetries(r, await sources(s)) } : {}),
          message: "已重新排队",
          finishedAt: undefined,
        },
        r.version,
      );
      await s.release(lease.token);
      release = undefined;
      await invalidateCollectionStatus();
      if (await dispatchCollection()) return json({ state: "queued", cloud: true });
      return json(await observedTick(c.store, c.ownerId));
    }
    const id = safeId(body.id),
      item = await s.read<NewsItem>("items/" + id);
    if (!item) throw Error("NOT_FOUND");
    if (item.version !== body.version) throw Error("VERSION_CONFLICT");
    if (body.action === "image") {
      const index = Number(body.index);
      if (
        item.status !== "imported" ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= item.images.length ||
        !["approve", "reject"].includes(body.decision) ||
        !String(body.reason || "").trim()
      )
        throw Error("INVALID_FIELDS");
      const prior = item.imageResults?.find((i) => i.url === item.images[index]);
      if (!prior || !["review", "rejected"].includes(prior.status)) throw Error("INVALID_FIELDS");
      const reason = String(body.reason).slice(0, 1000);
      const result =
        body.decision === "reject"
          ? { status: "rejected", reason }
          : await collectImage(
              { ...item, imageCursor: index },
              c.repo,
              c.store,
              c.ownerId,
              new DeepSeekProvider(s),
              () => s.assertLease(lease.token),
              { reviewer: c.user.id, reason },
            );
      item.imageResults = item.imageResults!.map((i) =>
        i.url === item.images[index] ? { url: i.url, ...result } : i,
      );
    } else if (body.action === "reject") {
      if (!String(body.reason || "").trim()) throw Error("INVALID_FIELDS");
      if (item.status === "imported") throw Error("INVALID_FIELDS");
      item.status = "excluded";
      item.reason = String(body.reason).slice(0, 1000);
    } else if (body.action === "retry") {
      if (item.status === "imported" || item.status === "excluded") throw Error("INVALID_FIELDS");
      item.status = "queued";
      item.attempts = 0;
      item.nextRetry = undefined;
      item.reason = "管理员要求重试";
      item.verification = undefined;
    } else if (body.action === "approve") {
      const p = parseProposal(JSON.stringify(body.proposal));
      if (!p.calendar) throw Error("INVALID_FIELDS");
      if (item.status === "imported") throw Error("VERSION_CONFLICT");
      const record = await importItem(
        c.repo,
        c.ownerId,
        item,
        p,
        c.user.id,
        body.targetId ? safeId(body.targetId) : undefined,
      );
      item.proposal = p;
      item.caseId = record.id;
      item.status = "imported";
      await markXhsCommitted(c.repo, item, record.id);
      item.reason = "管理员核对并确认";
      item.imageState = item.images.length ? "pending" : "missing";
    } else throw Error("INVALID_FIELDS");
    item.reviewer = body.action === "retry" ? undefined : c.user.id;
    item.reviewedAt = new Date().toISOString();
    return json(await s.save("items/" + id, item, item.version));
  } catch (e) {
    return failure(e);
  } finally {
    if (release) await release();
  }
}
