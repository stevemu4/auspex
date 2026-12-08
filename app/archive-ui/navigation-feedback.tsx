"use client";
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import s from "./navigation-feedback.module.css";
export function routeLabel(path: string) {
  if (path.startsWith("/calendar")) return "竞品日历";
  if (path.startsWith("/compare")) return "对比台";
  if (path.startsWith("/merch")) return "周边策划室";
  if (path.startsWith("/opportunities")) return "机会情报台";
  if (path.startsWith("/uplift")) return "门店增量台";
  if (path.startsWith("/ask")) return "问询";
  if (path.includes("/workbench")) return "分析方案";
  if (path.startsWith("/plans")) return "方案历史";
  if (path.startsWith("/admin")) return "管理后台";
  if (path.startsWith("/account")) return "我的账户";
  if (path.startsWith("/login")) return "登录";
  if (path.startsWith("/c/")) return "活动资料";
  if (path.startsWith("/b/")) return "品牌档案";
  return "档案柜";
}
export function LinkFeedback({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return pending ? (
    <span className={s.navigation} role="status" aria-live="polite">
      <span className={s.spinner} aria-hidden="true" />
      正在打开{label}…<span className={s.track} aria-hidden="true" />
    </span>
  ) : null;
}
export function PageLoading({ label }: { label?: string }) {
  const path = usePathname();
  return (
    <section className={s.loading} aria-busy="true" aria-label="页面加载中">
      <div role="status" aria-live="polite">
        <span className={s.spinner} aria-hidden="true" />
        <h1>正在打开{label || routeLabel(path)}…</h1>
        <p>正在读取资料，请稍候。</p>
      </div>
      <div className={s.skeletons} aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <div key={n}>
            <i />
            <i />
            <i />
          </div>
        ))}
      </div>
    </section>
  );
}
