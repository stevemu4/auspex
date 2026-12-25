"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ImportSummary, Month } from "../../lib/uplift/types";
import type { Entry, Group, Fields } from "../../lib/opportunities/entries";
import s from "./uplift.module.css";
async function post(path: string, body: object, compact = false) {
  let payload: BodyInit = JSON.stringify(body);
  let contentType = "application/json";
  if (compact && typeof CompressionStream !== "undefined") {
    const compressed = new Blob([payload]).stream().pipeThrough(new CompressionStream("gzip"));
    payload = await new Response(compressed).blob();
    contentType = "application/gzip";
  }
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: payload,
  });
  let result;
  try {
    result = await res.json();
  } catch {
    throw Error("服务暂未响应，请刷新后重试。");
  }
  if (!res.ok) throw Error(result.error || "操作失败");
  return result;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "操作失败");
export function ImportSales({ version }: { version: number }) {
  const ref = useRef<Worker | null>(null),
    attempt = useRef(""),
    router = useRouter();
  const [chosen, setChosen] = useState<File[]>([]),
    [parsed, setParsed] = useState<{ summary: ImportSummary; months: Month[] } | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(
    () => () => {
      ref.current?.terminate();
    },
    [],
  );
  async function parse(files: File[], mode: "daily" | "xlsx" = "xlsx") {
    ref.current?.terminate();
    setParsed(null);
    setChosen(files);
    setNotice("");
    if (!files.length) return;
    if (
      mode === "xlsx" &&
      (files.length < 2 ||
        files.length > 3 ||
        files.some((f) => !f.name.toLowerCase().endsWith(".xlsx")))
    ) {
      setNotice("请同时选择两份 XLSX 明细，可另附营业额总表。");
      return;
    }
    setBusy(true);
    setNotice(mode === "daily" ? "正在核对门店日汇总…" : "正在本机解析 XLSX…");
    try {
      const worker = new Worker(new URL("./import-worker.ts", import.meta.url));
      ref.current = worker;
      worker.onmessage = (e) => {
        if (e.data.message) {
          setNotice(e.data.message);
          return;
        }
        setBusy(false);
        worker.terminate();
        ref.current = null;
        if (e.data.error) {
          setNotice(e.data.error);
          return;
        }
        setParsed(e.data.result);
        attempt.current = crypto.randomUUID();
        setNotice(
          mode === "daily"
            ? "汇总字段、门店数和营业额已核对。"
            : "两份明细已对平，请核对后确认导入。",
        );
      };
      worker.onerror = () => {
        worker.terminate();
        ref.current = null;
        setBusy(false);
        setNotice("解析工作线程失败，请重新选择文件。");
      };
      worker.postMessage({ mode, files });
    } catch (e) {
      setBusy(false);
      setNotice(message(e));
    }
  }
  async function upload(replace = false) {
    if (!parsed || busy) return;
    setBusy(true);
    try {
      for (const m of parsed.months) {
        setNotice("正在保存 " + m.month + " 的门店日汇总…");
        await post("/api/uplift/import", { action: "stage", id: attempt.current, month: m }, true);
      }
      let confirmed;
      if (replace) {
        const { removed } = await post("/api/uplift/import", {
          action: "previewReplacement",
          id: attempt.current,
          version,
          summary: parsed.summary,
        });
        setNotice("整批替换尚未提交。取消后可继续按门店补报。");
        if (
          !window.confirm(
            "仅替换所传月份内指定日期范围。以下 " +
              removed.length +
              " 个门店日将从当前版移除，历史版仍保留。确认整批替换？\n" +
              removed.map((r: { date: string; key: string }) => r.date + " · " + r.key).join("\n"),
          )
        )
          return;
        confirmed = removed;
      }
      setNotice("正在计算同店基准和异常日…");
      const out = await post("/api/uplift/import", {
        action: "commit",
        mode: replace ? "replace" : "merge",
        confirmed,
        id: attempt.current,
        version,
        summary: parsed.summary,
      });
      setNotice("导入完成 · 版本 " + out.version);
      setParsed(null);
      setChosen([]);
      router.refresh();
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.card}>
      <h2>导入门店日销</h2>
      <label className={s.drop}>
        <strong>选择门店日汇总文件</strong>
        <small>本机已归并的门店 × 日期数据 · JSON 或 JSON.GZ</small>
        <input
          type="file"
          accept=".json,.gz"
          aria-label="选择门店日汇总文件"
          disabled={busy}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void parse(files, "daily");
          }}
        />
      </label>
      <details className={s.formBox}>
        <summary>从 BI 工作簿在浏览器生成汇总</summary>
        <p>同时选择日期和大区相同的两份明细，可另附 BI 营业额总表。</p>
        <label
          className={s.drop}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) void parse([...e.dataTransfer.files]);
          }}
        >
          <strong>选择或拖入 BI 工作簿</strong>
          <small>第 4 行表头 · XLSX</small>
          <input
            type="file"
            accept=".xlsx"
            multiple
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void parse(files);
            }}
          />
        </label>
      </details>
      {chosen.length > 0 && <small>{chosen.map((f) => f.name).join("　/　")}</small>}
      {parsed && (
        <div className={s.inset}>
          <b>
            {parsed.summary.region} · {parsed.summary.start} 至 {parsed.summary.end}
          </b>
          <p>
            {parsed.summary.stores} 家店 · {parsed.summary.days.toLocaleString()} 个门店日 ·{" "}
            {(parsed.summary.total / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2 })} 元
          </p>
          <p>
            {parsed.summary.biTotal !== null
              ? "门店、渠道与 BI 总表三方一致。"
              : "门店与渠道合计一致；此次未选 BI 总表。"}{" "}
            默认按门店和日期补报，保留其余记录。
          </p>
          <button disabled={busy} onClick={() => upload()}>
            确认补报
          </button>{" "}
          {version > 0 && (
            <button disabled={busy} onClick={() => upload(true)}>
              核对整批替换范围
            </button>
          )}
        </div>
      )}
      <p role="status">{notice}</p>
    </section>
  );
}
export type FormField = {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
};
export function EntryForm({
  group,
  rows,
  fields,
  title,
  initial = {},
  fixed = {},
}: {
  group: Group;
  rows: Entry[];
  fields: FormField[];
  title: string;
  initial?: Fields;
  fixed?: Fields;
}) {
  const router = useRouter(),
    newId = useRef("");
  const [id, setId] = useState(""),
    [draft, setDraft] = useState<Fields>(initial),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const selected = rows.find((r) => r.id === id);
  function pick(v: string) {
    if (busy) return;
    setId(v);
    newId.current = "";
    setNote("");
    setDraft(rows.find((r) => r.id === v)?.fields || initial);
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      const target = id || newId.current || crypto.randomUUID();
      newId.current = target;
      await post("/api/opportunities/" + group, {
        id: target,
        expectedVersion: selected?.version ?? 0,
        fields: { ...draft, ...fixed },
      });
      setNote("已保存");
      setId(target);
      router.refresh();
    } catch (e) {
      setNote(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={s.formBox}>
      <summary>{title}</summary>
      <form onSubmit={save} className={s.form}>
        {rows.length > 0 && (
          <label>
            已有记录
            <select disabled={busy} value={id} onChange={(e) => pick(e.target.value)}>
              <option value="">新增记录</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fields.name || r.fields.title || r.fields.ip || r.fields.observedDate || r.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.map((f) => (
          <label key={f.key}>
            {f.label}
            {f.required ? " *" : ""}
            {f.options ? (
              <select
                disabled={busy}
                required={f.required}
                value={draft[f.key] || ""}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              >
                <option value="">请选择</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={f.type || "text"}
                disabled={busy}
                step={f.type === "number" ? "any" : undefined}
                value={draft[f.key] || ""}
                required={f.required}
                placeholder={f.placeholder}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              />
            )}
          </label>
        ))}
        <div>
          <button disabled={busy}>{busy ? "保存中…" : "保存"}</button>{" "}
          <span role="status">{note}</span>
        </div>
      </form>
    </details>
  );
}
export function FreezeActions({
  id,
  salesHash,
  preview,
  disabled,
  disabledLabel = "已锁定",
  text,
}: {
  id: string;
  salesHash: string;
  preview: string;
  disabled: boolean;
  disabledLabel?: string;
  text: string;
}) {
  const [busy, setBusy] = useState(false),
    [confirmFreeze, setConfirmFreeze] = useState(false),
    [note, setNote] = useState("");
  const router = useRouter();
  return (
    <div className={s.actions}>
      <button
        disabled={busy || disabled}
        onClick={async () => {
          if (!confirmFreeze) {
            setConfirmFreeze(true);
            setNote("冻结后将按当前销量版本永久锁定区间，用于赛后复盘；再点一次确认冻结。");
            return;
          }
          setBusy(true);
          try {
            await post("/api/uplift/freeze", { id, salesHash, preview });
            setConfirmFreeze(false);
            setNote("预判已冻结");
            router.refresh();
          } catch (e) {
            setConfirmFreeze(false);
            setNote(message(e) + " 请核对最新场次、销量与区间后重新确认。");
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        {disabled
          ? disabledLabel
          : busy
            ? "正在冻结…"
            : confirmFreeze
              ? "确认永久冻结"
              : "冻结预判"}
      </button>
      {confirmFreeze && !disabled && (
        <button
          type="button"
          className={s.secondary}
          disabled={busy}
          onClick={() => {
            setConfirmFreeze(false);
            setNote("");
          }}
        >
          取消
        </button>
      )}
      <button
        className={s.secondary}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setNote("已复制这家店的预判");
          } catch {
            setNote(text);
          }
        }}
      >
        复制给店长
      </button>
      <small role="status">{note}</small>
    </div>
  );
}
export function NoteForm({
  id,
  bucket,
  version,
  values = {},
}: {
  id: string;
  bucket: "labels" | "reviews" | "stock";
  version: number;
  values?: Fields;
}) {
  const [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [selectedActions, setSelectedActions] = useState<string[]>(() =>
      values.actions ? values.actions.split("、").filter(Boolean) : [],
    );
  const router = useRouter();
  const opts =
    bucket === "stock"
      ? ["断货", "停卖", "装修", "其他"]
      : ["活动", "团单", "节假日", "平台促销", "自家营销", "其他"];
  function toggleAction(value: string, checked: boolean) {
    setSelectedActions((prev) => {
      if (value === "没有调整") return checked ? ["没有调整"] : [];
      const base = prev.filter((item) => item !== "没有调整" && item !== value);
      return checked ? [...base, value] : base;
    });
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      fields = Object.fromEntries(data);
    if (bucket === "reviews") {
      if (!selectedActions.length) {
        setNote("请至少勾选一项门店应对措施（或勾选「没有调整」）");
        return;
      }
      fields.actions = selectedActions.join("、");
    }
    setBusy(true);
    try {
      await post("/api/uplift/" + bucket, { id, version, fields });
      setNote("已保存");
      router.refresh();
    } catch (e) {
      setNote(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={s.formBox}>
      <summary>
        {bucket === "reviews" ? "回填门店情况" : bucket === "stock" ? "登记核实结果" : "标注原因"}
      </summary>
      <form onSubmit={save} className={s.form}>
        {bucket === "reviews" ? (
          <>
            <label>
              断货
              <select name="stock" defaultValue={values.stock || ""} required>
                <option value="">请选择</option>
                {["否", "是", "部分"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              排队超过 15 分钟
              <select required name="queue" defaultValue={values.queue || ""}>
                <option value="">请选择</option>
                <option>否</option>
                <option>是</option>
              </select>
            </label>
            <fieldset>
              <legend>实际动作（「没有调整」与其他项互斥）</legend>
              {["加人", "延时营业", "加备料", "没有调整"].map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    name="actions"
                    value={v}
                    checked={selectedActions.includes(v)}
                    onChange={(e) => toggleAction(v, e.target.checked)}
                  />
                  {v}
                </label>
              ))}
            </fieldset>
          </>
        ) : (
          <label>
            原因
            <select name="reason" required defaultValue={values.reason || ""}>
              <option value="">请选择</option>
              {opts.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          备注
          <input name="note" maxLength={1000} defaultValue={values.note} />
        </label>
        <div>
          <button disabled={busy}>保存</button> <small role="status">{note}</small>
        </div>
      </form>
    </details>
  );
}
export function TargetFile({ versions }: { versions: Record<string, number> }) {
  const router = useRouter(),
    [pending, setPending] = useState<{ fileName: string; data: Record<string, unknown> } | null>(
      null,
    ),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  async function applyTargets() {
    if (!pending) return;
    setBusy(true);
    try {
      const campaignId = String(pending.data.campaignId || "");
      await post("/api/uplift/targets", {
        file: pending.data,
        version: versions[campaignId] ?? 0,
      });
      setPending(null);
      setNote("目标已更新");
      router.refresh();
    } catch (e) {
      setNote(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.drop}>
      <label>
        导入测算台目标（JSON）
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setNote("");
            try {
              if (file.size > 65536) throw Error("目标文件过大（上限 64 KB）");
              const data = JSON.parse(await file.text()) as Record<string, unknown>;
              setPending({ fileName: file.name, data });
              setNote(
                `已读取 ${file.name}（项目 ${String(data.campaignId || "未识别")}），确认后将覆盖该项目现有目标。`,
              );
            } catch (err) {
              setPending(null);
              setNote(message(err));
            }
          }}
        />
      </label>
      {pending && (
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button type="button" disabled={busy} onClick={() => void applyTargets()}>
            {busy ? "正在写入…" : "确认覆盖目标"}
          </button>
          <button
            type="button"
            className={s.secondary}
            disabled={busy}
            onClick={() => {
              setPending(null);
              setNote("");
            }}
          >
            取消
          </button>
        </div>
      )}
      <span role="status">{note}</span>
    </div>
  );
}
