import { useState } from "react";
import { shDay } from "../../../../lib/archive/xhs-metrics";
import type { Note } from "../../../../lib/archive/xhs-board";
import { assets, buildPitches, type Asset } from "../../../../lib/archive/xhs-pitches";
export function TopicPitches({
  notes,
  end,
  since,
  confirmed,
  onAssets,
  scores,
  onInspect,
}: {
  notes: Note[];
  end: string;
  since?: string;
  confirmed: Asset[];
  onAssets: (keys: Asset[]) => void;
  scores: Map<string, number>;
  onInspect: (n: Note) => void;
}) {
  const { cards, cases, clues } = buildPitches(notes, end, confirmed, scores);
  const before = since
    ? buildPitches(
        notes.filter((n) => Date.parse(n.at) < Date.parse(since)),
        end,
        confirmed,
        scores,
      ).cards
    : [];
  const [copied, setCopied] = useState("");
  const [limit, setLimit] = useState(3);
  return (
    <section className="xb-panel pitches">
      <h2>给林里的选题建议</h2>
      <fieldset className="asset-list">
        <legend>林里本周已确认的条件</legend>
        {(Object.keys(assets) as Asset[]).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={confirmed.includes(k)}
              onChange={() =>
                onAssets(
                  confirmed.includes(k) ? confirmed.filter((x) => x !== k) : [...confirmed, k],
                )
              }
            />
            {assets[k]}
          </label>
        ))}
      </fieldset>
      {["本周执行", "先观察", "等条件"].map((dec) => (
        <section className="pitch-group" key={dec}>
          <h3>
            {dec} <small>{cards.filter((c) => c.decision === dec).length}</small>
          </h3>
          {!cards.some((c) => c.decision === dec) && <p className="empty">当前没有这一类选题。</p>}
          {cards
            .filter((c) => c.decision === dec)
            .slice(0, limit)
            .map((c) => {
              const ref = c.ref;
              const previous = before.find((p) => p.title === c.title);
              const added = since
                ? c.refs.filter((n) => Date.parse(n.at) >= Date.parse(since))
                : [];
              const change = !added.length
                ? ""
                : !previous
                  ? "新增拍摄角度"
                  : previous.ref.id !== ref.id
                    ? "主参考更新，原参考为" + previous.ref.brand + "《" + previous.ref.title + "》"
                    : "新增同类佐证 " + added.length + " 篇";
              const md = [
                c.decision + " · " + c.title,
                "因为" + c.because + "。所以林里可以" + c.so,
                "适合：" + c.audience,
                ...(change ? ["自最近定时巡检开始：" + change] : []),
                "参考动作：" + ref.brand + "《" + ref.title + "》",
                c.count + " 个品牌参考；" + c.signal,
                "条件：" + c.needs.map((k) => assets[k]).join("、"),
                ...c.steps.map((s, i) => i + 1 + ". " + s),
                "公开互动复盘：" + c.metric,
                "内部复盘：与本次门店执行记录对照。",
                "林里版本一句话：" + c.title,
                ...c.refs
                  .slice(0, 3)
                  .map(
                    (n) =>
                      n.brand + "《" + n.title + "》 https://www.xiaohongshu.com/explore/" + n.id,
                  ),
              ].join("\n");
              return (
                <article key={c.title}>
                  <small>
                    {c.missing.length
                      ? "待确认 · " + c.missing.map((k) => assets[k]).join("、")
                      : c.decision}{" "}
                    · {c.primary}
                  </small>
                  <h3>{c.title}</h3>
                  {change && <p className="pitch-change">自最近定时巡检开始 · {change}</p>}
                  <small>
                    参考帖发布 {ref.published ? shDay(ref.published) : "待核"} · 收录{" "}
                    {shDay(ref.at)}
                  </small>
                  <p>
                    因为{c.because}。所以林里可以{c.so} 适合{c.audience}。
                  </p>
                  <p>
                    {c.count} 个品牌参考{c.sameEvent > 1 ? " · 同活动 " + c.sameEvent + " 篇" : ""}{" "}
                    · {c.signal}
                  </p>
                  <ol>
                    {c.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  <details>
                    <summary>参考原帖与复盘 · {c.refs.length} 篇</summary>
                    {c.refs.slice(0, 6).map((n) => (
                      <button className="pitch-source" key={n.id} onClick={() => onInspect(n)}>
                        {n.brand}《{n.title}》 ↗
                      </button>
                    ))}
                    <p>{c.metric}</p>
                  </details>
                  <button
                    className="more"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(md);
                        setCopied(c.title);
                      } catch {
                        setCopied("复制失败，请选择卡片文字复制");
                      }
                    }}
                  >
                    复制选题与拍法
                  </button>
                  {copied === c.title && <span role="status"> 已复制</span>}
                </article>
              );
            })}
        </section>
      ))}
      {copied.startsWith("复制失败") && <p role="status">{copied}</p>}
      {!cards.length && <p>当前范围暂无有明确发布日期、可支撑本周拍摄的竞品笔记。</p>}
      {["本周执行", "先观察", "等条件"].some(
        (d) => cards.filter((c) => c.decision === d).length > limit,
      ) && (
        <button className="more" onClick={() => setLimit(limit + 3)}>
          更多选题
        </button>
      )}
      {cases.length > 0 && (
        <details>
          <summary>存作案例 · 历史案例灵感 · {cases.length} 篇</summary>
          {cases.slice(0, 6).map((c) => (
            <p key={c.ref.id}>
              <button className="pitch-source" onClick={() => onInspect(c.ref)}>
                {c.ref.brand}《{c.ref.title}》
              </button>
              可借鉴：{c.idea}
            </p>
          ))}
        </details>
      )}
      {clues.length > 0 && (
        <details>
          <summary>发布日期待核 · {clues.length} 篇</summary>
          {clues.slice(0, 5).map((c) => (
            <button className="pitch-source" key={c.n.id} onClick={() => onInspect(c.n)}>
              {c.n.brand}《{c.n.title}》
            </button>
          ))}
        </details>
      )}
    </section>
  );
}
