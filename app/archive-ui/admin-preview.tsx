import { notFound } from "next/navigation";
import { archiveContext } from "../../lib/archive/access";
import { previewEnabled } from "../../lib/archive/store";
import { AdminDashboard } from "../(legacy)/admin/admin-dashboard";
import { emptyAccountUsage } from "../../shared/account-usage";
import type { AccountUsagePreview } from "../(legacy)/admin/account-usage-view";
import { emptyProviderUsage } from "../../shared/provider-metering";

/** Development-only fixtures. Never queries real accounts, ledgers or provider balances. */
export async function AdminPreview({ date }: { date: string }) {
  if (!previewEnabled()) notFound();
  const ctx = await archiveContext();
  if (!ctx.admin) notFound();
  const series = [0.12, 0.38, 0.24, 1.46, 2.68, 3.12, 1.82].map((cost, i) => {
    const day = new Date(Date.parse(date + "T00:00:00Z") - (6 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    const usage = emptyProviderUsage(day).deepseek;
    return {
      date: day,
      usage: {
        ...usage,
        requests: 18 + i * 7,
        costedRequests: 18 + i * 7,
        toolRequests: 8 + i * 2,
        promptTokens: 84252 + i * 15900,
        completionTokens: 19350 + i * 3100,
        totalTokens: 103602 + i * 19000,
        minNanoCny: cost * 1e9,
        maxNanoCny: cost * 1e9,
        unpricedNanoCny: 0,
      },
    };
  });
  const providerUsage = { ...emptyProviderUsage(date), deepseek: series[6].usage };
  const rows = ["editor@example.invalid", "member@example.invalid", "owner@example.invalid"].map(
    (email, i) => ({
      id: `demo-${i}`,
      admin: i === 2,
      disabled: i === 1,
      version: 0,
      email,
      createdAt: "2026-11-01T08:00:00Z",
      failedLoginCount: 0,
      planCount: 8 + i * 3,
      requestCount: 2 + i,
    }),
  );
  const accountUsagePreview: AccountUsagePreview = {
    days: 7,
    from: series[0].date,
    to: date,
    updatedAt: date + "T09:00:00+08:00",
    accountId: null,
    page: 1,
    hasNext: false,
    events: [],
    accounts: Object.fromEntries(
      rows.map((row, i) => [
        row.id,
        {
          ...emptyAccountUsage(),
          requests: 4 + i * 3,
          measured: 4 + i * 3,
          priced: 4 + i * 3,
          input: (4 + i * 3) * 6500,
          output: (4 + i * 3) * 1200,
          tokens: (4 + i * 3) * 7700,
          minNanoCny: (4 + i * 3) * 10000000,
          maxNanoCny: (4 + i * 3) * 10000000,
        },
      ]),
    ),
    system: {
      ...emptyAccountUsage(),
      requests: 39,
      priced: 39,
      minNanoCny: 1610000000,
      maxNanoCny: 1610000000,
    },
    unattributed: emptyAccountUsage(),
    eventsByAccount: Object.fromEntries(
      rows.map((row, i) => [
        row.id,
        Array.from({ length: 4 + i * 3 }, (_, j) => ({
          at: Date.parse(date + "T09:00:00+08:00") - j * 60000,
          operation: j % 2 ? "calendar-insights" : "brief",
          model: "deepseek-v4-pro",
          outcome: "ok",
          input: 6500,
          output: 1200,
          minNanoCny: 10000000,
          maxNanoCny: 10000000,
          reservedNanoCny: 0,
        })),
      ]),
    ),
  };
  return (
    <AdminDashboard
      viewer={ctx.user}
      usageDate={date}
      limit={20}
      rows={rows}
      storageUsage={null}
      providerUsage={providerUsage}
      series={series}
      budget={20}
      gateEnabled
      model="deepseek-v4-pro"
      preview
      accountUsagePreview={accountUsagePreview}
    />
  );
}
