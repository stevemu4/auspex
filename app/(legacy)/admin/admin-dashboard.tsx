import { AccountSecurityPanel } from "../../archive-ui/account-security-panel";
import { OpsAlerts } from "../../archive-ui/ops-alerts";
import { StorageRefresh } from "../../archive-ui/storage-refresh";
import { InvitePanel } from "../../archive-ui/invite-panel";
import { ArchiveAccessPanel } from "../../archive-ui/archive-access-panel";
import Link from "next/link";
import { ModelConsumptionCard } from "../../model-consumption-card";
import { BLOB_CAPACITY_BYTES, formatStorageBytes, storageUsageState } from "../../storage-usage";
import styles from "./admin.module.css";
import { SiteHeader } from "../../archive-ui/site-chrome";

import type { getStoredStorageUsageSnapshot } from "../../platform-storage";
import type { StoredProviderUsage } from "../../../shared/provider-metering";
import { AdminTabs } from "./admin-tabs";
import { AccountUsageView, type AccountUsagePreview } from "./account-usage-view";
import { UsageOverview } from "./usage-overview";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

export type AdminRow = {
  id: string;
  email: string;
  createdAt: string;
  failedLoginCount: number;
  disabled?: boolean;
  version?: number;
  admin?: boolean;
  planCount: number;
  requestCount: number;
};

export type AdminDashboardProps = {
  viewer: { id: string; email: string; displayName: string };
  usageDate: string;
  limit: number;
  rows: AdminRow[];
  storageUsage: Awaited<ReturnType<typeof getStoredStorageUsageSnapshot>>;
  providerUsage: StoredProviderUsage | null;
  series: {
    date: string;
    usage: StoredProviderUsage["deepseek"] | null;
  }[];
  budget: number | null;
  gateEnabled: boolean;
  model: string;
  preview?: boolean;
  accountUsagePreview?: AccountUsagePreview;
};

export function AdminDashboard({
  viewer,
  usageDate,
  limit,
  rows,
  storageUsage,
  providerUsage,
  series,
  budget,
  gateEnabled,
  model,
  preview = false,
  accountUsagePreview,
}: AdminDashboardProps) {
  const planCount = rows.reduce((sum, row) => sum + row.planCount, 0);
  const requestCount = rows.reduce((sum, row) => sum + row.requestCount, 0);
  const enabledCount = rows.filter((r) => !r.disabled).length;
  const disabledCount = rows.length - enabledCount;
  const usedBytes = storageUsage?.usedBytes || 0;
  const capacityBytes = storageUsage?.capacityBytes || BLOB_CAPACITY_BYTES;
  const storageRatio = Math.min(usedBytes / capacityBytes, 1);
  const storagePct = Math.round(storageRatio * 100);
  const storageState = storageUsage ? storageUsageState(usedBytes, capacityBytes) : "unavailable";

  return (
    <main className={styles.page}>
      <SiteHeader viewer={{ ...viewer, isAdmin: true }} preview={preview} />
      <div className={styles.shell}>
        <header className={styles.hero}>
          <div className={styles.heroLeft}>
            <span className={styles.brandMark} aria-hidden="true">
              A
            </span>
            <div className={styles.heroTitle}>
              <div className={styles.crumbRow}>
                <span className={styles.crumbMuted}>AUSPEX</span>
                <span className={styles.crumbSep}>/</span>
                <h1>管理台</h1>
                <span className={`${styles.pill} ${styles.pillAccent}`}>
                  <i className={styles.dot} />
                  管理员访问
                </span>
              </div>
              <p>查看 AI 消耗与预算，管理账号权限与情报运行。</p>
            </div>
          </div>
          <div className={styles.topActions}>
            <span className={styles.dateBadge}>{usageDate} · 北京时间</span>
            <Link className={`${styles.secondaryAction} ${styles.primaryAction}`} href="/">
              ← 返回案例库
            </Link>
          </div>
        </header>

        {preview && (
          <p className={styles.previewNotice}>
            本地设计预览 · 以下用量与账号为演示数据，不代表生产状态。
          </p>
        )}

        <AdminTabs
          usage={
            <>
              <div className={styles.viewHeading}>
                <div>
                  <p className={styles.eyebrow}>MODEL OPERATIONS</p>
                  <h2>AI 费用与用量</h2>
                </div>
              </div>
              <UsageOverview
                usage={providerUsage?.deepseek ?? null}
                series={series}
                budget={budget}
                gateEnabled={gateEnabled}
                date={usageDate}
              />
              <section
                className={styles.providerPanel}
                id="model-usage"
                aria-labelledby="provider-usage-title"
              >
                <header>
                  <div>
                    <p className={styles.eyebrow}>MODEL CONSUMPTION</p>
                    <h2 id="provider-usage-title">模型消耗</h2>
                  </div>
                  <Link className={styles.textLink} href="/admin/collection?section=settings">
                    查看每日费用上限 ↗
                  </Link>
                </header>

                <div className={styles.providerGrid}>
                  <ModelConsumptionCard usage={providerUsage?.deepseek ?? null} model={model} />
                </div>

                <footer>金额按本站已记录请求估算，实际扣费以供应商账单为准。</footer>
              </section>
            </>
          }
          accounts={
            <>
              <div className={styles.viewHeading}>
                <div>
                  <p className={styles.eyebrow}>WORKSPACE ACCESS</p>
                  <h2>账号与使用情况</h2>
                </div>
                <span className={styles.asOf}>{usageDate} · 北京时间</span>
              </div>
              <section className={styles.metrics} aria-label="账号指标">
                <article>
                  <span className={styles.metricTop}>
                    <span>注册账号</span>
                    <span className={`${styles.pill} ${styles.pillGood}`}>
                      <i className={styles.dot} />
                      可登录 {enabledCount}
                    </span>
                  </span>
                  <strong>{rows.length}</strong>
                  <small>已停用 {disabledCount} 人</small>
                </article>
                <article>
                  <span className={styles.metricTop}>
                    <span>当前保留方案</span>
                  </span>
                  <strong>{planCount}</strong>
                  <small>各账号保留的方案合计</small>
                </article>
                <article>
                  <span className={styles.metricTop}>
                    <span>今日方案调用</span>
                  </span>
                  <strong>{requestCount}</strong>
                  <small>每账号每日上限 {limit} 次</small>
                </article>
                <article className={styles.storageMetric} data-state={storageState}>
                  <span className={styles.metricTop}>
                    <span>云端存储</span>
                    <span className={styles.storageAction}>
                      <StorageRefresh />
                    </span>
                  </span>
                  <div className={styles.storageRow}>
                    <strong>
                      {storageUsage ? formatStorageBytes(storageUsage.usedBytes) : "暂不可用"}
                    </strong>
                    {storageUsage && <span className={styles.storagePct}>{storagePct}%</span>}
                  </div>
                  <span className={styles.storageTrack} aria-hidden="true">
                    <i style={{ transform: `scaleX(${storageRatio})` }} />
                  </span>
                  <small>
                    {storageUsage
                      ? `上限 ${formatStorageBytes(capacityBytes)} · ${formatDate(storageUsage.calculatedAt)} 更新${
                          storageUsage.unavailableCount
                            ? ` · ${storageUsage.unavailableCount} 个待统计`
                            : ""
                        }`
                      : "尚无容量统计"}
                  </small>
                </article>
              </section>

              <AccountUsageView rows={rows} limit={limit} previewData={accountUsagePreview} />
              {preview ? (
                <p className={styles.previewNotice}>账号安全操作仅在正式后台可用。</p>
              ) : (
                <AccountSecurityPanel admin />
              )}
            </>
          }
          access={
            <section className={styles.accessSection} id="access" aria-labelledby="access-title">
              <header className={styles.accessHeading}>
                <div>
                  <p className={styles.eyebrow}>ACCESS & INVITES</p>
                  <h2 id="access-title">权限与邀请</h2>
                </div>
                <span className={`${styles.pill} ${styles.pillGood}`}>
                  <i className={styles.dot} />
                  登录保护启用中
                </span>
              </header>
              <details className={styles.disclosure}>
                <summary>
                  <span>
                    <strong>案例库共享与编辑权限</strong>
                    <small>管理共享范围及可编辑账号</small>
                  </span>
                  <span className={styles.expandLabel} aria-hidden="true" />
                </summary>
                <ArchiveAccessPanel />
              </details>
              <details className={styles.disclosure}>
                <summary>
                  <span>
                    <strong>邀请码注册</strong>
                    <small>为指定邮箱生成或撤销邀请码</small>
                  </span>
                  <span className={styles.expandLabel} aria-hidden="true" />
                </summary>
                <InvitePanel />
              </details>
              <p className={styles.privacyNote}>
                普通用户只读共享案例，私人方案仅本人可见。登录保护持续启用。
              </p>
            </section>
          }
          operations={
            <>
              <div className={styles.viewHeading}>
                <div>
                  <p className={styles.eyebrow}>CONTENT OPERATIONS</p>
                  <h2>情报与运行</h2>
                </div>
              </div>
              <div className={styles.shortcuts}>
                <Link href="/admin/collection">
                  <span className={styles.shortcutIcon} aria-hidden="true">
                    ↗
                  </span>
                  <div>
                    <strong>每日情报与自动采集</strong>
                    <p>查看处理进度、补证线索与待判断事项</p>
                  </div>
                  <span className={styles.shortcutArrow} aria-hidden="true">
                    →
                  </span>
                </Link>
                <Link href="/admin/import">
                  <span
                    className={`${styles.shortcutIcon} ${styles.shortcutIconGood}`}
                    aria-hidden="true"
                  >
                    ＋
                  </span>
                  <div>
                    <strong>案例批量入柜</strong>
                    <p>导入已有活动资料，补充品牌档案</p>
                  </div>
                  <span className={styles.shortcutArrow} aria-hidden="true">
                    →
                  </span>
                </Link>
              </div>

              {preview ? (
                <section className={styles.panel}>
                  <h3>运行提醒</h3>
                  <p className={styles.budgetNote}>
                    预览不读取线上告警。正式后台继续显示实时运行状态与处理入口。
                  </p>
                </section>
              ) : (
                <OpsAlerts />
              )}
            </>
          }
        />
      </div>
    </main>
  );
}
