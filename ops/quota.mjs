import { readTencent } from "./tencent-read.mjs";
import { billingDate } from "./quota-core.mjs";
import { getStore } from "@edgeone/pages-blob";
const e = process.env;
// Dedicated read-only CAM principal; never use an expiring interactive CLI login in Actions.
if (
  !e.TENCENT_SECRET_ID ||
  !e.TENCENT_SECRET_KEY ||
  !(Number(e.AUSPEX_CLOUDBASE_MONTHLY_POINTS) > 0)
) {
  console.error("QUOTA_CREDENTIALS_OR_LIMIT_NOT_CONFIGURED");
  process.exitCode = 1;
} else
  try {
    const circle = await readTencent("DescribeEnvAccountCircle", {
      EnvId: e.AUSPEX_CLOUDBASE_ENV_ID,
    });
    const date = billingDate;
    const data = await readTencent("DescribeCreditsUsageDetail", {
      EnvId: e.AUSPEX_CLOUDBASE_ENV_ID,
      StartDate: date(circle.StartTime),
      EndDate: new Date(Date.now() + 28800000).toISOString().slice(0, 10),
      Modules: [
        "FLEXDB",
        "TDSQL",
        "SCF",
        "AI",
        "EKS",
        "COS",
        "HOSTING",
        "Auth",
        "APIInvocation",
        "HTTPInvocation",
        "VM",
        "Workflow",
        "Other",
        "PostgreSQL",
        "Token",
      ],
      NeedUsageDetails: false,
    });
    if (
      !Array.isArray(data.Usages) ||
      !data.Usages.length ||
      data.Usages.some((x) => !Number.isFinite(x.CreditsValue))
    )
      throw Error("INVALID_QUOTA_RESPONSE");
    const used = data.Usages.reduce((n, x) => n + x.CreditsValue, 0);
    const store = getStore({
      name: "auspex-data",
      projectId: e.EDGEONE_PROJECT_ID,
      token: e.EDGEONE_API_TOKEN,
      consistency: "strong",
    });
    await store.setJSON(
      "operations-v1/quota.json",
      {
        at: new Date().toISOString(),
        used,
        limit: Number(e.AUSPEX_CLOUDBASE_MONTHLY_POINTS),
        periodStart: circle.StartTime,
        periodEnd: circle.EndTime,
        delayed: true,
      },
      { cacheControl: "private, no-store" },
    );
    console.log("QUOTA_SNAPSHOT_UPDATED");
  } catch {
    console.error("QUOTA_CHECK_FAILED");
    process.exitCode = 1;
  }
