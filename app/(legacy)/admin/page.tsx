import { readAccountSecurity } from "../../../shared/account-security";
import { atomicBlobStore } from "../../../shared/atomic-blob-store";
import { AdminDashboard } from "./admin-dashboard";
import { readSpendSettings, spendEnabled } from "../../../shared/spend-budget";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isAdminEmail } from "../../admin-auth";
import { getCurrentUser } from "../../app-auth";
import { getStoredProviderUsage } from "../../../shared/provider-metering";
import {
  getStoredHistory,
  getStoredStorageUsageSnapshot,
  getStoredUsage,
  listStoredUsers,
} from "../../platform-storage";
import { AdminPreview } from "../../archive-ui/admin-preview";
import { previewEnabled } from "../../../lib/archive/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AUSPEX · Admin",
  description: "AUSPEX 账号与使用概览。",
};

function shanghaiUsageDate() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function dailyLimit() {
  const configured = Number(process.env.RBB_DAILY_LIMIT || 20);
  return Number.isFinite(configured) ? Math.min(Math.max(Math.floor(configured), 1), 1000) : 20;
}

export default async function AdminPage() {
  if (previewEnabled()) return <AdminPreview date={shanghaiUsageDate()} />;
  const viewer = await getCurrentUser();
  if (!viewer) redirect("/");
  if (!(await isAdminEmail(viewer.email))) notFound();

  const usageDate = shanghaiUsageDate();
  const limit = dailyLimit();
  const [users, storageUsage, providerUsage, settings, historyUsage] = await Promise.all([
    listStoredUsers(),
    getStoredStorageUsageSnapshot().catch(() => null),
    getStoredProviderUsage(usageDate).catch(() => null),
    readSpendSettings().catch(() => null),
    Promise.all(
      Array.from({ length: 6 }, (_, i) => {
        const date = new Date(Date.parse(usageDate + "T00:00:00Z") - (6 - i) * 86400000)
          .toISOString()
          .slice(0, 10);
        return getStoredProviderUsage(date)
          .then((data) => ({ date, usage: data.deepseek }))
          .catch(() => ({ date, usage: null }));
      }),
    ),
  ]);
  const rows = await Promise.all(
    users.map(async (user) => {
      const [history, usage, security, admin] = await Promise.all([
        getStoredHistory(user.id),
        getStoredUsage(user.id, usageDate),
        readAccountSecurity(atomicBlobStore(), user.id),
        isAdminEmail(user.email),
      ]);
      return {
        id: user.id,
        disabled: security.disabled === true,
        version: security.version,
        admin,
        email: user.email,
        createdAt: user.createdAt,
        failedLoginCount: user.failedLoginCount,
        planCount: history.length,
        requestCount: usage?.requestCount || 0,
      };
    }),
  );

  return (
    <AdminDashboard
      viewer={viewer}
      usageDate={usageDate}
      limit={limit}
      rows={rows}
      storageUsage={storageUsage}
      providerUsage={providerUsage}
      series={[...historyUsage, { date: usageDate, usage: providerUsage?.deepseek ?? null }]}
      budget={settings?.dailySpendCapCny ?? null}
      gateEnabled={spendEnabled()}
      model={process.env.RBB_MODEL?.trim() || "deepseek-v4-pro"}
    />
  );
}
