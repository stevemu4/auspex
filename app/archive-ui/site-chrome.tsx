"use client";
import { cabinetHistoryAvailable } from "./cabinet-history";
import { LinkFeedback } from "./navigation-feedback";
import { LayoutGrid, X, ArrowUpRight, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import s from "./site-chrome.module.css";

const brandBoardPath = "/admin/collection/brands";

export interface SiteViewer {
  displayName: string;
  email?: string;
  isAdmin: boolean;
  canEditArchive?: boolean;
  privateRooms?: boolean;
}
export function SiteHeader({
  viewer,
  preview = false,
  onIngest,
  compareCount = 0,
}: {
  viewer?: SiteViewer;
  preview?: boolean;
  onIngest?: () => void;
  compareCount?: number;
}) {
  const identity = viewer?.email ?? viewer?.displayName;
  const [profile, setProfile] = useState<{
    identity: string;
    privateRooms: boolean;
    nickname: string;
    avatar: string;
  } | null>(null);
  useEffect(() => {
    if (!identity) return;
    const c = new AbortController();
    let seq = 0;
    const load = () => {
      const ticket = ++seq;
      void fetch("/api/account/profile", { signal: c.signal, cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) return;
          const d = await r.json();
          if (ticket === seq && !c.signal.aborted)
            setProfile({
              identity,
              nickname: d.nickname,
              avatar: d.avatar,
              privateRooms: d.privateRooms === true,
            });
        })
        .catch(() => {});
    };
    if (viewer?.privateRooms === undefined) load();
    window.addEventListener("auspex-profile-updated", load);
    return () => {
      c.abort();
      window.removeEventListener("auspex-profile-updated", load);
    };
  }, [identity, viewer?.privateRooms]);
  const currentProfile = profile?.identity === identity ? profile : null;
  const name = currentProfile?.nickname || viewer?.displayName || "";
  const path = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const quick = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (quick.current?.open) quick.current.close();
        else {
          quick.current?.showModal();
          quick.current?.querySelector("input")?.focus();
        }
        return;
      }
      if (
        e.key !== "/" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector("dialog[open],[aria-modal=true]")
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.closest("input,textarea,select,[role=textbox]"))
      )
        return;
      e.preventDefault();
      const input = document.querySelector<HTMLInputElement>("#archive-search");
      if (input) {
        input.focus();
        return;
      }
      quick.current?.showModal();
      quick.current?.querySelector("input")?.focus();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const inBrandBoard = path === brandBoardPath || path.startsWith(brandBoardPath + "/");
  const active = path.includes("/workbench")
    ? "/workbench"
    : path.startsWith("/c/") && search.get("from") === "calendar"
      ? "/calendar"
      : path.startsWith("/c/") || path.startsWith("/b/")
        ? "/"
        : path.startsWith("/merch/packaging")
          ? "/merch/packaging"
          : path.startsWith("/merch")
            ? "/merch"
            : path.startsWith("/opportunities")
              ? "/opportunities"
              : path.startsWith("/uplift")
                ? "/uplift"
                : inBrandBoard
                  ? brandBoardPath
                  : path;
  const menu = useRef<HTMLDetailsElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [error, setError] = useState("");
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const sync = () => {
      setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    };
    const tab = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (tab && el.scrollWidth > el.clientWidth) {
      const offset = tab.getBoundingClientRect().left - el.getBoundingClientRect().left;
      if (offset < 0 || offset + tab.offsetWidth > el.clientWidth - 24)
        el.scrollLeft += offset - (el.clientWidth - tab.offsetWidth) / 2;
    }
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      el.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [active, compareCount, viewer?.isAdmin, viewer?.privateRooms, currentProfile?.privateRooms]);

  const closeMenu = () => {
    if (menu.current) menu.current.open = false;
    setConfirmLogout(false);
  };
  async function logout() {
    if (busy || preview) return;
    if (!confirmLogout) {
      setConfirmLogout(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/auth/logout", { method: "POST" });
      if (!r.ok) throw new Error("退出失败，请重试。");
      try {
        sessionStorage.removeItem("auspex-last-report");
        for (const k of Object.keys(localStorage))
          if (k.startsWith("auspex-packaging-board-v2:")) localStorage.removeItem(k);
      } catch {}
      router.push("/login");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const navItems: [string, string, number?][] = [
    ["/", "档案柜"],
    ["/ask", "智能研究"],
    ["/calendar", "竞品日历"],
    ["/compare", "对比台", compareCount || undefined],
    ["/merch/packaging", "包材图鉴"],
    ["/merch", "周边策划室"],
    [brandBoardPath, "官号看板"],
    ["/opportunities", "机会情报"],
    ["/uplift", "门店增量"],
    ["/workbench", "分析方案"],
    ["/plans", "方案历史"],
  ];
  const hasPrivateRooms = Boolean(viewer?.privateRooms || currentProfile?.privateRooms);
  const visible = navItems
    .filter(([href]) => href !== brandBoardPath || viewer?.isAdmin)
    .filter(
      ([href]) =>
        !["/merch", "/merch/packaging", "/opportunities", "/uplift"].includes(href) ||
        hasPrivateRooms,
    );
  const modules = useRef<HTMLDialogElement>(null);
  return (
    <>
      <dialog className={s.quick} ref={quick} aria-label="全局命令与智能研究">
        <form action="/ask" method="get">
          <label htmlFor="quick-archive">
            <Sparkles size={14} style={{ display: "inline", marginRight: 6 }} />
            全局研究与快速跳转
          </label>
          <button type="button" onClick={() => quick.current?.close()} aria-label="关闭命令面板">
            关闭
          </button>
          <input
            id="quick-archive"
            name="q"
            maxLength={200}
            placeholder="搜全库案卷原话、品牌动作、IP、或直接向 AUSPEX 提问…"
            required
          />
          <button type="submit">研究检索</button>
          <small>支持 ⌘K 或 / 随时呼出 · 按 Esc 关闭</small>
        </form>
        <div className={s.quickLinks}>
          {visible.slice(0, 6).map(([href, label]) => (
            <Link key={href} href={href} prefetch={false} onClick={() => quick.current?.close()}>
              {label} <ArrowUpRight size={13} />
            </Link>
          ))}
          {process.env.NODE_ENV === "development" && (
            <Link href="/design-lab" prefetch={false} onClick={() => quick.current?.close()}>
              视觉方向实验室 <ArrowUpRight size={13} />
            </Link>
          )}
        </div>
      </dialog>
      <header className={s.header + " " + s.roomHeader}>
        <Link className={s.brand} href="/">
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="2" y="2" width="20" height="20" rx="2" />
            <path d="M12 2V22 M2 12H22" />
            <circle cx="7" cy="7" r="2.1" stroke="none" fill="var(--ui-accent)" />
          </svg>{" "}
          AUSPEX
        </Link>
        <div className={s.navWrap} data-overflow={canScrollRight || undefined}>
          <nav ref={navRef} className={s.nav} aria-label="主导航">
            {visible.map(([href, label, badge]) => (
              <Link
                key={href}
                href={href}
                title={href === "/ask" ? "按 / 快速检索案卷" : undefined}
                aria-keyshortcuts={href === "/ask" ? "/" : undefined}
                prefetch={false}
                onNavigate={
                  path === "/compare" && href === "/"
                    ? (event) => {
                        if (cabinetHistoryAvailable()) {
                          event.preventDefault();
                          router.back();
                        }
                      }
                    : undefined
                }
                aria-current={active === href ? "page" : undefined}
              >
                {label}
                {href === "/ask" && (
                  <kbd className={s.key} aria-hidden="true">
                    /
                  </kbd>
                )}
                {badge !== undefined && (
                  <span key={badge} className={s.badge} aria-label={`已选 ${badge} 份`}>
                    {badge}
                  </span>
                )}
                <LinkFeedback label={label} />
              </Link>
            ))}
          </nav>
          {canScrollRight && (
            <span className={s.navHint} aria-hidden="true">
              ›
            </span>
          )}
        </div>
        <div className={s.headerActions}>
          <button
            className={s.cmdTrigger}
            type="button"
            aria-label="打开命令与研究面板"
            title="全局研究与跳转 (⌘K 或 /)"
            onClick={() => {
              quick.current?.showModal();
              quick.current?.querySelector("input")?.focus();
            }}
          >
            <Search size={14} />
            <kbd>⌘K</kbd>
          </button>
          <button
            className={s.modules}
            aria-label="全部模块"
            title="全部模块"
            onClick={() => modules.current?.showModal()}
          >
            <LayoutGrid size={18} />
          </button>
          <dialog className={s.directory} ref={modules} aria-label="全部模块">
            <div>
              <strong>全部模块</strong>
              <button onClick={() => modules.current?.close()} aria-label="关闭模块列表">
                <X size={18} />
              </button>
            </div>
            <nav>
              {visible.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={active === href ? "page" : undefined}
                  prefetch={false}
                  onClick={() => modules.current?.close()}
                >
                  {label}
                  <ArrowUpRight size={15} />
                </Link>
              ))}
              {process.env.NODE_ENV === "development" && (
                <Link href="/design-lab" prefetch={false} onClick={() => modules.current?.close()}>
                  视觉方向实验室
                  <ArrowUpRight size={15} />
                </Link>
              )}
            </nav>
          </dialog>
          {(viewer?.canEditArchive ?? viewer?.isAdmin) &&
            (onIngest ? (
              <button className={s.ingest} type="button" onClick={onIngest} title="投料 (快捷键 N)">
                ＋ 投料
              </button>
            ) : (
              <Link className={s.ingest} href="/?ingest=1" title="投料">
                ＋ 投料
              </Link>
            ))}
          {viewer ? (
            <details ref={menu} className={s.accountMenu}>
              <summary className={s.accountTrigger} aria-label={`账户菜单：${name}`}>
                <span className={s.avatar} aria-hidden="true">
                  {currentProfile?.avatar ? (
                    <img
                      src={currentProfile.avatar}
                      alt=""
                      width="28"
                      height="28"
                      style={{ borderRadius: "50%" }}
                    />
                  ) : (
                    name.slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className={s.accountName}>{name}</span>
                <span className={s.chevron} aria-hidden="true">
                  ⌄
                </span>
              </summary>
              <div className={s.accountPanel}>
                <div className={s.accountIdentity}>
                  <strong>{name}</strong>
                  <span>{preview ? "本地演示身份" : viewer.email}</span>
                  <small>
                    {preview
                      ? "管理员预览"
                      : viewer.isAdmin
                        ? "管理员"
                        : viewer.canEditArchive
                          ? "授权编辑者"
                          : "只读阅览者"}
                  </small>
                </div>
                <Link onClick={closeMenu} href="/account">
                  我的账户 <span>↗</span>
                </Link>
                {preview ? (
                  <p className={s.previewAccountNote}>
                    当前是本机演示身份，未登录真实账号。
                    <Link onClick={closeMenu} href="/login">
                      查看登录页
                    </Link>
                  </p>
                ) : (
                  <button className={s.logout} type="button" onClick={logout} disabled={busy}>
                    {busy ? "正在退出…" : confirmLogout ? "再次点击确认退出" : "退出登录"}
                  </button>
                )}
                {error && (
                  <p role="alert" className={s.accountError}>
                    {error}
                  </p>
                )}
              </div>
            </details>
          ) : (
            <Link className={s.accountLogin} href="/login">
              登录 / 注册
            </Link>
          )}
          {viewer?.isAdmin && (
            <Link
              className={s.adminEntry}
              href="/admin"
              prefetch={false}
              aria-current={path.startsWith("/admin") && !inBrandBoard ? "page" : undefined}
            >
              管理后台
              <LinkFeedback label="管理后台" />
            </Link>
          )}
        </div>
      </header>
      {preview && (
        <div className={s.preview + " " + s.previewRoom}>
          初版蓝 · 研究版预览 · 演示数据，与正式站隔离
        </div>
      )}
    </>
  );
}
