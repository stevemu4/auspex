import Link from "next/link";
import { shanghaiDate } from "../../lib/opportunities/events-model";
import { groupBy, plusDays } from "../../lib/uplift/types";
import { levels, mechanisms, eventKinds } from "../../lib/uplift/register";
import {
  registry,
  projectStats,
  actualGmv,
  interval,
  impactSignals,
  projectFlags,
} from "../../lib/uplift/campaign-model";
import { head, readScores } from "../../lib/uplift/sales-store";
import { corrected, salesIndex, fitsScope } from "../../lib/uplift/yoy";
import {
  merchEconomics,
  ipRadar,
  caseSignals,
  rhythm,
  mechanismComparison,
} from "../../lib/uplift/planning";
import { horizons } from "../../lib/uplift/benchmarks-schema";
import { notes, entryHash } from "../../lib/uplift/operations";
import { EntryForm, TargetFile, NoteForm, type FormField } from "./actions";
import { Empty, Table, pct, money, opts, url } from "./display";
import type { PageCtx, Query } from "./field-views";
import s from "./uplift.module.css";
const campaignForm: FormField[] = [
  { key: "name", label: "项目名称", required: true },
  { key: "level", label: "项目级别", options: opts(levels), required: true },
  { key: "launchDate", label: "上线日", type: "date", required: true },
  { key: "endDate", label: "结束日", type: "date" },
  { key: "scope", label: "统计范围", placeholder: "全国、华南大区或具体城市", required: true },
  { key: "mechanics", label: "机制（多项用顿号分隔）", placeholder: mechanisms.join("、") },
  { key: "ip", label: "合作 IP" },
  { key: "product", label: "产品线或时令主题" },
  { key: "note", label: "备注" },
  ...[7, 30, 90].map((n) => ({
    key: "skuGmv" + n,
    label: "项目 SKU 上线 " + n + " 天实际 GMV（元，可选）",
    type: "number",
  })),
  { key: "skuGmvScope", label: "SKU 实绩统计范围" },
  { key: "skuGmvSource", label: "SKU 实绩依据（BI 报表及核对日期）" },
];
const num = (key: string, label: string): FormField => ({ key, label, type: "number" });
const noYoY = "缺少同店去年同期、上线前 28 天或完整观察期，暂不输出校正效果。";
function Curve({ values }: { values: (number | null | undefined)[] }) {
  const available = values.filter((v): v is number => v != null);
  if (!available.length) return <small>待补数据</small>;
  const low = Math.min(0, ...available),
    h = Math.max(0.01, Math.max(0, ...available) - low);
  const y = (v: number) => 35 - ((v - low) / h) * 27;
  return (
    <svg width="100" height="40" viewBox="0 0 100 40" aria-label="上线后四周营业额效果">
      <path d={"M4 " + y(0) + "H96"} stroke="currentColor" opacity=".25" />
      {values.map((v, i) =>
        v == null ? null : (
          <g key={i}>
            <title>
              第 {i + 1} 周 {pct(v)}
            </title>
            {i > 0 && values[i - 1] != null && (
              <line
                x1={6 + 28 * (i - 1)}
                x2={6 + 28 * i}
                y1={y(values[i - 1]!)}
                y2={y(v)}
                stroke="currentColor"
                strokeWidth="2"
              />
            )}
            <circle cx={6 + i * 28} cy={y(v)} r="2.5" fill="currentColor" />
          </g>
        ),
      )}
    </svg>
  );
}
export async function BusinessViews({ ctx, view, q }: { ctx: PageCtx; view: string; q: Query }) {
  const today = shanghaiDate();
  if (view === "slots") {
    const [events, cases] = await Promise.all([registry(ctx, "ipEvents"), ctx.repo.list()]);
    const all = ipRadar(events, caseSignals(cases), today);
    const filtered = q.ip ? all.filter((e) => e.ip.toLowerCase() === q.ip!.toLowerCase()) : all;
    return (
      <>
        <EntryForm
          group="ipEvents"
          rows={events}
          title="登记 IP 事件或实际接洽日"
          fields={[
            { key: "ip", label: "IP 名称", required: true },
            { key: "kind", label: "事件类型", options: opts(eventKinds), required: true },
            { key: "eventDate", label: "事件日", type: "date", required: true },
            { key: "confirmed", label: "状态", options: opts(["已确认", "待核"]), required: true },
            { key: "level", label: "计划项目级别", options: opts(levels), required: true },
            num("negotiationWeeks", "洽谈周数（S 级默认 16，其他默认 12）"),
            num("productionWeeks", "周边制作周数（默认 8）"),
            num("leadDays", "无历史匹配时的竞品提前天数（默认 7）"),
            { key: "contactDate", label: "实际开始接洽日", type: "date" },
            { key: "sourceTitle", label: "来源名称", required: true },
            { key: "sourceUrl", label: "来源链接", required: true, type: "url" },
          ]}
        />
        <section className={s.card}>
          <h2>现在该接洽</h2>
          {filtered.filter((e) => e.due).length ? (
            filtered
              .filter((e) => e.due)
              .map((e) => (
                <p key={e.id}>
                  {e.ip} · 建议 {e.start} 开始
                </p>
              ))
          ) : (
            <Empty>暂无已到建议接洽日的已确认事件。</Empty>
          )}
        </section>
        <section className={s.card}>
          <h2>未来六个月{q.ip ? " · " + q.ip : ""}</h2>
          <Table
            cols={[
              "IP / 事件",
              "确认状态",
              "事件日 / 建议接洽日",
              "周期依据",
              "近两年茶饮合作",
              "实际接洽偏差",
            ]}
            rows={filtered.map((e) => [
              <a key={e.id} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">
                {e.ip} · {e.kind} ↗
              </a>,
              e.confirmed,
              e.eventDate + " / " + e.start,
              `提前 ${e.lead} 天（${e.leadSamples ? e.leadSamples + " 个历史样本" : "暂用默认"}），洽谈 ${e.talk} 周，制作 ${e.make} 周`,
              e.competition.length
                ? e.competition.map((c) => (
                    <Link key={c.id} href={"/c/" + c.id}>
                      {c.brand} · {c.date}　
                    </Link>
                  ))
                : "暂无匹配案例",
              e.contactLag === null
                ? "待登记"
                : e.contactLag > 0
                  ? `晚于建议 ${e.contactLag.toFixed(1)} 周`
                  : e.contactLag < 0
                    ? `提前 ${Math.abs(e.contactLag).toFixed(1)} 周`
                    : "按建议节点接洽",
            ])}
          />
          <p>同 IP 的历史合作用于提示排他核查；实际授权范围请向权利方确认。</p>
        </section>
      </>
    );
  }
  const [projects, rec] = await Promise.all([
    registry(ctx, "campaigns"),
    head(ctx.store, ctx.user.id),
  ]);
  const region = rec?.summary.region || "",
    rows = await readScores(ctx.store, ctx.user.id, rec),
    index = salesIndex(rows);
  const project = projects.find((r) => r.id === q.project) || projects.at(-1),
    stats = projects.map((p) => projectStats(p, index, region)),
    selected = stats.find((p) => p.id === project?.id);
  const projectNav = (
    <div className={s.choices}>
      {projects.map((p) => (
        <Link
          aria-current={p.id === project?.id ? "page" : undefined}
          key={p.id}
          href={url(view, { project: p.id })}
        >
          {p.fields.name}
        </Link>
      ))}
    </div>
  );
  const edit = (
    <EntryForm
      group="campaigns"
      rows={projects}
      title="登记或编辑林里项目"
      fields={campaignForm}
      initial={{ scope: region || "华南大区" }}
    />
  );
  if (view === "rhythm") {
    const archive = (await ctx.repo.list()).filter((c) => !q.brand || c.brandId === q.brand),
      cases = caseSignals(archive);
    const pred = rhythm(caseSignals(archive, true), projects, today);
    const impacts = impactSignals(cases, index, region)
      .filter((c) => c.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date));
    const impactGroups = [...groupBy(impacts, (c) => c.brand + " · " + c.theme)];
    return (
      <>
        <section className={s.card}>
          <h2>未来八周 · 可能重复的竞品动作</h2>
          <p>
            同品牌在前两年的同月均有同主题、同类型的动作时标高，只出现一年标中。参考日期来自历史案例。
          </p>
          <Table
            cols={["参考窗口", "品牌 / 主题", "概率", "历史证据", "林里撞档"]}
            rows={pred.map((p) => [
              p.when,
              p.brand + " · " + p.theme,
              p.high ? "高" : "中",
              p.evidence.map((c) => (
                <Link key={c.id} href={"/c/" + c.id}>
                  {c.date} {c.kind} · {c.title}　
                </Link>
              )),
              p.collisions.map((c) => c.name + " · " + c.advice).join("；") || "暂无已登记项目",
            ])}
          />
        </section>
        <section className={s.card}>
          <h2>竞品上线后的同城表现</h2>
          <p>
            展示已记载上线日、覆盖地明确的案例。全国活动按已导入区域的同店样本观察，重叠活动也可能影响表现。
          </p>
          <Table
            cols={["案例", "范围", "上线日", "首周效果", "次周效果"]}
            rows={impacts.slice(0, 100).map((c) => [
              <Link key={c.id} href={"/c/" + c.id}>
                {c.title}
              </Link>,
              c.city,
              c.date,
              pct(c.first),
              pct(c.second),
            ])}
          />
          <h3>同类动作的冲击系数</h3>
          <Table
            cols={["品牌 / 动作", "完整样本", "首周均值", "次周均值"]}
            rows={impactGroups.map(([k, g]) => {
              const valid = g.filter((c) => c.first !== null && c.second !== null);
              return [
                k,
                valid.length,
                valid.length < 3
                  ? "样本不足"
                  : pct(valid.reduce((s, c) => s + c.first!, 0) / valid.length),
                valid.length < 3
                  ? "样本不足"
                  : pct(valid.reduce((s, c) => s + c.second!, 0) / valid.length),
              ];
            })}
          />
        </section>
      </>
    );
  }
  if (view === "benchmarks") {
    const candidates = caseSignals(await ctx.repo.list());
    const launches = candidates.filter((c) => c.city);
    const filtered = stats.filter(
      (p) =>
        (!q.level || p.level === q.level) &&
        (!q.mechanic || p.mechanics.split(/[、,，]/).includes(q.mechanic)) &&
        (!q.ip || (q.ip === "有") === !!p.ip) &&
        (!q.season || String(Math.ceil(Number(p.launchDate.slice(5, 7)) / 3)) === q.season),
    );
    return (
      <>
        {edit}
        <section className={s.card}>
          <h2>林里项目基准</h2>
          <form className={s.filters}>
            <input type="hidden" name="view" value="benchmarks" />
            {[
              ["level", "级别", levels],
              ["mechanic", "机制", mechanisms],
              ["ip", "合作 IP", ["有", "无"]],
              ["season", "季度", ["1", "2", "3", "4"]],
            ].map(([k, label, options]) => (
              <label key={String(k)}>
                {label}
                <select name={String(k)} defaultValue={q[String(k)] || ""}>
                  <option value="">全部</option>
                  {(options as string[]).map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            ))}
            <button>筛选</button>
          </form>
          <Table
            cols={["周期", "有校正结果项目", "低值 / 中位 / 高值"]}
            rows={horizons.map((n) => {
              const a = interval(filtered.map((p) => p.horizons[n]?.rates.sales));
              return [
                n + " 天",
                a.n,
                a.n ? [a.low, a.mid, a.high].map(pct).join(" / ") : "缺完整同期样本",
              ];
            })}
          />
          <a download="auspex-benchmarks.json" href="/api/uplift/benchmarks">
            下载 auspex-benchmarks.json ↓
          </a>
        </section>
        <section className={s.card}>
          <h2>项目目标对账</h2>
          <p>
            竞品上新共 {candidates.length} 条，其中 {candidates.length - launches.length}{" "}
            条因适用地区未知或冲突未纳入同范围对照。同期动作仅供排查，不能据此判断销量变化的原因。
          </p>
          <p>
            测算台可指定项目 SKU 或全店营业额口径。项目 SKU 实绩可在项目登记里填写 BI
            汇总及依据；全店实绩取同范围的门店日销。
          </p>
          <TargetFile versions={Object.fromEntries(projects.map((p) => [p.id, p.version]))} />
          <Table
            cols={["项目", "周期", "目标 GMV", "实际 GMV", "达成率", "偏差线索"]}
            rows={projects.flatMap((c) => {
              const targets = JSON.parse(c.fields.targets || "{}");
              return horizons.map((n) => {
                const value = actualGmv(rows, c, n, region);
                const sku = c.fields.targetBasis !== "store_gmv",
                  manual = c.fields["skuGmv" + n];
                const comparable = sku
                  ? c.fields.skuGmvScope === c.fields.scope
                  : c.fields.scope !== "全国" || region === "全国";
                const actual = sku
                  ? comparable &&
                    manual &&
                    c.fields.skuGmvSource &&
                    plusDays(c.fields.launchDate, n - 1) <= today
                    ? Math.round(Number(manual) * 100)
                    : null
                  : comparable
                    ? value
                    : null;
                const ratio = actual !== null && targets[n] ? actual / 100 / targets[n] : null;
                return [
                  c.fields.name,
                  n + " 天",
                  targets[n]
                    ? targets[n].toLocaleString() + " · " + (sku ? "项目 SKU" : "全店")
                    : "未导入",
                  money(actual),
                  pct(ratio),
                  ratio !== null && Math.abs(ratio - 1) > 0.2 ? (
                    <div>
                      <Link href={url("play", { project: c.id })}>
                        疑似断货 {new Set(projectFlags(rows, c, region).map((f) => f.store)).size}{" "}
                        家 · 查看核实记录
                      </Link>
                      <small>
                        首周单量 {pct(stats.find((p) => p.id === c.id)?.weeks[0]?.rates.orders)} /
                        客单 {pct(stats.find((p) => p.id === c.id)?.weeks[0]?.rates.ticket)}
                      </small>
                      <Link href={url("rhythm")}>
                        同期同范围竞品动作{" "}
                        {
                          launches.filter(
                            (e) =>
                              e.date >= c.fields.launchDate &&
                              e.date <= plusDays(c.fields.launchDate, n - 1) &&
                              (e.city === "全国" ||
                                c.fields.scope === e.city ||
                                rows.some(
                                  (r) =>
                                    r.city.replace(/市$/, "") === e.city.replace(/市$/, "") &&
                                    fitsScope(r.city, c.fields.scope, region),
                                )),
                          ).length
                        }{" "}
                        条
                      </Link>
                    </div>
                  ) : !comparable ? (
                    sku ? (
                      "待核对 SKU 范围及实绩"
                    ) : (
                      "统计范围不一致"
                    )
                  ) : (
                    "—"
                  ),
                ];
              });
            })}
          />
        </section>
        <section className={s.card}>
          <h2>竞品公开披露</h2>
          <p>按披露方、周期和覆盖范围单独查看。</p>
          <Link href="/opportunities?view=results">查看玩法成效的原始披露 →</Link>
        </section>
      </>
    );
  }
  if (view === "merch") {
    const [items, signals] = await Promise.all([registry(ctx, "items"), registry(ctx, "signals")]);
    const itemFields: FormField[] = [
      {
        key: "campaignId",
        label: "林里项目",
        required: true,
        options: projects.map((p) => ({ value: p.id, label: p.fields.name })),
      },
      { key: "name", label: "周边名称", required: true },
      { key: "method", label: "获取方式" },
      { key: "sku", label: "套餐 / 加价购 SKU" },
      num("acquireCost", "获取成本（元）"),
      num("unitCost", "单件成本（元）"),
      num("quantity", "首批数量"),
      num("plannedDays", "计划销售天数"),
      num("skuUnits", "SKU 实销件数（同范围）"),
      num("sellingDays", "SKU 观测天数"),
      num("rate", "到手率（0–1）"),
      num("margin", "毛利率（0–1）"),
      num("buffer", "首批缓冲倍数（默认 1.2）"),
      num("selloutRatio", "偏快阈值（默认 0.5）"),
      num("highPremium", "溢价上阈值（默认 2）"),
      num("lowPremium", "溢价下阈值（默认 1）"),
    ];
    itemFields.find((f) => f.key === "acquireCost")!.required = true;
    return (
      <>
        {edit}
        <EntryForm group="items" title="登记林里周边和 SKU 实销" rows={items} fields={itemFields} />
        {items.length > 0 && (
          <EntryForm
            group="signals"
            title="录入二手挂牌价"
            rows={signals}
            fields={[
              {
                key: "itemId",
                label: "周边",
                required: true,
                options: items.map((i) => ({ value: i.id, label: i.fields.name })),
              },
              { key: "price", label: "挂牌价（元）", type: "number", required: true },
              { key: "observedDate", label: "观察日", type: "date", required: true },
              { key: "sourceUrl", label: "挂牌链接", type: "url", required: true },
            ]}
          />
        )}
        {items.length === 0 && (
          <Empty>
            先在上方登记林里项目的周边、获取成本和 SKU。手动挂牌观察可先积累，ROI
            需要同期校正和成本资料。
          </Empty>
        )}
        {items.map((i) => {
          const project = projects.find((p) => p.id === i.fields.campaignId);
          if (!project) return null;
          const f = project.fields,
            days = f.endDate
              ? 1 + (Date.parse(f.endDate) - Date.parse(f.launchDate)) / 86400000
              : 0;
          const delta =
            days > 0 && days <= 366
              ? (corrected(index, f.launchDate, 0, days, f.scope, region)?.delta ?? null)
              : null;
          const econ = merchEconomics(i, signals);
          const others = items.filter((it) => it.fields.campaignId === project.id),
            complete = others.every(
              (it) =>
                it.fields.unitCost &&
                it.fields.quantity &&
                it.fields.skuUnits !== undefined &&
                it.fields.skuUnits !== "",
            );
          const totalCost = complete
            ? others.reduce(
                (sum, it) => sum + Number(it.fields.unitCost) * Number(it.fields.quantity),
                0,
              )
            : 0;
          const ratesAgree = others.every(
            (o) =>
              o.fields.rate &&
              o.fields.margin &&
              Number(o.fields.rate) === Number(i.fields.rate) &&
              Number(o.fields.margin) === Number(i.fields.margin),
          );
          const roi =
            delta !== null &&
            totalCost > 0 &&
            ratesAgree &&
            (f.scope !== "全国" || region === "全国")
              ? ((delta / 100) * Number(i.fields.rate) * Number(i.fields.margin)) / totalCost
              : null;
          const week = stats.find((p) => p.id === project.id)?.weeks[0];
          return (
            <article className={s.card} key={i.id}>
              <small>{f.name} · 林里自家周边</small>
              <h2>{i.fields.name}</h2>
              <dl className={s.facts}>
                {[
                  [
                    "项目毛利回收倍数",
                    roi !== null ? roi.toFixed(2) + " 倍" : "待核对同期、SKU、成本和项目统一费率",
                  ],
                  ["所有首批周边成本", totalCost ? totalCost.toLocaleString() + " 元" : "待补齐"],
                  ["SKU 销量", i.fields.skuUnits || "待补"],
                  ["按日均消耗估算售罄", econ.stockDays ? econ.stockDays.toFixed(1) + " 天" : "—"],
                  [
                    "挂牌价中位数 / 获取成本",
                    econ.price === null
                      ? "待录入"
                      : econ.price +
                        " / " +
                        i.fields.acquireCost +
                        " 元（" +
                        econ.signals +
                        " 条）",
                  ],
                  ["挂牌溢价", econ.premium !== null ? econ.premium.toFixed(2) + " 倍" : "—"],
                  [
                    "首周客单效果 / 单量效果",
                    pct(week?.rates.ticket) + " / " + pct(week?.rates.orders),
                  ],
                  [
                    "疑似断货门店",
                    new Set(projectFlags(rows, project, region).map((f) => f.store)).size,
                  ],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {econ.suggested && <p>下次可评估首批 {econ.suggested.toLocaleString()} 件。</p>}
              {econ.remark && <p>{econ.remark}</p>}
              {week?.rates.ticket != null &&
                week.rates.ticket > 0 &&
                week.rates.orders != null &&
                week.rates.orders <= 0 && <p>客单上升而订单未增，可评估加价购。</p>}
              <small>
                项目校正增量 × 到手率 × 毛利率 ÷ 项目全部周边首批成本；挂牌价仅代表卖方报价。
              </small>
            </article>
          );
        })}
      </>
    );
  }
  const noteMap = new Map((await notes(ctx, "stock")).map((n) => [n.id, n]));
  const flags = project ? projectFlags(rows, project, region) : [];
  const motiveData = project
    ? (await registry(ctx, "motives")).filter((m) => m.fields.campaignId === project.id)
    : [];
  return (
    <>
      {edit}
      <section className={s.card}>
        <h2>项目后劲 · 上线后四周</h2>
        <Table
          cols={["项目", "级别 / 上线日", "营业额走势", "首周营业额", "第三周营业额", "保持率"]}
          rows={stats.map((p) => [
            <Link key={p.id} href={url("play", { project: p.id })}>
              {p.name}
            </Link>,
            p.level + " · " + p.launchDate,
            <Curve key={p.id + "-trend"} values={p.weeks.map((w) => w?.rates.sales)} />,
            pct(p.weeks[0]?.rates.sales),
            pct(p.weeks[2]?.rates.sales),
            pct(p.retention),
          ])}
        />
      </section>
      {projectNav}
      {selected && (
        <section className={s.card}>
          <h2>{selected.name}</h2>
          {!selected.weeks.some(Boolean) && <p>{noYoY} 去年对应日按 364 天对齐。</p>}
          <Table
            cols={["观察期", "同店数", "营业额", "订单", "客单", "到店营业额", "外卖营业额"]}
            rows={selected.weeks.map((w, i) => [
              "第 " + (i + 1) + " 周",
              w?.cohort ?? "—",
              ...(["sales", "orders", "ticket", "dine", "delivery"] as const).map((k) =>
                pct(w?.rates[k]),
              ),
            ])}
          />
          <h3>消费者行为记录</h3>
          {motiveData.length ? (
            motiveData.map((m) => (
              <p key={m.id}>
                {m.fields.fact}　
                <a href={m.fields.sourceUrl} target="_blank" rel="noopener noreferrer">
                  {m.fields.sourceTitle} ↗
                </a>
              </p>
            ))
          ) : (
            <Link href="/opportunities?view=motives">去复访动机关联项目 →</Link>
          )}
        </section>
      )}
      <section className={s.card}>
        <h2>疑似断货或停卖</h2>
        <p>同城处于常态，门店连续至少两天低于校正基准的 70%。实际原因由门店核实。</p>
        <Table
          cols={["门店", "城市", "起止日期", "持续", "核实记录"]}
          rows={flags.map((f) => {
            const id = entryHash(project!.id, f.store, f.first),
              n = noteMap.get(id);
            return [
              f.store,
              f.city,
              f.first + " 至 " + f.last,
              f.days + " 天",
              <div key={id}>
                {n?.fields.reason}
                <NoteForm id={id} bucket="stock" version={n?.version ?? 0} values={n?.fields} />
              </div>,
            ];
          })}
        />
      </section>
      <section className={s.card}>
        <h2>机制对比</h2>
        <Table
          cols={["机制", "有 / 无项目样本", "有机制 · 首周 / 保持率", "无机制 · 首周 / 保持率"]}
          rows={mechanismComparison(stats).map((m) => [
            m.tag,
            m.groups.map((g) => g.n).join(" / "),
            ...m.groups.map((g) =>
              g.n >= 3 ? pct(g.first) + " / " + pct(g.retention) : "样本不足（至少 3 个）",
            ),
          ])}
        />
      </section>
    </>
  );
}
