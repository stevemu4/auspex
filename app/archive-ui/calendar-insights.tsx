"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  insightMarkdown,
  statusSummary,
  MAX_QUESTION,
  type CalendarInsight,
  type InsightItem,
  type InsightRange,
  type InsightSource,
} from "../../lib/archive/calendar-insights";
import { brandColor } from "../../lib/archive/brand-colors";
import type { Brand } from "../../lib/archive/domain";
import s from "./calendar-insights.module.css";

const kinds: { kind: InsightItem["kind"]; note: string }[] = [
  { kind: "动向", note: "单场活动" },
  { kind: "归纳", note: "跨多份案卷的共同点或差异" },
  { kind: "可借鉴", note: "推测性建议，需自行验证" },
];
const examples: { tag: string; text: string; period?: InsightRange }[] = [
  { tag: "盘点", text: "最近 7 天各品牌做了什么？逐品牌列出。", period: "week" },
  { tag: "动向", text: "最近有哪些品牌动向？" },
  { tag: "打法", text: "哪些营销打法值得借鉴？" },
  { tag: "节奏", text: "品牌之间的上新和联名节奏有什么不同？" },
];
const MAX_COMPOSER = 168;
type QuestionScope = { period: InsightRange; brand: string; month: string };

/** "品牌｜主题" → "主题": the brand is already shown by the dot / label beside it. */
function sourceTitle({ brand, title }: InsightSource) {
  const parts = title
    .split(/[｜|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const name = brand.trim();
  while (name && parts.length > 0 && parts[0].startsWith(name)) {
    const rest = parts[0]
      .slice(name.length)
      .replace(/^[\s·:：-]+/, "")
      .replace(/^[×x]\s*/, "× ")
      .trim();
    if (rest) {
      parts[0] = rest;
      break;
    }
    parts.shift();
  }
  return parts.join(" · ") || title;
}
function tone(label: string) {
  if (label === "来源记载") return "ok";
  if (label.includes("来源记载")) return "mixed";
  if (label.includes("预告")) return "warn";
  return "muted";
}
const shortDate = (date: string) => date.slice(5).replace("-", "/");
const paint = (name: string) => ({ "--dot": brandColor(name) }) as CSSProperties;

export function CalendarInsights({
  month,
  brand,
  brands,
  preview,
}: {
  month: string;
  brand: string;
  brands: Brand[];
  preview: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimer = useRef<number | null>(null);
  const lastBrand = useRef(brand);
  const pressedBackdrop = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastAsk = useRef<{ text: string; selection: QuestionScope } | null>(null);
  const [asked, setAsked] = useState("");
  const [selectedBrand, setSelectedBrand] = useState(brand);
  const [period, setPeriod] = useState<InsightRange>(() => {
    const nowMonth = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7);
    return month && month !== nowMonth ? "month" : "recent";
  });
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const [answer, setAnswer] = useState<{
    question: string;
    scope: string;
    month: string;
    result: CalendarInsight;
  }>();

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  function open() {
    if (brand !== lastBrand.current) {
      setSelectedBrand(brand);
      lastBrand.current = brand;
    }
    dialog.current?.showModal();
    fitComposer();
  }

  function close() {
    dialog.current?.close();
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setPending(false);
    // Hand the question back so it can be edited or re-sent.
    if (lastAsk.current) setQuestion(lastAsk.current.text);
  }

  function reset() {
    setAnswer(undefined);
    setError("");
    setAsked("");
    inputRef.current?.focus();
  }

  // Grow the composer with its text, up to a few lines. While the dialog is closed it has no
  // layout (scrollHeight 0), so leave the height to CSS and measure again on open.
  function fitComposer() {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight, MAX_COMPOSER)}px`;
  }
  useLayoutEffect(fitComposer, [question]);

  async function ask(
    text: string,
    selection: QuestionScope = { period, brand: selectedBrand, month },
  ) {
    const trimmed = text.trim();
    if (!trimmed || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    lastAsk.current = { text: trimmed, selection };
    setAsked(trimmed);
    setQuestion("");
    setPeriod(selection.period);
    setSelectedBrand(selection.brand);
    setPending(true);
    setError("");
    setCopied("idle");
    setAnswer(undefined);
    const scope = brands.find((item) => item.id === selection.brand)?.name || "全部品牌";
    try {
      const response = await fetch("/api/archive/calendar-insights", {
        method: "POST",
        signal: controller.signal,
        body: new URLSearchParams({
          question: trimmed,
          ...selection,
        }),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(data.error || "暂时无法获取回答，请稍后重试。");
        return;
      }
      setAnswer({
        question: trimmed,
        scope,
        month: selection.month,
        result: data as CalendarInsight,
      });
      bodyRef.current?.scrollTo({ top: 0 });
    } catch (e) {
      if (!controller.signal.aborted && (e as Error).name !== "AbortError") {
        setError("暂时无法获取回答，请稍后重试。");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setPending(false);
      }
    }
  }

  async function copy() {
    if (!answer) return;
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(insightMarkdown(answer, window.location.origin));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    copyTimer.current = window.setTimeout(() => setCopied("idle"), 2200);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Safari ends IME composition before keydown, so isComposing is already false on the
    // Enter that picks a Chinese candidate; keyCode 229 still marks that key as IME-owned.
    const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
    if (event.key === "Enter" && !event.shiftKey && !composing) {
      event.preventDefault();
      if (!pending && question.trim()) void ask(question);
    }
  }

  const empty = !answer && !pending && !error;
  const result = answer?.result;
  const summaryIsStatus =
    !!result &&
    result.citedStatus?.length > 0 &&
    result.summary === statusSummary(result.citedStatus);
  const citedTotal = result?.citedStatus?.reduce((sum, { count }) => sum + count, 0) || 0;
  const groups = result
    ? kinds
        .map((k) => ({ ...k, items: result.items.filter((item) => item.kind === k.kind) }))
        .filter((g) => g.items.length)
    : [];

  return (
    <div className={s.insights}>
      <button className={s.launch} type="button" aria-haspopup="dialog" onClick={open}>
        <span aria-hidden="true">✦</span> 问 AI
      </button>
      <dialog
        className={s.drawer}
        ref={dialog}
        aria-labelledby="calendar-insights-title"
        onPointerDown={(event) => {
          pressedBackdrop.current = event.target === dialog.current;
        }}
        onClick={(event) => {
          // Only a press that both starts and ends on the backdrop closes; a text selection
          // dragged out of the textarea must not. Never close mid-analysis by a stray tap.
          const fromBackdrop = pressedBackdrop.current && event.target === dialog.current;
          pressedBackdrop.current = false;
          if (fromBackdrop && !pending) close();
        }}
      >
        <div className={s.content}>
          <header className={s.head}>
            <div className={s.title}>
              <span className={s.mark} aria-hidden="true">
                ✦
              </span>
              <div>
                <h2 id="calendar-insights-title">问 AUSPEX</h2>
                <p>只依据已收录案卷回答，每条都能点回原文{preview ? " · 本地演示" : ""}</p>
              </div>
            </div>
            <button
              type="button"
              className={s.close}
              aria-label="关闭问 AI"
              title="收起问 AI"
              onClick={close}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </header>

          <div className={s.scope} role="group" aria-label="提问范围">
            <label className={s.pill}>
              <span className={s.srOnly}>时间范围</span>
              <select
                value={period}
                disabled={pending}
                onChange={(event) => setPeriod(event.target.value as InsightRange)}
              >
                <option value="week">最近 7 天</option>
                <option value="recent">最近 30 天</option>
                <option value="previous">上个自然月</option>
                <option value="month">当前日历月 · {month}</option>
              </select>
            </label>
            <label className={s.pill} data-dot={selectedBrand ? "" : undefined}>
              <span className={s.srOnly}>品牌</span>
              {selectedBrand && (
                <i
                  className={s.pillDot}
                  aria-hidden="true"
                  style={paint(brands.find((b) => b.id === selectedBrand)?.name || "")}
                />
              )}
              <select
                value={selectedBrand}
                disabled={pending}
                onChange={(event) => setSelectedBrand(event.target.value)}
              >
                <option value="">全部品牌</option>
                {brands.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            className={s.body}
            ref={bodyRef}
            data-empty={empty || undefined}
            aria-live="polite"
            aria-busy={pending}
          >
            {empty && (
              <div className={s.welcome}>
                <p className={s.welcomeLead}>想看这段时间的哪些竞品动作？</p>
                <p className={s.welcomeSub}>选好时间和品牌，挑一个问题开始，或者直接在下面输入。</p>
                <ul className={s.examples}>
                  {examples.map(({ tag, text, period: range }) => (
                    <li key={text}>
                      <button
                        type="button"
                        onClick={() =>
                          void ask(text, { period: range ?? period, brand: selectedBrand, month })
                        }
                      >
                        <em>{tag}</em>
                        <span>{text}</span>
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M6 3.5l4.5 4.5L6 12.5" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(pending || (error && asked)) && !answer && <p className={s.question}>{asked}</p>}
            {pending && (
              <div className={s.thinking} role="status">
                <p>
                  <span className={s.dots} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  正在查阅已收录案卷并校验引用…
                </p>
                <p>收起后可再打开查看结果。停止等待仍可能计入当日用量。</p>
                <div className={s.skel} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <b />
                  <i />
                  <i />
                </div>
              </div>
            )}
            {error && (
              <div className={s.error} role="alert">
                <p>{error}</p>
                {asked && (
                  <button
                    type="button"
                    onClick={() =>
                      lastAsk.current && void ask(lastAsk.current.text, lastAsk.current.selection)
                    }
                  >
                    重试
                  </button>
                )}
              </div>
            )}

            {answer && result && (
              <article className={s.answer}>
                <p className={s.question}>{answer.question}</p>

                <div className={s.meta}>
                  <span>
                    {shortDate(result.range.start)} – {shortDate(result.range.end)}
                  </span>
                  <span>
                    {answer.scope !== "全部品牌" && (
                      <i className={s.metaDot} aria-hidden="true" style={paint(answer.scope)} />
                    )}
                    {answer.scope}
                  </span>
                  <span>
                    收录 {result.total} 场{result.brands > 1 ? ` · ${result.brands} 个品牌` : ""}
                  </span>
                </div>

                {result.summary && !summaryIsStatus && (
                  <p className={s.summary}>{result.summary}</p>
                )}

                {citedTotal > 0 && (
                  <div className={s.evidence}>
                    <p>
                      引用 <b>{citedTotal}</b> 份案卷
                    </p>
                    <div className={s.bar} aria-hidden="true">
                      {result.citedStatus.map(({ label, count }) => (
                        <i key={label} data-tone={tone(label)} style={{ flexGrow: count }} />
                      ))}
                    </div>
                    <ul>
                      {result.citedStatus.map(({ label, count }) => (
                        <li key={label} data-tone={tone(label)}>
                          {label} {count}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.monthOnlyOutside > 0 && (
                  <p className={s.notice}>
                    另有 {result.monthOnlyOutside} 场仅知月份，无法确认是否落在这段时间内。
                  </p>
                )}
                {result.dropped > 0 && (
                  <p className={s.notice}>
                    有 {result.dropped} 条回答提到了没有引用其案卷的品牌，已移除。
                  </p>
                )}

                {groups.map((group) => (
                  <section className={s.group} key={group.kind} data-kind={group.kind}>
                    <header>
                      <h3>{group.kind}</h3>
                      <span className={s.count}>{group.items.length}</span>
                      <small>{group.note}</small>
                    </header>
                    <ol>
                      {group.items.map((item, index) => (
                        <li className={s.item} key={index}>
                          <p>{item.text}</p>
                          <ul className={s.sources}>
                            {item.sources.map((source) => {
                              const labels = source.statuses?.length ? source.statuses : ["待复核"];
                              return (
                                <li key={source.id}>
                                  <a
                                    href={`/c/${encodeURIComponent(source.id)}?from=calendar&month=${encodeURIComponent(answer.month)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={`${source.brand} · ${source.title}（新标签页打开）`}
                                  >
                                    <i
                                      className={s.srcDot}
                                      aria-hidden="true"
                                      style={paint(source.brand)}
                                    />
                                    <span className={s.srcTitle}>
                                      {answer.scope !== source.brand && <b>{source.brand}</b>}
                                      {sourceTitle(source)}
                                    </span>
                                    <span className={s.srcTags}>
                                      {labels.map((label) => (
                                        <span key={label} className={s.tag} data-tone={tone(label)}>
                                          {label}
                                        </span>
                                      ))}
                                      {!result.preview && source.excerpt === false && (
                                        <span
                                          className={s.tag}
                                          data-tone="muted"
                                          title="本次未读取该案卷的来源摘录"
                                        >
                                          仅摘要
                                        </span>
                                      )}
                                    </span>
                                    <svg
                                      className={s.ext}
                                      viewBox="0 0 16 16"
                                      aria-label="新标签页打开"
                                    >
                                      <path d="M6 4h6v6M12 4l-7 7" />
                                    </svg>
                                  </a>
                                </li>
                              );
                            })}
                          </ul>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}

                <footer className={s.foot}>
                  {!result.preview && result.total > 0 && (
                    <p>
                      本次读取 {result.referenced} 份活动记录，含 {result.detailed} 份来源摘录。AI
                      整理仅供参考，判断请回看原案卷。
                    </p>
                  )}
                  <div className={s.actions}>
                    {result.items.length > 0 && (
                      <button
                        type="button"
                        className={s.primary}
                        data-copied={copied === "ok" || undefined}
                        onClick={() => void copy()}
                      >
                        {copied === "ok" ? "已复制，可贴进飞书 ✓" : "复制为盘点（Markdown）"}
                      </button>
                    )}
                    <button type="button" className={s.ghost} onClick={reset}>
                      换个问题
                    </button>
                    {copied === "fail" && <span role="status">复制失败，请手动选择复制</span>}
                  </div>
                </footer>
              </article>
            )}
          </div>

          <form className={s.composer} onSubmit={submit}>
            <div className={s.field}>
              <label htmlFor="calendar-insights-question" className={s.srOnly}>
                你的问题
              </label>
              <textarea
                id="calendar-insights-question"
                ref={inputRef}
                rows={1}
                maxLength={MAX_QUESTION}
                value={question}
                disabled={pending}
                onKeyDown={onKeyDown}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder={
                  answer
                    ? "提一个新问题，例如：哪场联名的周边最多？"
                    : "例如：这个月有哪些值得参考的联名？"
                }
              />
              {pending ? (
                // Distinct keys: if React reused this node as the submit button, the click that
                // stops the request would also submit the form once the type flips.
                <button
                  key="stop"
                  className={s.stop}
                  type="button"
                  aria-label="停止分析"
                  title="停止等待，保留问题以便修改"
                  onClick={stop}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <rect x="4.5" y="4.5" width="7" height="7" rx="1.5" />
                  </svg>
                </button>
              ) : (
                <button
                  key="send"
                  className={s.send}
                  type="submit"
                  aria-label="发送"
                  disabled={!question.trim()}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 12.5V3.5M3.75 7.75L8 3.5l4.25 4.25" />
                  </svg>
                </button>
              )}
            </div>
            <p className={s.kbdHint}>Enter 发送 · Shift+Enter 换行</p>
          </form>
        </div>
      </dialog>
    </div>
  );
}
