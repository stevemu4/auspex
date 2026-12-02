import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Image as ImageIcon,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import {
  defaults,
  efforts,
  models,
  modelShort,
  outputHints,
  outputs,
  outputShort,
  type Settings,
} from "./settings";

const outputIcons = { auto: Sparkles, text: MessageCircle, image: ImageIcon };
const LIMIT = 4000;

type Props = {
  busy?: boolean;
  modelNames?: Record<Settings["model"], string>;
  draft: string;
  settings: Settings;
  hasTurns: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onDraft: (text: string) => void;
  onSetting: (name: keyof Settings, value: string) => void;
  onSend: () => void;
};

function placeholder(settings: Settings, hasTurns: boolean) {
  if (settings.output === "text")
    return hasTurns ? "继续聊主题、改文案…" : "聊上新主题，或者写一句文案…";
  if (settings.output === "image") return hasTurns ? "说说这张图要怎么改…" : "描述想画的海报…";
  return hasTurns ? "继续聊，或说说这张图要怎么改…" : "写下你的想法，或描述想画的图…";
}

export default function Composer({
  busy = false,
  modelNames = models,
  draft,
  settings,
  hasTurns,
  inputRef,
  onDraft,
  onSetting,
  onSend,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  // Grow with the text up to the CSS max-height, then scroll inside.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [draft, inputRef]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const near = draft.length > LIMIT * 0.85;
  return (
    <form
      className="studio-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      <textarea
        ref={inputRef}
        aria-label="创作消息"
        placeholder={placeholder(settings, hasTurns)}
        value={draft}
        rows={1}
        maxLength={LIMIT}
        enterKeyHint="send"
        onChange={(e) => onDraft(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            e.nativeEvent.keyCode !== 229
          ) {
            e.preventDefault();
            onSend();
          }
        }}
      />

      <div className="studio-controls">
        <fieldset className="studio-output">
          <legend className="studio-sr">输出方式</legend>
          {(Object.keys(outputs) as Settings["output"][]).map((value) => {
            const Icon = outputIcons[value];
            return (
              <label key={value} title={outputHints[value]}>
                <input
                  type="radio"
                  name={id + "-output"}
                  value={value}
                  aria-label={outputs[value] + "：" + outputHints[value]}
                  checked={settings.output === value}
                  onChange={() => onSetting("output", value)}
                />
                <span>
                  <Icon size={14} aria-hidden />
                  <b className="studio-long">{outputs[value]}</b>
                  <b className="studio-short">{outputShort[value]}</b>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className="studio-tune" ref={wrap}>
          <button
            type="button"
            ref={trigger}
            className="studio-tune-trigger"
            aria-expanded={open}
            aria-controls={id + "-tune"}
            aria-label={
              "模型与推理：" + modelNames[settings.model] + "，" + efforts[settings.effort] + "推理"
            }
            onClick={() => setOpen((o) => !o)}
          >
            <span className="studio-tune-model">
              {modelNames[settings.model] === models[settings.model]
                ? modelShort[settings.model]
                : modelNames[settings.model]}
            </span>
            <span className="studio-tune-effort">
              <EffortDots level={settings.effort} />
              {efforts[settings.effort]}
            </span>
            <ChevronDown size={14} aria-hidden />
          </button>
          {open && (
            <div className="studio-pop" id={id + "-tune"} role="dialog" aria-label="模型与推理">
              <fieldset>
                <legend>模型</legend>
                <div className="studio-models">
                  {(Object.keys(models) as Settings["model"][]).map((value) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name={id + "-model"}
                        value={value}
                        checked={settings.model === value}
                        onChange={() => onSetting("model", value)}
                      />
                      <span>
                        <b>{modelNames[value]}</b>
                        {value === defaults.model && <small>默认</small>}
                        <Check size={15} aria-hidden />
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>
                  推理档位
                  <small>
                    {efforts[settings.effort]}
                    {settings.effort === defaults.effort && " · 默认"}
                  </small>
                </legend>
                <div className="studio-efforts">
                  {(Object.keys(efforts) as Settings["effort"][]).map((value) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name={id + "-effort"}
                        value={value}
                        checked={settings.effort === value}
                        onChange={() => onSetting("effort", value)}
                      />
                      <span>{efforts[value]}</span>
                    </label>
                  ))}
                </div>
                <div className="studio-scale" aria-hidden>
                  <span>回得更快</span>
                  <span>想得更深</span>
                </div>
              </fieldset>
              <p>新设置从下一条消息起生效，已发送的消息保留当时的设置。</p>
            </div>
          )}
        </div>

        <span className={"studio-hint" + (near ? " is-near" : "")} aria-hidden={!near}>
          {near ? draft.length + " / " + LIMIT : "Enter 发送 · Shift + Enter 换行"}
        </span>
        <button
          type="submit"
          className="studio-send"
          aria-label="发送"
          disabled={busy || !draft.trim()}
        >
          <ArrowUp size={19} />
        </button>
      </div>
    </form>
  );
}

function EffortDots({ level }: { level: Settings["effort"] }) {
  const n = Object.keys(efforts).indexOf(level) + 1;
  return (
    <i className="studio-dots" aria-hidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} data-on={i <= n || undefined} />
      ))}
    </i>
  );
}
