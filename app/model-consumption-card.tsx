import type { StoredProviderUsage } from "../shared/provider-metering";
import {
  canonicalModel,
  MODEL_PRICES,
  modelLabel,
  PRICE_CHECKED_AT,
  PRICE_SOURCE,
} from "../shared/model-pricing";
import styles from "./(legacy)/admin/admin.module.css";

const money = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const displayCost = (nanoCny: number) => money.format(nanoCny / 1_000_000_000);

export function ModelConsumptionCard({
  usage,
  model,
}: {
  usage: StoredProviderUsage["deepseek"] | null;
  model: string;
}) {
  const priced = usage?.costedRequests || 0;
  const unpriced = Math.max(0, (usage?.requests || 0) - priced);
  const min = usage?.minNanoCny || 0;
  const max = usage?.maxNanoCny || 0;
  const price = MODEL_PRICES[canonicalModel(model)];
  const metric = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("zh-CN"));
  const lower = displayCost(min),
    upper = displayCost(max);
  const amount =
    !usage || (!priced && unpriced) ? "—" : lower === upper ? upper : `${lower} – ${upper}`;
  return (
    <article
      className={styles.providerCard}
      data-state={usage ? "available" : "unavailable"}
      aria-label="DeepSeek 消耗"
    >
      <header className={styles.providerIdentity}>
        <div>
          <span className={styles.providerMark} aria-hidden="true">
            <svg viewBox="0 0 40 32" fill="none">
              <path
                d="M4 13C9 7 20 7 28 13l2 1c1-5 4-8 9-9-1 4-3 7-6 9 3 0 5 1 7 3-4 3-8 3-11 1-2 7-8 11-15 10C6 27 2 22 2 15c2 2 4 3 7 3-2-1-4-3-5-5Z"
                fill="currentColor"
              />
              <path d="M17 22c0 4 3 6 7 6-1-3-3-5-7-6Z" fill="currentColor" />
              <circle cx="10" cy="15" r="1.4" fill="white" />
              <path
                d="M6 22c3 2 6 3 10 2"
                stroke="white"
                strokeOpacity=".7"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <div>
            <strong>DeepSeek</strong>
            <small>{modelLabel(model)} · 当前模型</small>
          </div>
        </div>
        <span className={styles.providerState}>{usage ? "预估" : "暂不可用"}</span>
      </header>
      <div className={`${styles.providerHeadline} ${styles.costHeadline}`}>
        <span>今日本站预估消耗</span>
        <strong>{amount}</strong>
        <small>
          {usage
            ? `计价覆盖 ${priced.toLocaleString("zh-CN")} / ${usage.requests.toLocaleString("zh-CN")} 次请求`
            : "暂时无法读取用量，请刷新重试"}
        </small>
        {unpriced > 0 && (
          <small>
            {unpriced.toLocaleString("zh-CN")} 次未计价；预算占位{" "}
            {displayCost(usage?.unpricedNanoCny || unpriced * 100_000_000)}，不代表实际扣费。
          </small>
        )}
        {!!usage?.toolRequests && (
          <small>
            其中工具端点 {usage.toolRequests} 次；可能已收费的中断请求 {usage.abortedRequests || 0}{" "}
            次。
          </small>
        )}
        {min !== max && <small>缓存明细或节假日日历不完整，金额为估算值。</small>}
      </div>
      <div className={styles.providerFacts}>
        <div>
          <span>今日 Token</span>
          <strong>{metric(usage?.totalTokens)}</strong>
        </div>
        <div>
          <span>输入 / 输出</span>
          <strong>
            {metric(usage?.promptTokens)}
            <i>/</i>
            {metric(usage?.completionTokens)}
          </strong>
        </div>
        <div>
          <span>模型与工具请求</span>
          <strong>{metric(usage?.requests)}</strong>
        </div>
      </div>
      <details className={styles.costDetails}>
        <summary>计价依据 · 人民币</summary>
        {price ? (
          <>
            <p>
              每百万 Token：缓存命中输入 ¥{price.hit}，未命中输入 ¥{price.miss}，输出 ¥
              {price.output}；空闲时段半价。
            </p>
            <p>
              北京时间周一至周五（节假日除外）09:00–12:00、14:00–18:00
              为高峰；其他时段为空闲。按请求开始时间估算。
            </p>
          </>
        ) : (
          <p>当前模型尚无已核查的公开单价，只统计调用次数和 Token。</p>
        )}
        <p>
          Search / Fetch：成功且有结果的请求每次 ¥0.005；空结果或明确 HTTP
          失败不计费。无法确认结果的中断请求仍按未计价占位。
        </p>
        <p>
          每次请求使用对应模型和时段的价格保存估算，切换模型不会重算旧金额。企业合同折扣以实际账单为准。
        </p>
        <p>
          <a href={PRICE_SOURCE} target="_blank" rel="noreferrer">
            官方定价
          </a>{" "}
          · 核查于 {PRICE_CHECKED_AT}，价格调整后需更新。计价明细上线前的记录不追溯估价。
        </p>
      </details>
    </article>
  );
}
