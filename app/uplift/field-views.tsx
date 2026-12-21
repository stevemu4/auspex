import Link from "next/link";
import { archiveContext } from "../../lib/archive/access";
import {
  coveredThrough,
  schedule,
  venueModel,
  forecastCards,
  previewHash,
  withFrozenCards,
  autoReason,
  snapshots,
  notes,
  entryHash,
  reviewRows,
} from "../../lib/uplift/operations";
import { head, readScores, receipts } from "../../lib/uplift/sales-store";
import { venueKinds } from "../../lib/uplift/register";
import { cityKey, shanghaiDate } from "../../lib/opportunities/events-model";
import { holidays } from "../../lib/uplift/params";

import { ImportSales, FreezeActions, EntryForm, NoteForm } from "./actions";
import { DateLabel, Stat, Empty, Table, money, pct, opts, url } from "./display";
import s from "./uplift.module.css";
export type PageCtx = Awaited<ReturnType<typeof archiveContext>>;
export type Query = Record<string, string | undefined>;
export async function FieldViews({ ctx, view, q }: { ctx: PageCtx; view: string; q: Query }) {
  const rec = await head(ctx.store, ctx.user.id),
    today = shanghaiDate(),
    end = coveredThrough(rec);
  if (view === "data") {
    const imports = await receipts(ctx.store, ctx.user.id);
    return (
      <>
        <div className={s.metrics}>
          <Stat
            name="当前数据版本"
            value={rec ? "V" + rec.version : "未导入"}
            detail={rec?.summary.region}
          />
          <Stat name="覆盖月份" value={rec?.parts.length ?? 0} detail={end ? "截至 " + end : ""} />
          <Stat
            name="门店日"
            value={rec?.parts.reduce((n, p) => n + p.days, 0).toLocaleString() ?? "—"}
          />
        </div>
        <div className={s.grid2}>
          <ImportSales version={rec?.version ?? 0} />
          <section className={s.card}>
            <h2>月份覆盖</h2>
            {!rec ? (
              <Empty>导入后，这里会显示有数据的月份和门店数。</Empty>
            ) : (
              <div className={s.months}>
                {rec.parts.map((p) => (
                  <div key={p.month}>
                    <b>{p.month}</b>
                    <span>{p.stores} 家店</span>
                    <small>{p.days.toLocaleString()} 个门店日</small>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
        <section className={s.card}>
          <h2>导入回执</h2>
          <Table
            cols={["版本", "导入时间（上海）", "大区 / 日期", "门店", "营业额（元）", "合计核对"]}
            rows={imports.map((r) => [
              "V" + r.version,
              new Date(r.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }),
              r.summary.region + " · " + r.summary.start + " 至 " + r.summary.end,
              r.summary.stores,
              money(r.summary.total, 2),
              r.summary.biTotal !== null ? "门店、渠道、BI 总表一致" : "门店与渠道一致",
            ])}
          />
        </section>
      </>
    );
  }
  const rows = await readScores(ctx.store, ctx.user.id, rec);
  if (view === "review") {
    const records = reviewRows(await snapshots(ctx), await notes(ctx, "reviews"), rows),
      done = records.filter((r) => r.excess !== null);
    const hit = done.filter((r) => r.verdict === "命中区间").length;
    const avg = (acted: boolean) => {
      const a = done.filter(
        (r) => r.feedback && (r.feedback.fields.actions !== "没有调整") === acted,
      );
      return a.length
        ? money(a.reduce((n, r) => n + r.excess!, 0) / a.length) + " 元（" + a.length + " 店次）"
        : "暂无回填";
    };
    return (
      <>
        <div className={s.metrics}>
          <Stat
            name="预判命中率"
            value={pct(done.length ? hit / done.length : null)}
            detail={hit + " / " + done.length + " 个已对账店次"}
          />
          <Stat
            name="累计实绩高于基准"
            value={done.length ? money(done.reduce((n, r) => n + r.excess!, 0)) + " 元" : "—"}
          />
          <Stat
            name="行动 / 未行动平均增量"
            value={
              <small>
                {avg(true)} / {avg(false)}
              </small>
            }
            detail="按已回填店次分组，不能单独归因为门店动作"
          />
        </div>
        {records.length ? (
          records.map((r) => (
            <article className={s.card} key={r.snap.id}>
              <small>
                {r.snap.date} · {r.snap.title}
              </small>
              <h2>{r.snap.store}</h2>
              <b>{r.verdict}</b>
              <p>
                冻结区间 ¥{money(r.snap.prediction.sales[0])}–{money(r.snap.prediction.sales[1])} ·
                实际 ¥{money(r.actual)} · 实际订单 {r.orders ?? "—"}
              </p>
              <small>
                冻结于{" "}
                {new Date(r.snap.frozenAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} ·
                销量快照已锁定
              </small>
              {r.snap.date <= today && (
                <NoteForm
                  bucket="reviews"
                  id={r.snap.id}
                  version={r.feedback?.version ?? 0}
                  values={r.feedback?.fields}
                />
              )}
            </article>
          ))
        ) : (
          <Empty link={url("forecast")} label="查看可冻结的预判">
            尚无冻结记录。演出前保存的区间会在此与实际营业额对账。
          </Empty>
        )}
      </>
    );
  }
  const { venues, shows } = await schedule(ctx);
  const models = venueModel(venues, shows, rows, today, end);
  if (view === "venues") {
    const sel = models.find((v) => v.id === q.venue);
    const selectedDate = sel?.past.includes(q.day || "") ? q.day : sel?.past.at(-1);
    const daily =
      sel && selectedDate
        ? rows
            .filter((r) => cityKey(r.city) === cityKey(sel.fields.city) && r.date === selectedDate)
            .sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0))
        : [];
    return (
      <>
        <EntryForm
          group="venues"
          title="登记或编辑场馆"
          rows={venues}
          fields={[
            { key: "name", label: "场馆名称", required: true },
            { key: "city", label: "城市", required: true },
            { key: "kind", label: "类型", options: opts(venueKinds), required: true },
            { key: "district", label: "区县" },
            { key: "aliases", label: "别名" },
            { key: "capacity", label: "容量（人）", type: "number" },
            { key: "sourceTitle", label: "来源名称", required: true },
            { key: "sourceUrl", label: "来源链接", type: "url", required: true },
          ]}
        />
        <div className={s.grid2}>
          {models.map((v) => (
            <article className={s.card} key={v.id}>
              <small>
                {v.fields.city} · {v.fields.kind}
              </small>
              <h2>{v.fields.name}</h2>
              <span className={s.pill}>{v.basin.state}</span>
              <p>
                {v.basin.measured} 个已覆盖演出日 · {v.basin.stores.length} 家辐射门店
              </p>
              {v.basin.stores.map((st) => (
                <p key={st.store}>
                  {st.store} · 倍数中位数 {st.median.toFixed(2)} · 命中 {pct(st.hit)}
                </p>
              ))}
              <Link href={url("venues", { venue: v.id })}>逐场查看 →</Link>
            </article>
          ))}
        </div>
        {sel && (
          <section className={s.card}>
            <h2>{sel.fields.name} · 演出日明细</h2>
            <p>
              {sel.events.map((e) => (
                <span key={e.id}>
                  <a href={e.sourceUrl} target="_blank" rel="noreferrer">
                    {e.title}
                  </a>
                  　
                </span>
              ))}
            </p>
            <div className={s.choices}>
              {sel.past.map((day) => (
                <Link
                  aria-current={day === selectedDate ? "date" : undefined}
                  key={day}
                  href={url("venues", { venue: sel.id, day })}
                >
                  {day.slice(5)}
                </Link>
              ))}
            </div>
            <Table
              cols={["门店", "营业额（元）", "同店基准（元）", "同城校正倍数"]}
              rows={daily.map((d) => [
                d.key,
                money(d.sales),
                money(d.base),
                d.lift?.toFixed(2) ?? "—",
              ])}
            />
          </section>
        )}
      </>
    );
  }
  if (view === "radar") {
    const saved = new Map((await notes(ctx, "labels")).map((n) => [n.id, n]));
    const all = rows
      .filter((r) => r.anomaly)
      .map((d) => {
        const id = entryHash(d.key, d.date);
        return {
          d,
          id,
          n: saved.get(id),
          reason: saved.get(id)?.fields.reason || autoReason(d, models),
        };
      });
    const result = all
      .filter(
        ({ d, reason }) =>
          (!q.city || d.city === q.city) &&
          (!q.kind || d.kind === q.kind) &&
          (!q.from || d.date >= q.from) &&
          (!q.to || d.date <= q.to) &&
          (!q.reason || reason === q.reason),
      )
      .sort((a, b) => b.d.excess! - a.d.excess!);
    const pages = Math.max(1, Math.ceil(result.length / 35)),
      page = Math.min(pages, Math.max(1, Number(q.page) || 1)),
      cities = [...new Set(all.map((r) => r.d.city))].sort();
    return (
      <>
        <div className={s.metrics}>
          <Stat
            name="异常门店日"
            value={all.length.toLocaleString()}
            detail={rec?.summary.region}
          />
          <Stat name="原因待查" value={all.filter((r) => r.reason === "待查").length} />
          <Stat name="POS 团单信号" value={all.filter((r) => r.d.kind === "POS团单").length} />
        </div>
        <form className={s.filters}>
          <input type="hidden" name="view" value="radar" />
          {[
            ["city", "城市", cities],
            ["kind", "渠道类型", ["到店", "外卖", "POS团单"]],
            ["reason", "原因", ["待查", "活动", "节假日", "团单", "平台促销", "自家营销", "其他"]],
          ].map(([key, title, values]) => (
            <label key={String(key)}>
              {title}
              <select name={String(key)} defaultValue={q[String(key)] || ""}>
                <option value="">全部</option>
                {(values as string[]).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label>
            起始日期
            <input type="date" name="from" defaultValue={q.from} />
          </label>
          <label>
            结束日期
            <input type="date" name="to" defaultValue={q.to} />
          </label>
          <button>筛选</button>
        </form>
        <section className={s.card}>
          <h2>
            按超额营业额排序 <small>{result.length} 条</small>
          </h2>
          <Table
            cols={[
              "门店 / 城市",
              "日期",
              "营业额 / 同店基准（元）",
              "校正倍数",
              "超额（元）",
              "渠道 / 原因",
              "人工核对",
            ]}
            rows={result.slice((page - 1) * 35, page * 35).map(({ d, id, n, reason }) => [
              <>
                <b>{d.key}</b>
                <small>
                  {d.city} {d.district || "区县待核"}
                </small>
              </>,
              d.date,
              money(d.sales) + " / " + money(d.base),
              d.lift?.toFixed(2),
              money(d.excess),
              d.kind + " / " + reason,
              <NoteForm
                key={id}
                id={id}
                bucket="labels"
                version={n?.version ?? 0}
                values={n?.fields}
              />,
            ])}
          />
          <div className={s.actions}>
            {page > 1 && <Link href={url("radar", { ...q, page: String(page - 1) })}>上一页</Link>}
            <small>
              {page} / {pages}
            </small>
            {page < pages && (
              <Link href={url("radar", { ...q, page: String(page + 1) })}>下一页</Link>
            )}
          </div>
        </section>
        <small>先识别场馆活动，再看节假日和 POS 团单。自动原因可在门店核实后修订。</small>
      </>
    );
  }
  const saved = await snapshots(ctx),
    cards = withFrozenCards(forecastCards(models, rows, today, q.event), saved, today, q.event),
    frozen = new Map(saved.map((r) => [r.id, r]));
  const showCounts = new Set(cards.map((c) => c.event + "|" + c.date)),
    covered = new Set(cards.filter((c) => c.prediction).map((c) => c.store));
  return (
    <>
      <div className={s.metrics}>
        <Stat name="未来 21 天 · 已登记场次" value={showCounts.size} />
        <Stat name="可给出备货区间的门店" value={covered.size} />
        <Stat
          name="销量覆盖至"
          value={end || "待导入"}
          detail={rec ? rec.summary.region + " · V" + rec.version : ""}
        />
      </div>
      {q.event && <Link href={url("forecast")}>← 全部场次</Link>}
      {!rec && (
        <Empty link={url("data")} label="导入门店日销">
          已登记场次。导入销售数据后才能识别辐射门店。
        </Empty>
      )}
      <div className={s.grid2}>
        {cards.map((c) => {
          const snap = frozen.get(c.id),
            p = snap?.prediction || c.prediction;
          const guidance =
            p && p.dineShare !== null && p.dineShare >= 0.6
              ? "增量主要在到店，优先检查散场时段人手和杯材。"
              : "核对到店及外卖的接单能力，再安排备料。";
          const copy = p
            ? c.date +
              " " +
              c.title +
              " · " +
              c.store +
              "。预计 " +
              money(p.sales[0]) +
              "–" +
              money(p.sales[1]) +
              " 元，" +
              p.orders.join("–") +
              " 单，平时约 " +
              Math.round(p.baseOrders) +
              " 单。" +
              guidance
            : "";
          return (
            <article className={s.forecast} key={c.id}>
              <header>
                <span className={s.pill}>
                  <DateLabel day={c.date} />
                </span>
                <small>{snap ? "已冻结" : p ? "置信度 " + p.confidence : c.state}</small>
              </header>
              <h2>{c.title}</h2>
              <p>{c.venueName}</p>
              {p ? (
                <>
                  <h3>{c.store}</h3>
                  <div className={s.range}>
                    {p.orders[0]} <i>–</i> {p.orders[1]} <small>预计订单</small>
                  </div>
                  <p>
                    预计营业额{" "}
                    <b>
                      ¥{money(p.sales[0])}–{money(p.sales[1])}
                    </b>
                  </p>
                  <dl className={s.facts}>
                    <div>
                      <dt>平日基准</dt>
                      <dd>
                        ¥{money(p.base)} / {p.baseOrders} 单
                      </dd>
                    </div>
                    <div>
                      <dt>预计多出</dt>
                      <dd>
                        {Math.round(p.orders[0] - p.baseOrders)}–
                        {Math.round(p.orders[1] - p.baseOrders)} 单
                      </dd>
                    </div>
                    <div>
                      <dt>同类样本</dt>
                      <dd>
                        {p.samples} 场 · 到店占增量 {pct(p.dineShare)}
                      </dd>
                    </div>
                  </dl>
                  <p className={s.note}>{guidance}</p>
                  <FreezeActions
                    key={previewHash(c, rec?.salesHash || "")}
                    preview={previewHash(c, rec?.salesHash || "")}
                    id={c.id}
                    salesHash={rec?.salesHash || ""}
                    disabled={!!snap || c.date <= today || end >= c.date}
                    disabledLabel={snap ? "已冻结" : end >= c.date ? "实绩已入库" : "已过冻结截止"}
                    text={copy}
                  />
                </>
              ) : (
                <>
                  <h3>{c.state === "空白场馆" ? "尚未识别到辐射门店" : "样本不足，暂不估量"}</h3>
                  <p>
                    {c.state === "空白场馆"
                      ? "可评估临时取杯点或周边定向投放。"
                      : c.store
                        ? c.store + " 的同类场次或干净基准不足。"
                        : "已覆盖 " + c.measured + " 个可对照演出日。"}
                    {c.capacity && " 登记容量 " + c.capacity + " 人。"}
                  </p>
                </>
              )}
              <a href={c.sourceUrl} target="_blank" rel="noreferrer">
                场次来源 ↗
              </a>
            </article>
          );
        })}
      </div>
      {!cards.length && (
        <Empty link="/opportunities?view=events" label="登记活动">
          所选时段没有已确认且关联场馆的活动。
        </Empty>
      )}
      <small>
        同店基准取同星期几、前后 42 天的中位数；扣除同城波动后识别异常。正式版按国务院假期安排，
        {holidays.has("2026-10-08") ? "" : "2026 年 10 月 8 日计入普通日期。"}{" "}
        冻结截止为演出日上海时间 00:00。
      </small>
    </>
  );
}
