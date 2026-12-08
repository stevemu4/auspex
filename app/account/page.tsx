import { AccountSecurityPanel } from "../archive-ui/account-security-panel";
import Link from "next/link";
import { archiveContext } from "../../lib/archive/access";
import { previewEnabled } from "../../lib/archive/store";
import { getWorkbenchHistory } from "../../lib/archive/plan-history";
import { getStoredUsage } from "../platform-storage";
import { AccountAuth } from "../archive-ui/account-auth";
import { SiteHeader } from "../archive-ui/site-chrome";
import s from "../archive-ui/account.module.css";
import { ProfilePanel } from "./profile-panel";
import { loadProfile } from "../../lib/account/profile";
import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
export const dynamic = "force-dynamic";
export const metadata = { title: "AUSPEX · 我的账户" };
function usageDate() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export default async function AccountPage() {
  const ctx = await archiveContext().catch((e) => {
    if (e.message === "UNAUTHORIZED") return null;
    throw e;
  });
  if (!ctx) return <AccountAuth />;
  const preview = previewEnabled();
  const profile = await loadProfile(ctx.store, ctx.user.id);
  const viewer = {
    ...ctx.user,
    displayName: profile.nickname || ctx.user.displayName,
    isAdmin: ctx.admin,
    canEditArchive: ctx.canEdit,
    privateRooms: ownsPrivateRooms(ctx.user),
  };
  const day = usageDate();
  const [cases, plans, usage] = await Promise.all([
    ctx.repo.list().catch(() => null),
    getWorkbenchHistory(ctx.user.id).catch(() => null),
    preview
      ? Promise.resolve(null)
      : getStoredUsage(ctx.user.id, day)
          .then((value) => value?.requestCount ?? 0)
          .catch(() => null),
  ]);
  return (
    <div className={s.page}>
      <SiteHeader viewer={viewer} preview={preview} />
      <main className={s.shell}>
        <header className={s.hero}>
          <div className={s.largeAvatar} aria-hidden="true">
            {profile.avatar ? (
              <img width="60" height="60" src={profile.avatar} alt="" />
            ) : (
              viewer.displayName.slice(0, 1).toUpperCase()
            )}
          </div>
          <div>
            <p className={s.eyebrow}>MY AUSPEX</p>
            <h1>我的账户</h1>
            <p>{preview ? "本地演示账号" : `你好，${viewer.displayName}`}</p>
          </div>
        </header>
        {preview && (
          <p className={s.notice}>
            当前为本机演示身份。这里展示本地演示库，不连接真实用户、云端余额或账号配额。
          </p>
        )}
        <div className={s.grid}>
          <section className={s.card}>
            <h2>账户资料</h2>
            <dl>
              <div>
                <dt>名称</dt>
                <dd>{viewer.displayName}</dd>
              </div>
              <div>
                <dt>邮箱</dt>
                <dd>{preview ? "演示账号 · 未绑定真实邮箱" : viewer.email}</dd>
              </div>
              <div>
                <dt>身份</dt>
                <dd>
                  <span className={s.badge}>
                    {preview
                      ? "管理员预览"
                      : viewer.isAdmin
                        ? "管理员"
                        : viewer.canEditArchive
                          ? "授权编辑者"
                          : "只读阅览者"}
                  </span>
                </dd>
              </div>
              <div>
                <dt>保存位置</dt>
                <dd>{preview ? "本机演示库" : "当前账号的私人空间"}</dd>
              </div>
            </dl>
            <p className={s.hint}>
              档案柜、阅读、分析与历史共用同一个账号。案例库供所有已登录用户阅览；分析方案与历史始终按账号独立保存。
            </p>
          </section>
          <section className={s.card}>
            <h2>我的研究空间</h2>
            <div className={s.stats}>
              <div>
                <strong>{cases?.length ?? "—"}</strong>
                <span>可阅览案例</span>
              </div>
              <div>
                <strong>{plans?.length ?? "—"}</strong>
                <span>方案历史</span>
              </div>
              <div>
                <strong>{preview ? "—" : (usage ?? "—")}</strong>
                <span>今日模型用量</span>
              </div>
            </div>
            <div className={s.links}>
              <Link href="/">
                打开档案柜 <span>↗</span>
              </Link>
              <Link href="/plans">
                查看方案历史 <span>↗</span>
              </Link>
              <Link href="/workbench">
                开始一份分析 <span>↗</span>
              </Link>
              {viewer.isAdmin && (
                <Link href="/admin">
                  进入管理后台 <span>↗</span>
                </Link>
              )}
            </div>
            <p className={s.hint}>
              方案按账号保留，达到容量上限时会提示导出，不会按条数删除旧历史。
              {!cases || !plans ? " 部分统计暂不可用，请稍后刷新。" : ""}
            </p>
          </section>
        </div>
        <ProfilePanel initial={profile} />
        {!preview && <AccountSecurityPanel />}
      </main>
    </div>
  );
}
