"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import s from "./admin.module.css";

const tabs = [
  { id: "usage", label: "AI 费用", icon: "activity" },
  { id: "accounts", label: "账号管理", icon: "users" },
  { id: "access", label: "权限与邀请", icon: "shield" },
  { id: "operations", label: "情报与运行", icon: "grid" },
] as const;

type TabId = (typeof tabs)[number]["id"];
const validTabs = new Set<string>(tabs.map((t) => t.id));

export function AdminIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    activity: <path d="M2 12h4l3-8 5 16 3-8h5" />,
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5" />
      </>
    ),
    shield: (
      <>
        <path d="m12 3 8 4v6c0 5-8 8-8 8s-8-3-8-8V7Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    refresh: (
      <path d="M20 7V3m0 4h-4M4 17v4m0-4h4M4 10a8 8 0 0 1 14-5l2 2M20 14a8 8 0 0 1-14 5l-2-2" />
    ),
    coins: (
      <>
        <circle cx="9" cy="14" r="6" />
        <path d="M14 16a6 6 0 1 0-6-8m1 3v6m7-13v6" />
      </>
    ),
    input: <path d="m5 5 14 14M9 19h10V9" />,
    output: <path d="M5 19 19 5M9 5h10v10" />,
    wallet: (
      <>
        <path d="M20 8V4H4a2 2 0 0 0-2 2v14h20V8H4a2 2 0 0 1 0-4" />
        <path d="M22 12h-6v4h6" />
      </>
    ),
    more: (
      <>
        <circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" />
      </>
    ),
    check: <path d="M20 6 9 17l-5-5" />,
  };
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function AdminTabs(props: Record<TabId, ReactNode>) {
  const [active, setActive] = useState<TabId>("usage");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const param = new URLSearchParams(window.location.search).get("tab");
      const mapped = param === "ops" ? "operations" : param;
      if (mapped && validTabs.has(mapped)) setActive(mapped as TabId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function selectTab(next: TabId) {
    setActive(next);
    const url = new URL(window.location.href);
    if (next === "usage") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  return (
    <>
      <div className={s.navigation}>
        <nav aria-label="管理台导航">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active === tab.id}
              aria-controls="admin-view"
              onClick={() => selectTab(tab.id)}
            >
              <AdminIcon name={tab.icon} />
              {tab.label}
            </button>
          ))}
        </nav>
        <button
          type="button"
          className={s.secondaryAction}
          disabled={pending}
          onClick={() =>
            startTransition(() => {
              router.refresh();
            })
          }
        >
          <AdminIcon name="refresh" />
          {pending ? "刷新中…" : "刷新数据"}
        </button>
      </div>
      <div id="admin-view" aria-busy={pending}>
        {props[active]}
      </div>
    </>
  );
}
