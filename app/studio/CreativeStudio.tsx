"use client";
import { useLayoutEffect, useRef, useState, useEffect } from "react";
import {
  Aperture,
  ArrowUpRight,
  Image as ImageIcon,
  MessageCircle,
  PenLine,
  RotateCcw,
} from "lucide-react";
import { previewReply, sample, type Poster, type Turn } from "./preview";
import PosterArt from "./PosterArt";
import Composer from "./Composer";
import { PosterCard, PosterLightbox } from "./PosterCard";
import {
  defaults,
  efforts,
  modelShort,
  models,
  outputs,
  readSettings,
  type Settings,
} from "./settings";
import "./studio.css";

type ChatTurn = Turn & { delivery?: "pending" | "failed" };
type Chat = { turns: ChatTurn[]; draft: string; settings: Settings };
const empty = (): Chat => ({ turns: [], draft: "", settings: defaults });
function loadChat(key: string): Chat {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    if (
      saved &&
      typeof saved.draft === "string" &&
      Array.isArray(saved.turns) &&
      saved.turns.every((t: Turn) => typeof t?.prompt === "string" && typeof t.reply === "string")
    )
      return {
        turns: saved.turns.map((turn: ChatTurn) =>
          turn.delivery === "pending"
            ? { ...turn, delivery: "failed", reply: "页面已刷新，未收到这条消息的回复。" }
            : turn,
        ),
        draft: saved.draft,
        settings: readSettings(saved.settings, saved.image === true),
      };
  } catch {
    /* A new tab can still run the preview when session storage is unavailable. */
  }
  return empty();
}

/** Splits a reply into paragraphs and, where lines start with ①②③, a list of directions. */
function ReplyText({ text, onPick }: { text: string; onPick?: (n: number) => void }) {
  return (
    <div className="studio-reply">
      {text.split(/\n{2,}/).map((block, b) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^[①-⑤]/.test(l.trim()))) {
          return (
            <ol className="studio-options" key={b}>
              {lines.map((line, i) => {
                const body = line.trim().slice(1).trim();
                const cut = body.search(/[　\s]{1,}/);
                const head = cut > 0 ? body.slice(0, cut) : body,
                  rest = cut > 0 ? body.slice(cut).trim() : "";
                return (
                  <li key={i}>
                    <span className="studio-option-no" aria-hidden>
                      {i + 1}
                    </span>
                    <div>
                      <b>{head}</b>
                      {rest && <p>{rest}</p>}
                    </div>
                    {onPick && (
                      <button
                        type="button"
                        onClick={() => onPick(i)}
                        aria-label={"按「" + head + "」画一张海报"}
                      >
                        按这个画
                        <ArrowUpRight size={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          );
        }
        return <p key={b}>{block}</p>;
      })}
    </div>
  );
}

function SentWith({ settings, actualModel }: { settings: Settings; actualModel?: string }) {
  return (
    <span
      className="studio-sent"
      title={
        models[settings.model] +
        " · " +
        efforts[settings.effort] +
        "推理 · " +
        outputs[settings.output]
      }
    >
      <span className="studio-sr">发送设置：</span>
      <i>{actualModel || modelShort[settings.model]}</i>
      <i>{efforts[settings.effort]}推理</i>
      <i>{outputs[settings.output]}</i>
    </span>
  );
}

type Status = { enabled: boolean; revision: string; sol?: string; astra?: string };
async function status(): Promise<Status> {
  const r = await fetch("/api/studio", { cache: "no-store" });
  if (!r.ok) throw Error("暂时无法读取创作室 API 状态。");
  return r.json();
}

export default function CreativeStudio({ owner }: { owner: string }) {
  const key = "auspex-studio:v1:" + owner;
  const [chat, setChat] = useState<Chat>(empty);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setChat(loadChat(key));
        setRestored(true);
      }
    });
    return () => {
      active = false;
    };
  }, [key]);
  const [storageError, setStorageError] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [zoom, setZoom] = useState<{ poster: Poster; version: number } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stream = useRef<HTMLDivElement>(null);
  const lastTurn = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(chat));
      queueMicrotask(() => setStorageError(false));
    } catch {
      queueMicrotask(() => setStorageError(true));
    }
  }, [key, chat, restored]);
  const latest = chat.turns.at(-1);
  // On restore jump to the end; after a new turn, bring the new prompt to the top so a tall poster doesn't push it out of view.
  useLayoutEffect(() => {
    const el = stream.current;
    if (!el) return;
    if (!mounted.current) {
      mounted.current = true;
      el.scrollTop = el.scrollHeight;
      return;
    }
    const turn = lastTurn.current;
    if (!turn) return;
    const top = Math.min(turn.offsetTop - 12, el.scrollHeight - el.clientHeight);
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  }, [chat.turns.length, latest?.delivery]);

  const [api, setApi] = useState<Status | null>(null),
    [error, setError] = useState("");
  const busy = latest?.delivery === "pending";
  const sending = useRef(false);
  useEffect(() => {
    let live = true;
    const check = () => {
      void status()
        .then((s) => {
          if (live) setApi(s);
        })
        .catch(() => {
          if (live) setError("创作室状态读取失败，请刷新重试。");
        });
    };
    check();
    window.addEventListener("focus", check);
    window.addEventListener("studio-config-updated", check);
    return () => {
      live = false;
      window.removeEventListener("focus", check);
      window.removeEventListener("studio-config-updated", check);
    };
  }, []);
  async function send(suggestion?: string, retry = false) {
    const prompt = (suggestion ?? chat.draft).trim();
    if (!restored || !prompt || sending.current) return;
    sending.current = true;
    const history = chat.turns.filter((turn) => !turn.delivery);
    const index = retry ? chat.turns.length - 1 : chat.turns.length;
    const pending: ChatTurn = {
      prompt,
      settings: chat.settings,
      fruit: "",
      title: "",
      reply: "",
      delivery: "pending",
    };
    setChat((prev) => ({
      ...prev,
      draft: suggestion === undefined ? "" : prev.draft,
      turns: [...prev.turns.slice(0, index), pending],
    }));
    input.current?.focus({ preventScroll: true });
    function finish(turn: ChatTurn) {
      setChat((prev) => ({
        ...prev,
        turns: prev.turns.map((existing, i) => (i === index ? turn : existing)),
      }));
    }
    setError("");
    try {
      const current = await status();
      setApi(current);
      if (current.enabled && current.revision !== api?.revision)
        throw Error("API 配置已更新，请确认模型后重新发送。");
      let turn: Turn;
      if (!current.enabled) turn = previewReply(prompt, history, chat.settings);
      else {
        const previous = history.at(-1)?.api;
        const r = await fetch("/api/studio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            requestId: crypto.randomUUID(),
            ...chat.settings,
            revision: current.revision,
            parent: previous?.revision === current.revision ? previous.turnId : undefined,
          }),
        });
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "API 请求失败。");
        turn = {
          prompt,
          settings: chat.settings,
          fruit: "",
          title: "",
          reply: data.reply || "图片已生成。",
          api: {
            turnId: data.turnId,
            revision: data.revision,
            images: data.images,
            actualModel: data.actualModel,
          },
        };
      }
      finish(turn);
    } catch (e) {
      finish({
        ...pending,
        delivery: "failed",
        reply: (e as Error).message || "发送失败，请重试。",
      });
    } finally {
      sending.current = false;
    }
  }
  function selectSetting(name: keyof Settings, value: string) {
    setChat((prev) => ({ ...prev, settings: readSettings({ ...prev.settings, [name]: value }) }));
  }
  const follow =
    latest && !latest.delivery
      ? chat.settings.output === "text"
        ? ["写一句上新文案"]
        : latest.poster || latest.api?.images.length
          ? ["背景改成蓝色", "杯子放大一点", "改成横版"]
          : chat.settings.output === "image"
            ? ["按第二个方向画一张海报"]
            : ["按第二个方向画一张海报", "写一句上新文案"]
      : [];
  const posters = chat.turns.flatMap((t) => (t.poster ? [t.poster] : []));

  return (
    <section className="studio-page" aria-label="AI 创作室">
      <div className="studio-shell">
        <header className="studio-bar">
          <div className="studio-name">
            <span className="studio-mark">
              <Aperture size={20} />
            </span>
            <h1>AI 创作室</h1>
          </div>
          <span className="studio-status">
            <span>{api?.enabled ? "已配置 GPT" : api ? "示例模式" : "正在读取 API 状态"}</span>
          </span>
          {chat.turns.length > 0 && !busy && (
            <div className="studio-actions">
              {resetting ? (
                <>
                  <span>清空本页对话？</span>
                  <button type="button" onClick={() => setResetting(false)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="studio-danger"
                    onClick={() => {
                      setChat((prev) => ({ ...empty(), settings: prev.settings }));
                      setResetting(false);
                      input.current?.focus();
                    }}
                  >
                    确认清空
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setResetting(true)} aria-label="重新开始">
                  <RotateCcw size={14} />
                  <span className="studio-wide">重新开始</span>
                </button>
              )}
            </div>
          )}
        </header>

        <div className="studio-stream" ref={stream}>
          {!latest ? (
            <div className="studio-welcome">
              <div className="studio-intro">
                <h2>今天想创作什么？</h2>
                <p>一起想上新主题、写文案，或者把想法画成一张海报。</p>
              </div>
              <div className="studio-starters">
                {chat.settings.output !== "image" && (
                  <button type="button" onClick={() => send("给青柠新品想三个上新主题")}>
                    <MessageCircle size={18} />
                    <span>
                      <b>想三个上新主题</b>
                      <small>出三个方向，挑一个接着做</small>
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                )}
                {chat.settings.output !== "image" && (
                  <button type="button" onClick={() => send("写一句上新文案")}>
                    <PenLine size={18} />
                    <span>
                      <b>写一句上新文案</b>
                      <small>先要一句能直接用的</small>
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                )}
                {chat.settings.output !== "text" && (
                  <button type="button" onClick={() => send("画一张青柠上新海报")}>
                    <ImageIcon size={18} />
                    <span>
                      <b>画一张青柠海报</b>
                      <small>出样稿，再一句句改</small>
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                )}
              </div>
              <div className="studio-specimen" aria-hidden>
                <PosterArt poster={sample} />
                <span>青柠上新 · 海报样稿</span>
              </div>
            </div>
          ) : (
            <div className="studio-thread" role="log" aria-label="创作对话" aria-live="polite">
              {chat.turns.map((turn, i) => {
                const isLast = i === chat.turns.length - 1;
                let card = null;
                if (turn.poster) {
                  const p = turn.poster,
                    v = posters.indexOf(p) + 1,
                    before = posters[v - 2];
                  card = (
                    <PosterCard
                      poster={p}
                      prev={before}
                      version={v}
                      onZoom={() => setZoom({ poster: p, version: v })}
                    />
                  );
                }
                const themed =
                  !turn.delivery &&
                  !turn.api &&
                  isLast &&
                  chat.settings.output !== "text" &&
                  !turn.poster &&
                  /①/.test(turn.reply);
                return (
                  <div className="studio-turn" key={i} ref={isLast ? lastTurn : undefined}>
                    <div className="studio-user">
                      <span className="studio-sr">你：</span>
                      {turn.prompt}
                    </div>
                    <div className="studio-response">
                      <div className="studio-speaker">
                        <span className="studio-mark" aria-hidden>
                          <Aperture size={14} />
                        </span>
                        <b>创作室</b>
                        {turn.settings && (
                          <SentWith settings={turn.settings} actualModel={turn.api?.actualModel} />
                        )}
                      </div>
                      <div className="studio-body">
                        <ReplyText
                          text={turn.delivery === "pending" ? "正在处理请求…" : turn.reply}
                          onPick={
                            themed
                              ? (n) => send("按第" + "一二三"[n] + "个方向画一张海报")
                              : undefined
                          }
                        />
                        {turn.delivery === "failed" && isLast && (
                          <div className="studio-follow">
                            <button type="button" onClick={() => send(turn.prompt, true)}>
                              重新发送
                            </button>
                          </div>
                        )}
                        {card}
                        {turn.api?.images.map((id, index) => (
                          <figure className="studio-poster studio-api-image" key={id}>
                            <a href={"/api/studio?image=" + id} target="_blank" rel="noreferrer">
                              <img
                                loading="lazy"
                                alt={"生成图片 " + (index + 1)}
                                src={"/api/studio?image=" + id}
                              />
                            </a>
                            <figcaption>
                              <a
                                download={"创作室-" + id + ".png"}
                                href={"/api/studio?image=" + id}
                              >
                                下载 PNG
                              </a>
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
              {follow.length > 0 && (
                <div className="studio-follow" aria-label="接着可以">
                  <span>接着可以</span>
                  {follow.map((text) => (
                    <button type="button" key={text} onClick={() => send(text)}>
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="studio-dock">
          {error && <p role="status">{error}</p>}
          <Composer
            busy={busy || !restored}
            modelNames={
              api?.enabled
                ? {
                    "gpt-6.2-sol": api.sol || models["gpt-6.2-sol"],
                    "gpt-6.2-astra": api.astra || models["gpt-6.2-astra"],
                  }
                : models
            }
            draft={chat.draft}
            settings={chat.settings}
            hasTurns={Boolean(latest)}
            inputRef={input}
            onDraft={(draft) => setChat((prev) => ({ ...prev, draft }))}
            onSetting={selectSetting}
            onSend={() => send()}
          />
          <p className={"studio-note" + (storageError ? " is-error" : "")} role="status">
            {storageError
              ? "此浏览器暂时无法保存，刷新前请留存所需内容。"
              : api?.enabled
                ? "由已配置的供应商处理，调用计入创作室用量。"
                : "对话和图片由本地模板演示，当前标签页内保留。"}
          </p>
        </div>
      </div>
      <PosterLightbox
        poster={zoom?.poster ?? null}
        version={zoom?.version ?? 0}
        onClose={() => setZoom(null)}
      />
    </section>
  );
}
