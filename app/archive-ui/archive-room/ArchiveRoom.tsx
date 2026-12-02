"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import styles from "./ArchiveRoom.module.css";
import { CaseIndex, CasePaper, formatDate } from "./Reader";
import type { ArchiveRoomProps, Dossier } from "./types";

/*
 * 状态机：idle → pulling（抽出 + 翻开封面）→ open → closing（合上 + 放回）→ idle
 * 同一时刻只有一份卷夹在柜外，所以不可能出现重复卷夹。
 * 动画一律用 Web Animations API，终点由 CSS 决定（JS 只测量起止位置），
 * 因此窗口尺寸变化时，展开后的布局由 CSS 自然适配。
 */
type Phase = "idle" | "pulling" | "open" | "closing";

type StackItem =
  | { kind: "divider"; key: string; label: string; depth: number }
  | { kind: "folder"; key: string; dossier: Dossier; depth: number; order: number };

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};
const px = (n: number) => `${Math.round(n * 10) / 10}px`;
const box = (r: Rect) => ({
  left: px(r.left),
  top: px(r.top),
  width: px(r.width),
  height: px(r.height),
});

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

const isCompact = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;

export function ArchiveRoom({
  dossiers,
  initialDossierId,
  title = "档案柜",
  onOpenFullCase,
  onAnalyze,
  onIntake,
  onDossierOpen,
  onDossierClose,
  onSelect,
  onBrandRequest,
  onBrandPrefetch,
  onCaseRequest,
}: ArchiveRoomProps) {
  const uid = useId().replace(/:/g, "");
  const reduced = usePrefersReducedMotion();

  /* ---------- 柜内排布：按品类插入分隔卡，由后往前 ---------- */
  const { stack, folders } = useMemo(() => {
    const items: StackItem[] = [];
    const order: Dossier[] = [];
    const seen = new Set<string>();
    const cats: string[] = [];
    for (const d of dossiers) {
      if (!seen.has(d.category)) {
        seen.add(d.category);
        cats.push(d.category);
      }
    }
    for (const cat of cats) {
      items.push({ kind: "divider", key: `div-${cat}`, label: cat, depth: items.length });
      for (const d of dossiers.filter((x) => x.category === cat)) {
        items.push({
          kind: "folder",
          key: d.id,
          dossier: d,
          depth: items.length,
          order: order.length,
        });
        order.push(d);
      }
    }
    return { stack: items, folders: order };
  }, [dossiers]);

  /* ---------- 状态 ---------- */
  const [selectedId, setSelectedId] = useState(
    () => initialDossierId ?? folders[folders.length - 1]?.id ?? "",
  );
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [position, setPosition] = useState({ index: 0, id: "" });
  const [paused, setPaused] = useState(false);

  const liftedId = openId ?? hoverId ?? selectedId;
  const openDossier = folders.find((d) => d.id === openId) ?? null;

  useEffect(() => {
    if (openId && openDossier?.caseListState === "loading") void onBrandRequest?.(openId);
  }, [openId, openDossier?.caseListState, onBrandRequest]);
  useEffect(() => {
    if (!onBrandPrefetch || phase !== "idle" || openId || !hoverId) return;
    const target = folders.find((d) => d.id === hoverId);
    if (!target || target.caseListState !== "loading") return;
    const timer = window.setTimeout(() => onBrandPrefetch(hoverId), 150);
    return () => window.clearTimeout(timer);
  }, [hoverId, phase, openId, folders, onBrandPrefetch]);
  const matchingIndex = openDossier?.cases.findIndex((c) => c.id === position.id) ?? -1;
  const caseIndex =
    matchingIndex >= 0
      ? matchingIndex
      : Math.min(position.index, Math.max(0, (openDossier?.cases.length ?? 1) - 1));
  const setCaseIndex = (index: number) =>
    setPosition({ index, id: openDossier?.cases[index]?.id ?? "" });
  const activeCase = openDossier?.cases[caseIndex];
  // Keep the visible case when a refreshed list inserts newer cases ahead of it.
  if (activeCase && activeCase.id !== position.id)
    setPosition({ index: caseIndex, id: activeCase.id });
  if (openId && !openDossier) {
    setOpenId(null);
    setHoverId(null);
    setPhase("idle");
  }
  useEffect(() => {
    if (activeCase?.loadState === "loading") onCaseRequest?.(activeCase.id);
  }, [activeCase?.id, activeCase?.loadState, onCaseRequest]);

  /* ---------- refs ---------- */
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  const itemEls = useRef<(HTMLElement | null)[]>([]);
  const folderEls = useRef(new Map<string, HTMLButtonElement>());
  const shellRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pointerType = useRef<string>("mouse");
  const selectedAtPress = useRef<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const hoverTimer = useRef(0);
  const hoverTo = (id: string | null) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHoverId(id), id ? 70 : 160);
  };

  const anims = useRef<Animation[]>([]);
  const seq = useRef(0);
  const fast = useRef(false);
  const quickNext = useRef(false);
  const lastClosedAt = useRef(0);
  const closeFrom = useRef<{ rect: Rect; cover: string; coverOpacity: string } | null>(null);
  const pending = useRef<{ id: string; caseIndex: number } | null>(null);
  const returnFocus = useRef<string | null>(null);

  const play = useCallback(
    (el: Element | null, keyframes: Keyframe[], opts: KeyframeAnimationOptions) => {
      if (!el) return Promise.resolve(false);
      const a = el.animate(keyframes, { ...opts, duration: fast.current ? 0 : opts.duration });
      anims.current.push(a);
      return a.finished
        .then(
          () => true,
          () => false,
        )
        .finally(() => {
          anims.current = anims.current.filter((x) => x !== a);
        });
    },
    [],
  );

  const cancelAll = () => {
    seq.current++;
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
  };
  const finishAll = () => {
    fast.current = true;
    anims.current.forEach((a) => {
      try {
        a.finish();
      } catch {
        a.cancel();
      }
    });
  };

  /* ---------- 遮挡测量：该卷夹下半部被前面的卷夹或柜面遮住多少 ---------- */
  const occlusion = (dossierId: string, folderRect: Rect) => {
    const item = stack.find((s) => s.kind === "folder" && s.dossier.id === dossierId);
    if (!item) return 0;
    const next = itemEls.current[item.depth + 1];
    const plateTop = plateRef.current?.getBoundingClientRect().top ?? Infinity;
    const occluderTop = Math.min(next ? next.getBoundingClientRect().top : Infinity, plateTop);
    const bottom = folderRect.top + folderRect.height;
    return Math.max(0, Math.min(folderRect.height, bottom - occluderTop));
  };

  /* ---------- 抽出 ---------- */
  const openFolder = useCallback(
    (id: string, atCase = 0, quick = false) => {
      if (phase === "closing") {
        pending.current = { id, caseIndex: atCase };
        finishAll();
        return;
      }
      if (phase !== "idle") return;
      quickNext.current = quick || Date.now() - lastClosedAt.current < 6000;
      fast.current = false;
      window.clearTimeout(hoverTimer.current);
      setSelectedId(id);
      setHoverId(null);
      setPosition({ index: atCase, id: "" });
      setOpenId(id);
      setPhase("pulling");
      onSelect?.(id);
    },
    [phase, onSelect],
  );

  useLayoutEffect(() => {
    if (phase !== "pulling" || !openId) return;
    const shell = shellRef.current;
    const folder = folderEls.current.get(openId);
    if (!shell || !folder) return;
    const id = ++seq.current;
    const compact = isCompact();
    const quick = quickNext.current;
    const to = rectOf(shell);
    // 抽出过程中焦点落在“合上”按钮上，键盘用户随时可以取消
    closeBtnRef.current?.focus({ preventScroll: true });

    if (reduced) {
      void play(shell, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "linear" }).then(
        (ok) => {
          if (ok && seq.current === id) setPhase("open");
        },
      );
      return;
    }

    const from = rectOf(folder);
    const occ = occlusion(openId, from);
    const lift = Math.max(occ + 18, 72);
    const flight = quick ? 480 : 760;
    const coverDur = quick ? 300 : 460;
    const up: Rect = { ...from, top: from.top - lift };

    const shellFlight = play(
      shell,
      [
        {
          ...box(from),
          clipPath: `inset(0 0 ${px(occ)} 0)`,
          transform: "rotate(0deg)",
          offset: 0,
          easing: "cubic-bezier(.25,.7,.3,1)",
        },
        {
          ...box(up),
          clipPath: "inset(0 0 0 0)",
          transform: "rotate(-0.5deg)",
          offset: 0.34,
          easing: "cubic-bezier(.6,0,.2,1)",
        },
        { ...box(to), clipPath: "inset(0 0 0 0)", transform: "rotate(0deg)", offset: 1 },
      ],
      { duration: flight, easing: "linear" },
    );
    void play(
      shadowRef.current,
      [
        { opacity: 0.25, transform: "translateY(2px) scale(0.98)" },
        { opacity: 0.8, transform: "translateY(22px) scale(1.02)", offset: 0.34 },
        { opacity: 0.6, transform: "translateY(14px) scale(1)" },
      ],
      { duration: flight, easing: "ease-out" },
    );

    void shellFlight.then(async (ok) => {
      if (!ok || seq.current !== id) return;

      const coverOk = await play(
        coverRef.current,
        compact
          ? [
              { transform: "rotateX(0deg)", opacity: 1 },
              { transform: "rotateX(-100deg)", opacity: 0 },
            ]
          : [{ transform: "rotateY(0deg)" }, { transform: "rotateY(-180deg)" }],
        { duration: coverDur, easing: "cubic-bezier(.45,0,.2,1)", fill: "forwards" },
      );
      if (!coverOk || seq.current !== id) return;
      setPhase("open");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, openId]);

  /* 完全展开后：焦点进入内页 + 回调 */
  useEffect(() => {
    if (phase === "open" && openId) {
      // 清掉封面动画的保持帧，让 CSS 接管展开态（窗口缩放时自然适配）
      coverRef.current?.getAnimations().forEach((a) => a.cancel());
      headingRef.current?.focus({ preventScroll: true });
      onDossierOpen?.(openId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  /* ---------- 合上与归位 ---------- */
  const closeFolder = useCallback(() => {
    if (!openId) return;
    if (phase === "closing") {
      finishAll(); // 再按一次 Esc：立即归位
      return;
    }
    const shell = shellRef.current;
    const cover = coverRef.current;
    if (!shell || !cover) return;
    const compact = isCompact();
    // 从“当前真实位置”开始合上，动画中途关闭也不会跳帧
    let coverTransform: string;
    let coverOpacity: string;
    if (phase === "open") {
      coverTransform = compact ? "rotateX(-100deg)" : "rotateY(-180deg)";
      coverOpacity = compact ? "0" : "1";
    } else {
      const cs = getComputedStyle(cover);
      coverTransform =
        cs.transform === "none" ? (compact ? "rotateX(0deg)" : "rotateY(0deg)") : cs.transform;
      coverOpacity = cs.opacity;
    }
    closeFrom.current = { rect: rectOf(shell), cover: coverTransform, coverOpacity };
    cancelAll();
    fast.current = false;
    setPhase("closing");
  }, [openId, phase]);

  const finishClose = useCallback(() => {
    const id = openId;
    setPhase("idle");
    setOpenId(null);
    lastClosedAt.current = Date.now();
    if (id) {
      onDossierClose?.(id);
      returnFocus.current = id;
    }
    const next = pending.current;
    pending.current = null;
    if (next)
      requestAnimationFrame(() => {
        quickNext.current = true;
        fast.current = false;
        setSelectedId(next.id);
        setPosition({ index: next.caseIndex, id: "" });
        setOpenId(next.id);
        setPhase("pulling");
      });
  }, [openId, onDossierClose]);

  useLayoutEffect(() => {
    if (phase !== "closing" || !openId) return;
    const shell = shellRef.current;
    const cover = coverRef.current;
    const folder = folderEls.current.get(openId);
    const start = closeFrom.current;
    if (!shell || !cover || !folder || !start) {
      finishClose();
      return;
    }
    const id = ++seq.current;
    const compact = isCompact();

    if (reduced) {
      void play(
        shell,
        [
          { ...box(start.rect), opacity: 1 },
          { ...box(start.rect), opacity: 0 },
        ],
        {
          duration: 140,
          fill: "forwards",
        },
      ).then(() => seq.current === id && finishClose());
      return;
    }

    const to = rectOf(folder);
    const occ = occlusion(openId, to);
    const lift = Math.max(occ + 18, 72);
    const up: Rect = { ...to, top: to.top - lift };
    const coverOpen =
      !/rotate[XY]\(0deg\)/.test(start.cover) && start.cover !== "matrix(1, 0, 0, 1, 0, 0)";

    (async () => {
      // 1. 合上封面（保持在阅读位置）
      if (coverOpen) {
        const ok = await play(
          cover,
          [
            { transform: start.cover, opacity: compact ? start.coverOpacity : 1 },
            { transform: compact ? "rotateX(0deg)" : "rotateY(0deg)", opacity: 1 },
          ],
          { duration: 340, easing: "cubic-bezier(.5,0,.25,1)", fill: "backwards" },
        );
        if (!ok || seq.current !== id) return;
      }
      // 2. 回到原位上方，再落回柜中（下半部重新被遮住）

      void play(
        shadowRef.current,
        [
          { opacity: 0.6, transform: "translateY(14px) scale(1)" },
          { opacity: 0.8, transform: "translateY(22px) scale(1.02)", offset: 0.66 },
          { opacity: 0.2, transform: "translateY(2px) scale(0.98)" },
        ],
        { duration: 620, easing: "ease-in-out", fill: "forwards" },
      );
      const ok = await play(
        shell,
        [
          {
            ...box(start.rect),
            clipPath: "inset(0 0 0 0)",
            transform: "rotate(0deg)",
            offset: 0,
            easing: "cubic-bezier(.55,0,.35,1)",
          },
          {
            ...box(up),
            clipPath: "inset(0 0 0 0)",
            transform: "rotate(-0.5deg)",
            offset: 0.66,
            easing: "cubic-bezier(.3,0,.25,1)",
          },
          { ...box(to), clipPath: `inset(0 0 ${px(occ)} 0)`, transform: "rotate(0deg)", offset: 1 },
        ],
        { duration: 620, easing: "linear", fill: "forwards" },
      );
      if (!ok || seq.current !== id) return;

      finishClose();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, openId]);

  /* ---------- 全局：Esc、焦点圈定、窗口尺寸、失焦暂停、滚动锁定 ---------- */
  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeFolder();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, closeFolder]);

  useEffect(() => {
    const onResize = () => {
      if (phase === "pulling" || phase === "closing") finishAll();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [phase]);

  useEffect(() => {
    const onVisibility = () => setPaused(document.hidden || !document.hasFocus());
    const onBlur = () => setPaused(true);
    const onFocus = () => setPaused(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (openId) stage.setAttribute("inert", "");
    else {
      stage.removeAttribute("inert");
      // 归位后焦点回到原卷夹（选中状态保持不变）
      if (returnFocus.current)
        folderEls.current.get(returnFocus.current)?.focus({ preventScroll: true });
      returnFocus.current = null;
    }
    const outside: HTMLElement[] = [];
    if (openId) {
      let node: HTMLElement | null = rootRef.current;
      while (node && node !== document.body) {
        for (const sibling of Array.from(node.parentElement?.children ?? [])) {
          if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
            sibling.inert = true;
            outside.push(sibling);
          }
        }
        node = node.parentElement;
      }
    }
    const prev = document.body.style.overflow;
    if (openId) document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      outside.forEach((el) => {
        el.inert = false;
      });
    };
  }, [openId]);

  useEffect(
    () => () => {
      anims.current.forEach((a) => a.cancel());
      window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  const trapFocus = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const nodes = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex="0"], h2[tabindex="-1"]',
      ),
    ).filter((n) => n.getClientRects().length > 0 && !n.closest('[inert],[aria-hidden="true"]'));
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  /* ---------- 翻找 ---------- */
  const selIndex = Math.max(
    0,
    folders.findIndex((d) => d.id === selectedId),
  );
  const selected = folders[selIndex];
  const hoverIndex = hoverId ? folders.findIndex((d) => d.id === hoverId) : -1;
  const shownIndex = hoverIndex >= 0 ? hoverIndex : selIndex;
  const shown = folders[shownIndex];

  const moveSelection = (delta: number, focus = true) => {
    const next = folders[Math.min(folders.length - 1, Math.max(0, selIndex + delta))];
    if (!next || next.id === selectedId) return;
    setSelectedId(next.id);
    setHoverId(null);
    onSelect?.(next.id);

    if (focus) folderEls.current.get(next.id)?.focus({ preventScroll: true });
  };

  const onDrawerKey = (e: ReactKeyboardEvent) => {
    const map: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
    if (e.key in map) {
      e.preventDefault();
      moveSelection(map[e.key]);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      moveSelection(e.key === "Home" ? -folders.length : folders.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (selected) openFolder(selected.id);
    }
  };

  const onFolderClick = (id: string) => {
    // 触屏：第一次点选中（卷夹升起），再点一次或点“抽出”才打开
    const wasSelected = (selectedAtPress.current ?? selectedId) === id;
    selectedAtPress.current = null;
    if (pointerType.current === "touch" && !wasSelected) {
      setSelectedId(id);
      onSelect?.(id);

      return;
    }
    openFolder(id);
  };

  /* ---------- 渲染 ---------- */
  return (
    <div
      ref={rootRef}
      className={styles.root}
      data-archive-room
      data-phase={phase}
      data-paused={paused || undefined}
      data-reduced={reduced || undefined}
    >
      <div ref={stageRef} className={styles.stage} data-receded={openId ? "" : undefined}>
        <div className={styles.room} aria-hidden="true" />

        <h1 className={styles.srOnly}>{title}</h1>

        <section className={styles.cabinet} aria-label="档案柜抽屉">
          <div className={styles.drawer} style={{ "--n": stack.length } as CSSProperties}>
            <div className={styles.well} aria-hidden="true" />
            <div
              className={styles.files}
              role="listbox"
              aria-label="品牌卷夹，上下方向键翻阅，回车抽出"
              aria-orientation="vertical"
              onKeyDown={onDrawerKey}
              onPointerLeave={() => hoverTo(null)}
            >
              {stack.map((item) => {
                if (item.kind === "divider") {
                  return (
                    <div
                      key={item.key}
                      ref={(el) => {
                        itemEls.current[item.depth] = el;
                      }}
                      className={`${styles.item} ${styles.divider}`}
                      style={{ "--d": item.depth } as CSSProperties}
                      data-after={depthAfter(stack, liftedId, item.depth) || undefined}
                      aria-hidden="true"
                    >
                      <span className={styles.dividerTab}>{item.label}</span>
                    </div>
                  );
                }
                const d = item.dossier;
                const lifted = d.id === liftedId;
                const out = d.id === openId;
                const latest = latestCase(d);
                return (
                  <div
                    key={item.key}
                    className={styles.item}
                    style={
                      {
                        "--d": item.depth,
                        "--tint": d.tint,
                        "--tab": d.tabOffset ?? (item.order * 0.37) % 0.8,
                      } as CSSProperties
                    }
                    data-lifted={lifted || undefined}
                    data-after={depthAfter(stack, liftedId, item.depth) || undefined}
                    data-out={out || undefined}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={d.id === selectedId}
                      tabIndex={d.id === selectedId ? 0 : -1}
                      aria-label={`${d.brand}，${d.category}，${d.caseCount ?? d.cases.length} 份案例`}
                      ref={(el) => {
                        itemEls.current[item.depth] = el;
                        if (el) folderEls.current.set(d.id, el);
                        else folderEls.current.delete(d.id);
                      }}
                      className={styles.folder}
                      onPointerDown={(e) => {
                        pointerType.current = e.pointerType;
                        selectedAtPress.current = selectedId;
                      }}
                      onPointerEnter={(e) =>
                        e.pointerType === "mouse" && phase === "idle" && hoverTo(d.id)
                      }
                      onFocus={() => {
                        if (d.id !== selectedId && phase === "idle") setSelectedId(d.id);
                      }}
                      onClick={() => onFolderClick(d.id)}
                    >
                      <FolderFace
                        dossier={d}
                        latestTitle={latest?.title}
                        latestDate={latest?.date}
                      />
                    </button>
                    <span className={styles.ghost} aria-hidden="true">
                      <span>{d.brand} 已取出</span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className={styles.plate} ref={plateRef}>
              <div className={styles.plateLabel}>
                <span className={styles.plateCard}>茶饮品牌档案</span>
              </div>
              <div className={styles.plateNav}>
                <button
                  type="button"
                  className={styles.roundButton}
                  onClick={() => moveSelection(-1, false)}
                  disabled={selIndex <= 0}
                  aria-label="上一份卷夹"
                >
                  ↑
                </button>
                <div className={styles.plateCurrent} aria-live="polite">
                  <strong>{shown?.brand}</strong>
                  <span>
                    {shownIndex + 1} / {folders.length}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.roundButton}
                  onClick={() => moveSelection(1, false)}
                  disabled={selIndex >= folders.length - 1}
                  aria-label="下一份卷夹"
                >
                  ↓
                </button>
              </div>
              <div className={styles.plateActions}>
                <button
                  type="button"
                  className={styles.pullButton}
                  onClick={() => selected && openFolder(selected.id)}
                >
                  抽出卷夹
                </button>
                <p className={styles.keyHint} aria-hidden="true">
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> 翻阅 <kbd>Enter</kbd> 抽出 <kbd>Esc</kbd> 放回
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {openDossier && (
        <div
          className={styles.overlay}
          role="dialog"
          aria-modal="true"
          aria-label={`${openDossier.brand} 卷夹`}
          onKeyDown={trapFocus}
        >
          <div className={styles.veil} onClick={closeFolder} aria-hidden="true" />

          <div
            ref={shellRef}
            className={styles.shell}
            style={
              { "--tint": openDossier.tint, "--tab": openDossier.tabOffset ?? 0.3 } as CSSProperties
            }
          >
            <div ref={shadowRef} className={styles.shellShadow} aria-hidden="true" />
            <div className={styles.tabRow} aria-hidden="true">
              <span className={styles.tab}>
                <b>{openDossier.brand}</b>
                <span>{openDossier.caseCount ?? openDossier.cases.length}</span>
              </span>
            </div>
            <div className={styles.back} aria-hidden="true" />
            <div className={styles.paper}>
              {activeCase ? (
                <CasePaper
                  ref={headingRef}
                  dossier={openDossier}
                  caseIndex={caseIndex}
                  onCaseChange={(i) => {
                    setCaseIndex(i);
                  }}
                  onOpenFullCase={onOpenFullCase}
                  onAnalyze={onAnalyze}
                  onIntake={onIntake}
                  onRetry={onCaseRequest}
                  idPrefix={`${uid}-p`}
                />
              ) : (
                <div className={styles.paperScroll} role="status">
                  <h2>{openDossier.brand}</h2>
                  {openDossier.caseListState === "error" ? (
                    <>
                      案例暂时无法加载。{" "}
                      <button onClick={() => onBrandRequest?.(openDossier.id)}>重试</button>
                    </>
                  ) : openDossier.caseListState === "loading" ? (
                    "正在加载品牌案例…"
                  ) : (
                    "暂无可见案例"
                  )}
                </div>
              )}
            </div>
            <nav className={styles.indexPage} aria-label="卷内目录">
              <CaseIndex
                dossier={openDossier}
                activeIndex={caseIndex}
                onChange={setCaseIndex}
                variant="page"
                idPrefix={`${uid}-i`}
                panelId={`${uid}-p-panel`}
              />
            </nav>
            <div ref={coverRef} className={styles.cover} aria-hidden="true">
              <div className={styles.coverFront}>
                <FolderFace
                  dossier={openDossier}
                  latestTitle={latestCase(openDossier)?.title}
                  latestDate={latestCase(openDossier)?.date}
                  bare
                />
              </div>
              <div className={styles.coverBack} inert>
                <CaseIndex
                  dossier={openDossier}
                  activeIndex={caseIndex}
                  variant="page"
                  decorative
                  idPrefix={`${uid}-c`}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            ref={closeBtnRef}
            className={styles.closeButton}
            onClick={closeFolder}
            aria-label="合上卷夹并返回档案柜"
          >
            <span aria-hidden="true">←</span> 返回档案柜 <kbd aria-hidden="true">Esc</kbd>
          </button>
        </div>
      )}
    </div>
  );
}

const latestCase = (d: Dossier) => [...d.cases].sort((a, b) => b.date.localeCompare(a.date))[0];

/** 位于选中卷夹前方的卷夹整体下压，像手指拨开文件 */
function depthAfter(stack: StackItem[], liftedId: string | null, depth: number) {
  const liftedDepth =
    stack.find((s) => s.kind === "folder" && s.dossier.id === liftedId)?.depth ?? -1;
  return liftedDepth >= 0 && depth > liftedDepth;
}

function FolderFace({
  dossier,
  latestTitle,
  latestDate,
  bare,
}: {
  dossier: Dossier;
  latestTitle?: string;
  latestDate?: string;
  bare?: boolean;
}) {
  const recent = [...dossier.cases].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const [month] = useState(() => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7));
  const monthly = dossier.cases.filter(
    (item) =>
      item.date &&
      item.date.slice(0, 7) <= month &&
      (item.endDate || item.date).slice(0, 7) >= month,
  ).length;
  return (
    <>
      {!bare && (
        <span className={styles.tabRow} aria-hidden="true">
          <span className={styles.tab}>
            <b>{dossier.brand}</b>
            <span>{dossier.caseCount ?? dossier.cases.length}</span>
          </span>
        </span>
      )}
      {!bare && <span className={styles.back} aria-hidden="true" />}
      {!bare && <span className={styles.papers} aria-hidden="true" />}
      <span className={bare ? styles.faceBare : styles.front}>
        <span className={styles.faceBrand}>{dossier.brand}</span>
        <span className={styles.faceMeta}>
          {dossier.category}
          {latestTitle && (
            <>
              <span className={styles.faceSep} aria-hidden="true" />
              最新 {latestDate ? formatDate(latestDate, false) : ""} {latestTitle}
            </>
          )}
        </span>
        <span className={styles.coverRecent}>
          <span className={styles.coverStats}>
            {dossier.caseListState === "ready" || dossier.caseCount === undefined
              ? `本月已收录 ${monthly} 场 · `
              : ""}
            共 {dossier.caseCount ?? dossier.cases.length} 份案卷
          </span>
          {recent.map((item) => (
            <span key={item.id} className={styles.coverRow}>
              <time>{formatDate(item.date, false)}</time>
              <strong>{item.title}</strong>
              <small>{item.activityType}</small>
            </span>
          ))}
          {!recent.length && !dossier.caseCount && <span>尚未收录活动</span>}
        </span>
      </span>
    </>
  );
}

export default ArchiveRoom;
