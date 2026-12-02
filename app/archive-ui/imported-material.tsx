import type { CaseRecord } from "../../lib/archive/domain";
import s from "./imported-material.module.css";

export function ImportedMaterial({
  record,
}: {
  record: Pick<CaseRecord, "id" | "imported" | "material" | "evidence">;
}) {
  if (!record.imported) return null;
  const meta = record.imported;
  const fields = record.material ?? [];
  const get = (label: string) => fields.find((f) => f.label === label)?.value;
  const images = record.evidence.filter((e) => e.kind === "image" && e.blobKey);
  const sections = [
    [
      "案例内容",
      [
        "项目概况",
        "营销类型",
        "活动阶段",
        "适用地区／渠道",
        "核心产品",
        "产品元素",
        "联名对象",
        "周边／物料",
        "营销机制／权益",
        "传播话题／文案",
        "渠道／线下动作",
      ],
    ],
    ["视觉与时间线", ["主视觉图片", "图片来源链接", "视觉表达", "日期依据", "活动时间线"]],
    ["公开效果", ["公开效果数据", "数据统计时间", "效果数据来源"]],
    ["表格分析 · 待回验", ["营销打法分析", "可借鉴点"]],
    ["核验与修订", ["待核实信息", "修订说明"]],
  ] as const;
  return (
    <section className={s.material} aria-label="导入案例材料">
      <header className={s.header}>
        <span>{meta.externalId} · 表格导入</span>
        <strong>表格标记：{meta.status}</strong>
        <p>
          保留表格中的核验结论与分析，不等于网站内已人工确认。S 编号为表格来源，O 编号为原表材料。
        </p>
        <p>
          {meta.year
            ? `${meta.year} 年${meta.month ? ` ${meta.month} 月` : ""}归档；具体日期见日期依据。`
            : "年份未核实，暂不计入月度日历。"}
        </p>
      </header>
      {!!images.length && (
        <div className={s.images}>
          {images.map((e) => (
            <figure key={e.id}>
              {/* Both thumbnail and original retain the private evidence endpoint. */}
              <a
                href={`/api/archive/cases/${record.id}/evidence/${e.id}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`打开原图：${e.source}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/archive/cases/${record.id}/evidence/${e.id}?thumbnail=1`}
                  alt={e.source}
                  loading="lazy"
                  decoding="async"
                />
              </a>
              <figcaption>{e.source} · 来源待核</figcaption>
            </figure>
          ))}
        </div>
      )}
      {sections.map(([title, labels], i) => (
        <details key={title} className={s.section} open={i === 0 || i === 3 || i === 4}>
          <summary>{title}</summary>
          <dl>
            {labels.map((label) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{get(label) || "未提供"}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
      <p className={s.origin}>
        来自 {meta.fileName} · {meta.batchLabel}
      </p>
    </section>
  );
}
