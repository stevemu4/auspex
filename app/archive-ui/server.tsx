import { ownsPrivateRooms } from "../../lib/archive/private-rooms";
import { activityDate, activityTimeKey } from "../../lib/archive/activity-view";
import { visionConfigured } from "../../lib/archive/model";
import { archiveIndex } from "../../lib/archive/index-data";
import { visiblePlanLinks } from "../../lib/archive/sharing";
import { archiveContext } from "../../lib/archive/access";
import { previewEnabled } from "../../lib/archive/store";
import { ArchiveApp, ArchiveLogin } from "./archive-app";
import { cache } from "react";
export const archivePageContext = cache(() =>
  archiveContext().catch((e) => {
    if ((e as Error).message === "UNAUTHORIZED") return null;
    throw e;
  }),
);
export function ArchiveServer(props: { params?: Promise<{ caseId?: string }> }) {
  return <ArchivePage {...props} />;
}
export function ComparisonServer() {
  return <ArchivePage comparison />;
}
async function ArchivePage({
  params,
  comparison = false,
}: {
  params?: Promise<{ caseId?: string }>;
  comparison?: boolean;
}) {
  const context = await archivePageContext();
  if (!context) return <ArchiveLogin />;
  const id = (await params)?.caseId;
  const load = async () => {
    const flags = { vision: visionConfigured(), model: !previewEnabled() && !!process.env.RBB_KEY };
    if (comparison)
      return {
        initialIndex: { ...(await context.repo.comparisonData()), ...flags },
        record: null,
        error: "",
      };
    if (id) {
      const [record, preferences] = await Promise.all([
        context.repo.readableCase(id),
        context.repo.casePreferences(),
      ]);
      const rows = record ? await context.repo.brandCases(record.brandId) : [];
      const related = rows
        .sort((a, b) => activityTimeKey(b).localeCompare(activityTimeKey(a)))
        .map((c) => ({
          id: c.id,
          title: c.title,
          date: c.campaign ? `${c.campaign.events.length} 个阶段 · 日期见案卷` : activityDate(c),
        }));
      return {
        initialIndex: { brands: [], cases: [], related, preferences, ...flags },
        record,
        error: "",
      };
    }
    return { initialIndex: await archiveIndex(context), record: null, error: "" };
  };
  const loaded = await load().catch(() => ({
    initialIndex: undefined,
    record: null,
    error: "资料暂时无法读取，请重试",
  }));
  const { initialIndex, record } = loaded;
  return (
    <ArchiveApp
      initialIndex={initialIndex}
      initialLoadError={loaded.error}
      initialCase={record ? visiblePlanLinks(record, context.user.id) : null}
      viewer={{
        privateRooms: ownsPrivateRooms(context.user),
        displayName: context.user.displayName,
        email: context.user.email,
        isAdmin: context.admin,
        canEditArchive: context.canEdit,
      }}
      preview={previewEnabled()}
    />
  );
}
