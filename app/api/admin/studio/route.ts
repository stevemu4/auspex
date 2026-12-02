import { archiveContext, json } from "../../../../lib/archive/access";
import { previewEnabled } from "../../../../lib/archive/store";
import { adminConfig, readConfig, nextConfig, settingsKey } from "../../../../lib/studio/settings";
import { inputJSON, studioError } from "../../../../lib/studio/http";
import { lockPlanJob } from "../../../../shared/plan-execution";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { readProviderUsageDay, shanghaiUsageDate } from "../../../../shared/provider-metering";
import { studioEstimate } from "../../../../lib/studio/pricing";
export const dynamic = "force-dynamic";
async function admin() {
  const c = await archiveContext();
  if (!c.admin) throw Error("FORBIDDEN");
  return c;
}
export async function GET(r: Request) {
  try {
    const { store } = await admin(),
      day = new URL(r.url).searchParams.get("day");
    if (day !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > shanghaiUsageDate())
        throw Error("INVALID_FIELDS");
      const end = Date.parse(day + "T00:00:00Z");
      if (!Number.isFinite(end) || new Date(end).toISOString().slice(0, 10) !== day)
        throw Error("INVALID_FIELDS");
      const cfg = await readConfig(store);
      const readDay = async (day: string) => {
        if (previewEnabled()) {
          const today = shanghaiUsageDate();
          return day === today
            ? [
                {
                  at: Date.parse(day + "T09:30:00+08:00"),
                  account: "演示账号",
                  mode: "text",
                  model: "gpt-6.2-sol",
                  outcome: "ok",
                  input: 1500,
                  output: 400,
                  images: 0,
                  estimate: 56000000,
                  basis: "调用时费率",
                  reserved: 56000000,
                },
                {
                  at: Date.parse(day + "T10:00:00+08:00"),
                  account: "演示访客",
                  mode: "image",
                  model: "自定义模型",
                  outcome: "ok",
                  input: 1800,
                  output: 350,
                  images: 1,
                  estimate: null,
                  basis: "待计价",
                  reserved: 2000000000,
                },
              ]
            : [];
        }
        const events = (await readProviderUsageDay(day)).events;
        return events
          .flatMap((e) => {
            if (!("call" in e) || e.call.provider !== "openai" || !e.studio) return [];
            const a = e.call.attribution;
            const input = e.studio.usageReported ? (e.studio.promptTokens ?? null) : null,
              output = e.studio.usageReported ? (e.studio.completionTokens ?? null) : null;
            const recorded = e.studio.estimateNanoCny;
            const current =
              e.call.outcome === "ok"
                ? studioEstimate(cfg, e.call.model, input, output, e.studio.images)
                : null;
            return [
              {
                at: e.call.startedAt,
                estimate: recorded ?? current,
                basis:
                  recorded != null ? "调用时费率" : current != null ? "按当前费率试算" : "待计价",
                reserved: e.studio.unpricedNanoCny,
                account: a?.kind === "account" ? a.accountId : "",
                mode: e.studio.mode,
                model: e.call.model,
                outcome: e.call.outcome,
                input: e.studio.usageReported ? e.studio.promptTokens : null,
                output: e.studio.usageReported ? e.studio.completionTokens : null,
                images: e.studio.images,
              },
            ];
          })
          .sort((a, b) => b.at - a.at);
      };
      const rows = await readDay(day);
      if (new URL(r.url).searchParams.get("trend") !== "1") return json({ rows });
      const series = [];
      for (let i = 6; i >= 0; i--) {
        const date = new Date(end - i * 86400000).toISOString().slice(0, 10);
        const daily = i === 0 ? rows : await readDay(date);
        const cost = daily.reduce((n, r) => n + (r.estimate ?? 0), 0);
        series.push({
          date,
          usage: {
            requests: daily.length,
            costedRequests: daily.filter((r) => r.estimate != null).length,
            minNanoCny: cost,
            maxNanoCny: cost,
            promptTokens: daily.reduce((n, r) => n + (r.input ?? 0), 0),
            completionTokens: daily.reduce((n, r) => n + (r.output ?? 0), 0),
            totalTokens: daily.reduce((n, r) => n + (r.input ?? 0) + (r.output ?? 0), 0),
          },
        });
      }
      return json({ rows, series });
    }
    return json(adminConfig(await readConfig(store)));
  } catch (e) {
    return studioError(e);
  }
}
export async function POST(r: Request) {
  try {
    const { store } = await admin(),
      input = await inputJSON(r);
    const release = previewEnabled()
      ? async () => {}
      : await lockPlanJob(atomicBlobStore(), "studio", "settings", Date.now(), 30000);
    try {
      const cfg = nextConfig(await readConfig(store), input);
      await store.put(settingsKey, cfg);
      return json(adminConfig(cfg));
    } finally {
      await release();
    }
  } catch (e) {
    return studioError(e);
  }
}
