"use client";
import { useState, useRef, useEffect, type ClipboardEvent, type FormEvent } from "react";
import type { Draft, IngestJob, CaseRecord } from "../../lib/archive/domain";
import { caseTypes } from "../../lib/archive/domain";
import { api, readReply, connectionMessage } from "./archive-api";
import s from "./archive.module.css";

const cn = (...names: string[]) =>
  names
    .map((name) => s[name])
    .filter(Boolean)
    .join(" ");

const looksLikeUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim());

export function IngestModal({
  scope,
  vision,
  model,
  current,
  initialJobId,
  onClose,
  onSaved,
}: {
  scope?: string;
  vision: boolean;
  model: boolean;
  current: CaseRecord | null;
  initialJobId?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeTimer = useRef<number | null>(null);
  const resetTimer = useRef<number | null>(null);
  const storageKey =
    scope && !initialJobId ? "auspex:unsent:" + scope + ":" + (current?.id || "new") : null;
  const [pending] = useState<{ text: string; url: string; id: string; image: boolean } | null>(
    () => {
      try {
        return storageKey ? JSON.parse(sessionStorage.getItem(storageKey) || "null") : null;
      } catch {
        return null;
      }
    },
  );
  const [text, setText] = useState(pending?.text || "");
  const [url, setUrl] = useState(pending?.url || "");
  const [files, setFiles] = useState<File[]>([]);
  const [job, setJob] = useState<IngestJob | null>(null);
  const [typeChosen, chooseType] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [target, setTarget] = useState("new");
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [batchCase, setBatchCase] = useState<CaseRecord | null>(null);
  const preferredCase = batchCase ?? current;
  const candidates = [
    ...(preferredCase ? [preferredCase] : []),
    ...(current && current.id !== preferredCase?.id ? [current] : []),
    ...(job?.candidates.filter((c) => c.id !== preferredCase?.id && c.id !== current?.id) ?? []),
  ];
  const requestId = useRef<string>(pending?.id || crypto.randomUUID());
  const submitting = useRef(false);
  function clearPending() {
    try {
      if (storageKey) sessionStorage.removeItem(storageKey);
    } catch {}
  }
  useEffect(() => {
    if (!storageKey || job) return;
    try {
      if (text || url || files.length)
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ id: requestId.current, text, url, image: !!files.length }),
        );
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* Closing still requires confirmation when storage is disabled. */
    }
  }, [storageKey, text, url, files, job, error]);

  useEffect(() => {
    ref.current?.showModal();
    if (initialJobId)
      api<IngestJob>("/api/jobs/" + initialJobId)
        .then((j) => {
          setJob(j);
          setDraft(j.draft);
          setTarget(j.candidates[0]?.id || "new");
          requestId.current = j.id;
        })
        .catch((e) => setError(e.message));
    return () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
    };
  }, [initialJobId]);

  const addFiles = (list: File[]) => {
    const images = list.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    if (!vision) {
      setError("当前未开启图片识别，请粘贴文字或链接。");
      return;
    }
    if (images.some((f) => f.size > 4 * 1024 * 1024)) {
      setError("单张图片请控制在 4 MB 内。");
      return;
    }
    setError("");
    const room = Math.max(0, 10 - files.length);
    const added = images.slice(0, room);
    setFiles((old) => [...old, ...added].slice(0, 10));
    setHint(
      added.length < images.length
        ? `已添加 ${added.length} 张图片；最多 10 张，其余未加入`
        : `已添加 ${added.length} 张图片`,
    );
  };

  function handleSmartPaste(e: ClipboardEvent<HTMLDivElement>) {
    if (busy || draft) return;
    const pastedFiles = Array.from(e.clipboardData.files || []);
    if (pastedFiles.length) {
      e.preventDefault();
      addFiles(pastedFiles);
      return;
    }
    const pastedText = e.clipboardData.getData("text/plain").trim();
    const activeTag = (e.target as HTMLElement)?.tagName;
    if (looksLikeUrl(pastedText) && !url && activeTag !== "INPUT") {
      e.preventDefault();
      setUrl(pastedText);
      setHint("已自动识别并填入公开链接");
    }
  }

  function requestClose() {
    if (busy) return;
    if ((draft || text || url || files.length) && !confirmClose) {
      setConfirmClose(true);
      setHint("草稿尚未入卷，再点一次关闭将放弃当前整理内容");
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => {
        setConfirmClose(false);
        setHint((h) => (h.startsWith("草稿尚未入卷") ? "" : h));
      }, 3200);
      return;
    }
    clearPending();
    onClose();
  }

  function resetDraft() {
    if (!confirmReset) {
      setConfirmReset(true);
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setConfirmReset(false), 3200);
      return;
    }
    setConfirmReset(false);
    setHint("");
    chooseType(false);
    setJob(null);
    setDraft(null);
    requestId.current = crypto.randomUUID();
  }

  async function advanceBatch(caseId: string) {
    clearPending();
    if (files.length <= 1) {
      onSaved(caseId);
      return;
    }
    // The commit can deduplicate into a different case. Carry the actual stored identity.
    const saved = await api<CaseRecord>("/api/archive/cases/" + caseId);
    setBatchCase(saved);
    setFiles(files.slice(1));
    chooseType(false);
    setJob(null);
    setDraft(null);
    requestId.current = crypto.randomUUID();
    setText("");
    setUrl("");
    setHint(`下一张默认追加到「${saved.title}」，确认入卷前可更改归属。`);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setHint("");
    try {
      const form = new FormData();
      form.set("text", text);
      form.set("url", url);
      form.set("requestId", requestId.current);
      if (files[0]) form.set("file", files[0]);
      const r = await fetch("/api/ingest", { method: "POST", body: form });
      const data = await readReply(r).catch((e) => {
        if (e.code === "INGEST_INPUT_CHANGED") {
          requestId.current = crypto.randomUUID();
          throw Error("材料已变更，原任务已保留。再次提交将使用新编号。");
        }
        throw e;
      });
      chooseType(false);
      if (data.duplicateCaseId) {
        await advanceBatch(data.duplicateCaseId);
        return;
      }
      setJob(data);
      setDraft({
        ...data.draft,
        ...(preferredCase
          ? {
              brand: preferredCase.brandName,
              category: preferredCase.category,
              type: preferredCase.type,
              title: preferredCase.title,
            }
          : {}),
      });
      setTarget(preferredCase?.id || data.candidates[0]?.id || "new");
    } catch (e) {
      setError(connectionMessage(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (!job || !draft) return;
    if (target === "new" && job.mode === "manual" && !typeChosen) {
      setError("请先选择动作类型，再确认入卷。");
      return;
    }
    setBusy(true);
    setError("");
    setHint("");
    try {
      let version: number | undefined;
      if (target !== "new") {
        const saved = await api<CaseRecord>("/api/archive/cases/" + target);
        version = saved.version;
        const changes = [
          ["联名 IP", saved.ip?.name, draft.ip],
          ["IP 类别", saved.ip?.kind, draft.ipKind],
          ["机制", saved.mechanic, draft.mechanic],
          ["门槛", saved.threshold, draft.threshold],
          ["周边", saved.merch.join("、"), draft.merch],
          ["平台", saved.platforms.join("、"), draft.platforms],
          ["达人", saved.kolNote, draft.kolNote],
        ]
          .filter(([, old, next]) => old && next && old !== next)
          .map(([label, old, next]) => label + "：" + old + " → " + next);
        if (
          changes.length &&
          !window.confirm(
            "追加至「" +
              saved.title +
              "」？保留原字段，差异作为待确认事实入卷。取消可返回编辑。\n" +
              changes.join("\n"),
          )
        )
          return;
      }
      const result = await api<{ caseId: string }>(`/api/ingest/${job.id}/commit`, {
        fields: draft,
        decision: target === "new" ? "new" : "merge",
        targetCaseId: target === "new" ? undefined : target,
        version,
      });
      await advanceBatch(result.caseId);
    } catch (e) {
      setError(connectionMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const labels: [keyof Draft, string][] = [
    ["brand", "品牌"],
    ["title", "案卷标题"],
    ["ip", "IP 名称"],
    ["ipKind", "IP 类别"],
    ["start", "首见 / 官宣日期"],
    ["end", "结束日期（选填）"],
    ["observedAt", "材料观察日期"],
    ["source", "材料来源"],
    ["mechanic", "活动机制"],
    ["threshold", "参与门槛"],
    ["merch", "周边（顿号分隔）"],
    ["platforms", "平台（顿号分隔）"],
    ["kolNote", "达人线索"],
  ];

  return (
    <dialog
      ref={ref}
      className={s.dialog}
      onClick={(e) => {
        if (e.target === ref.current && !busy) {
          requestClose();
        }
      }}
      onCancel={(e) => {
        // Route Esc through the same guard as the close button; the parent unmounts us.
        e.preventDefault();
        requestClose();
      }}
      onClose={onClose}
    >
      <div className={s.dlg} onPaste={handleSmartPaste}>
        <div className={s.head}>
          <h2>投入一份材料</h2>
          <button className={s.textbtn} type="button" disabled={busy} onClick={requestClose}>
            {confirmClose ? "确认放弃并关闭" : "关闭"}
          </button>
        </div>
        <div className={s.steps}>
          <span aria-current={!job && !busy ? "step" : undefined}>1 投入材料</span>
          <span aria-current={!job && busy ? "step" : undefined}>2 整理材料</span>
          <span aria-current={job ? "step" : undefined}>3 确认归属</span>
        </div>
        {error && (
          <p role="alert" className={s.error}>
            {error}
          </p>
        )}
        {hint && !error && (
          <p role="status" className={s.status}>
            {hint}
          </p>
        )}
        {busy && (
          <p role="status" className={s.status}>
            {job ? "正在归档入卷，请稍候…" : "正在整理字段与查重，请保持窗口打开…"}
          </p>
        )}
        {job?.recoveryMessage && (
          <p role="status" className={s.status}>
            {job.recoveryMessage}
          </p>
        )}
        {!draft ? (
          <form className={s.form} onSubmit={submit}>
            {pending?.image && !files.length && (
              <p role="status">已恢复文字和链接，请重新选择原附件。</p>
            )}
            <label>
              公开链接
              <input
                type="url"
                value={url}
                placeholder="直接粘贴链接，系统自动识别抓取（https://…）"
                onChange={(e) => setUrl(e.target.value)}
                disabled={busy}
              />
            </label>
            <label>
              粘贴材料文字
              <textarea
                value={text}
                maxLength={20000}
                placeholder="粘贴原文、日期和来源；也可直接按 Cmd/Ctrl+V 贴入链接或截图。"
                onChange={(e) => setText(e.target.value)}
                disabled={busy}
              />
            </label>
            {vision ? (
              <div
                className={s.drop}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!busy) addFiles(Array.from(e.dataTransfer.files));
                }}
              >
                <label>
                  拖入、选择或直接粘贴图片
                  <input
                    aria-label="上传图片"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    disabled={busy}
                    onChange={(e) => addFiles(Array.from(e.target.files || []))}
                  />
                </label>
                <p className={s.muted}>单张 ≤ 4 MB，最多 10 张，系统逐张整理。</p>
                {files.length > 0 && (
                  <ul className={s.fileList}>
                    {files.map((file, index) => (
                      <li key={`${file.name}-${file.size}-${index}`}>
                        <span>
                          {index === 0 ? "下一张：" : ""}
                          {file.name}
                        </span>
                        <button
                          type="button"
                          className={s.textbtn}
                          disabled={busy}
                          onClick={() => setFiles((old) => old.filter((_, i) => i !== index))}
                        >
                          移除
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className={s.muted}>当前环境仅开启链接与文字投料（图片识别未启用）。</p>
            )}
            {!model && <p className={s.muted}>本地预览使用手动整理，不会自动猜测品牌或日期。</p>}
            <div className={s.dlgActions}>
              <button
                className={s.btn}
                disabled={busy || (!text.trim() && !url.trim() && !files.length)}
              >
                {model ? "开始整理" : "进入手动整理"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className={s.merge}>
              <strong>归入哪一份案卷？</strong>
              {candidates.map((c) => (
                <label key={c.id}>
                  <input
                    type="radio"
                    name="merge"
                    checked={target === c.id}
                    onChange={() => setTarget(c.id)}
                  />{" "}
                  追加到「{c.title}」
                </label>
              ))}
              <label>
                <input
                  type="radio"
                  name="merge"
                  checked={target === "new"}
                  onChange={() => setTarget("new")}
                />{" "}
                创建新案卷
              </label>
            </div>
            <p className={s.muted}>标有「待核」的字段缺少信息或把握较低，请对照材料确认。</p>
            <div className={s.fields}>
              {labels
                .filter(
                  ([key]) =>
                    (key !== "ip" && key !== "ipKind") ||
                    draft.type === "联名" ||
                    Boolean(draft.ip) ||
                    Boolean(draft.ipKind),
                )
                .map(([key, label]) => (
                  <label key={key}>
                    <span>
                      {label}
                      {draft.lowFields.includes(key) && (
                        <small className={s.pendingField}>待核</small>
                      )}
                    </span>
                    <input
                      data-low={draft.lowFields.includes(key)}
                      type={["start", "end", "observedAt"].includes(key) ? "date" : "text"}
                      value={String(draft[key] || "")}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    />
                  </label>
                ))}
              <label>
                动作类型
                <select
                  value={
                    !typeChosen && target === "new" && job?.mode === "manual" ? "" : draft.type
                  }
                  onChange={(e) => {
                    chooseType(true);
                    setDraft({ ...draft, type: e.target.value as Draft["type"] });
                  }}
                >
                  <option value="" disabled>
                    请选择动作类型
                  </option>
                  {caseTypes.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                日期依据
                <select
                  value={draft.dateBasis}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      dateBasis: e.target.value as Draft["dateBasis"],
                    })
                  }
                >
                  {["官宣", "首见", "推算"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className={s.dlgActions}>
              <button
                type="button"
                className={cn("btn", "ghost")}
                disabled={busy}
                onClick={resetDraft}
              >
                {confirmReset ? "再点一次确认清空重投" : "重新投入"}
              </button>
              <button type="button" className={s.btn} disabled={busy} onClick={save}>
                {busy ? "正在入卷…" : "确认入卷"}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
