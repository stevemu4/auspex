"use client";
import { useRef, useState, type FormEvent } from "react";
import {
  checkOpportunityFields,
  type EventGroup,
  type OpportunityRecord,
} from "../../lib/opportunities/events-model";
import s from "./events-view.module.css";

type Field = {
  key: string;
  label: string;
  type?: "date" | "url";
  required?: boolean;
  options?: string[];
  example?: string;
  long?: boolean;
};
const sourceFields: Field[] = [
  {
    key: "sourceTitle",
    label: "来源名称",
    required: true,
    example: "主办方公告、场馆排期或门店地址页",
  },
  { key: "sourceUrl", label: "来源原文网址", required: true, type: "url", example: "https://…" },
];
const fields: Record<EventGroup, Field[]> = {
  events: [
    { key: "title", label: "项目名称", required: true },
    { key: "kind", label: "活动类型", required: true, example: "可选常用类型，也可填写新类型" },
    { key: "startDate", label: "开始日期", type: "date", required: true },
    { key: "endDate", label: "结束日期（单日可留空）", type: "date" },
    { key: "city", label: "城市", required: true },
    { key: "districts", label: "活动覆盖区县", example: "多个用顿号分隔，如福田区、南山区" },
    { key: "venue", label: "场地或起终点", required: true },
    { key: "time", label: "公开时刻", example: "如 07:00 起跑" },
    { key: "route", label: "已公布的路线", long: true },
    { key: "audience", label: "活动面向人群", required: true, long: true },
    {
      key: "showDates",
      label: "具体场次日期",
      example: "多个 YYYY-MM-DD 用逗号分隔；留空表示连续每天",
    },
    { key: "performer", label: "艺人 / 主体" },
    { key: "confirmed", label: "排期状态", options: ["已确认", "待核", "传闻", "已取消"] },
    ...sourceFields,
  ],
  stores: [
    { key: "name", label: "林里门店名称", required: true },
    { key: "city", label: "城市", required: true },
    { key: "district", label: "所在区县" },
    { key: "address", label: "门店地址", required: true },
    { key: "longitude", label: "WGS84 经度（选填）", example: "使用实测或开放授权的坐标" },
    { key: "latitude", label: "WGS84 纬度（选填）" },
    { key: "precision", label: "定位精度", options: ["门店", "所在建筑"] },
    { key: "coordinateSourceUrl", label: "坐标出处", type: "url", example: "https://…" },
    ...sourceFields,
  ],
};
type VenueOption = { id: string; name: string; city?: string; district?: string };
type Props = {
  group: EventGroup;
  venueOptions?: VenueOption[];
  rows: OpportunityRecord[];
  save: (id: string, fields: Record<string, string>) => Promise<void>;
};
export default function EventEditor({ group, rows, save, venueOptions = [] }: Props) {
  const [id, setId] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const draftId = useRef("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const noun = group === "events" ? "活动" : "门店";
  function selectRecord(next: string) {
    draftId.current = "";
    setId(next);
    setDraft({ ...rows.find((item) => item.id === next)?.fields });
    setError("");
    setNotice("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const values = checkOpportunityFields(group, draft);
      const target = id || draftId.current || crypto.randomUUID();
      draftId.current = target;
      await save(target, values);
      setId(target);
      setDraft(values);
      setNotice(
        group === "stores"
          ? "已保存，可在门店地图和同城活动中查看。"
          : "已保存，可在活动筛选中查看。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={s.editorForm} onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>{"维护团队" + noun}</legend>
        <label className={s.wide}>
          选择记录
          <select value={id} onChange={(e) => selectRecord(e.target.value)}>
            <option value="">{"新增" + noun}</option>
            {rows.map((row) => (
              <option key={row.id} value={row.id}>
                {(row.fields.city || "") + " · " + (row.fields.title || row.fields.name)}
              </option>
            ))}
          </select>
        </label>
        {group === "events" && (
          <label>
            关联增量台场馆
            <select
              value={draft.venueId || ""}
              onChange={(e) => {
                const venueId = e.target.value;
                const matched = venueOptions.find((v) => v.id === venueId);
                setDraft((prev) => ({
                  ...prev,
                  venueId,
                  ...(matched
                    ? {
                        city: prev.city || matched.city || "",
                        venue: prev.venue || matched.name,
                        district: prev.district || matched.district || "",
                        confirmed: prev.confirmed || "待核",
                      }
                    : {}),
                }));
              }}
            >
              <option value="">未关联</option>
              {venueOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.city ? `${v.city} · ${v.name}` : v.name}
                </option>
              ))}
            </select>
            {draft.venueId && draft.confirmed !== "已确认" && (
              <small style={{ display: "block", marginTop: 4 }}>
                提示：确认状态需设为「已确认」，该活动才会进入增量台预判。
              </small>
            )}
          </label>
        )}
        {fields[group].map((field) => (
          <label key={field.key} className={field.long ? s.wide : undefined}>
            {field.label}
            {field.required ? " *" : ""}
            {field.options ? (
              <select
                value={draft[field.key] || ""}
                onChange={(e) => {
                  setDraft({ ...draft, [field.key]: e.target.value });
                  setNotice("");
                }}
              >
                <option value="">未指定</option>
                {field.options.map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
            ) : field.long ? (
              <textarea
                required={field.required}
                maxLength={1500}
                rows={2}
                placeholder={field.example}
                value={draft[field.key] || ""}
                onChange={(e) => {
                  setDraft({ ...draft, [field.key]: e.target.value });
                  setNotice("");
                }}
              />
            ) : (
              <input
                type={field.type || "text"}
                list={field.key === "kind" ? "event-kind-options" : undefined}
                min={field.key === "endDate" ? draft.startDate : undefined}
                required={field.required}
                maxLength={field.type === "url" ? 2048 : 1500}
                placeholder={field.example}
                value={draft[field.key] || ""}
                onChange={(e) => {
                  setDraft({ ...draft, [field.key]: e.target.value });
                  setNotice("");
                }}
              />
            )}
          </label>
        ))}
        {group === "events" && (
          <datalist id="event-kind-options">
            {["马拉松路跑", "校园活动", "展会", "音乐演出", "节庆市集"].map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        )}
        <div className={s.formActions}>
          <button className={s.primary} type="submit">
            {busy ? "正在保存…" : "保存" + noun}
          </button>
          {id && (
            <button className={s.quiet} type="button" onClick={() => selectRecord("")}>
              {"新增另一" + (group === "events" ? "场活动" : "家门店")}
            </button>
          )}
        </div>
      </fieldset>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
